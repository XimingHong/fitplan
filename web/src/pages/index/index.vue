<template>
  <view class="page">
    <!-- ===== 顶部：日期 + 目标徽章 ===== -->
    <view class="header">
      <text class="header-date">{{ dateLabel }}</text>
      <view v-if="goalLabel" class="goal-badge">
        <text class="goal-badge-text">{{ goalLabel }}</text>
      </view>
    </view>

    <!-- ===== 没有档案：引导卡片 ===== -->
    <view v-if="!store.hasProfile" class="card guide">
      <text class="guide-title">先填写身高体重，才能算出你的目标</text>
      <text class="guide-desc">
        档案会决定你的每日热量目标与蛋白/碳水/脂肪分配。填好后这里会显示今天的热量环。
      </text>
      <view class="guide-btn" hover-class="guide-btn--hover" @click="goProfile">
        <text class="guide-btn-text">去填写档案</text>
      </view>
    </view>

    <!-- ===== 有档案：热量环 + 宏量条 ===== -->
    <template v-else>
      <view class="card ring-card">
        <CalorieRing :value="intakeKcal" :target="targetKcal" :size="240" />
        <text v-if="overTarget" class="ring-over-tip">已超出目标 {{ overKcal }} kcal</text>
        <text v-else-if="remainingKcal > 0" class="ring-remain-tip">
          还可以吃 {{ remainingKcal }} kcal
        </text>
        <text v-else class="ring-remain-tip">目标已达成，继续保持</text>
      </view>

      <view class="card">
        <text class="section-title">今日宏量</text>
        <view class="macro-wrap">
          <MacroBars
            :protein="intake.proteinG"
            :carb="intake.carbsG"
            :fat="intake.fatG"
            :targets="macroTargets"
          />
        </view>
      </view>

      <!-- ===== 快速录入 ===== -->
      <view class="actions">
        <view class="action action--primary" hover-class="action--hover" @click="goFoodSearch">
          <text class="action-icon">🍱</text>
          <text class="action-text">记一餐</text>
        </view>
        <view class="action" hover-class="action--hover" @click="goRecord">
          <text class="action-icon">📋</text>
          <text class="action-text">查看记录</text>
        </view>
      </view>

      <!-- ===== 今日训练 ===== -->
      <view class="card workout-card">
        <view class="row-between">
          <text class="section-title">今日训练</text>
          <text v-if="todayDay" class="text-sub">{{ todayDay.name }}</text>
        </view>

        <template v-if="todayDay">
          <text class="workout-focus">{{ todayDay.focusParts.join(' · ') }}</text>
          <text v-if="todayDay.exercises.length" class="workout-count text-sub">
            {{ todayDay.exercises.length }} 个动作
          </text>
          <view class="workout-btn" hover-class="workout-btn--hover" @click="goWorkout">
            <text class="workout-btn-text">开始训练</text>
          </view>
        </template>

        <template v-else-if="plan">
          <text class="text-sub workout-rest">今天是休息日，去做点有氧或拉伸吧</text>
          <view
            class="workout-btn workout-btn--ghost"
            hover-class="workout-btn--hover"
            @click="goPlan"
          >
            <text class="workout-btn-text">查看训练计划</text>
          </view>
        </template>

        <template v-else>
          <text class="text-sub workout-rest">还没有训练计划，先生成一份</text>
          <view
            class="workout-btn workout-btn--ghost"
            hover-class="workout-btn--hover"
            @click="goPlan"
          >
            <text class="workout-btn-text">去生成计划</text>
          </view>
        </template>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import CalorieRing from '@/components/CalorieRing.vue';
import MacroBars from '@/components/MacroBars.vue';
import { api, type DailySummary, type PlannedDay, type TrainingPlanView } from '@/api';
import { useProfileStore } from '@/stores/profile';
import { displayDate, parseDate, today } from '@/utils/date';
import type { Goal } from '@fit/shared';

/**
 * 首页：今日热量环 + 宏量条 + 快速录入 + 今日训练
 */

const store = useProfileStore();

/** 今日摄入（后端 summary，失败时保持 0） */
const intake = ref<DailySummary>({
  date: today(),
  kcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  bySlot: {},
  mealCount: 0,
});

/** 当前训练计划 */
const plan = ref<TrainingPlanView | null>(null);

/** 顶部日期文案 */
const dateLabel = computed(() => displayDate(today()));

/** 目标徽章文案 */
const goalLabel = computed(() => {
  const goal = store.profile?.goal;
  if (!goal) return '';
  return GOAL_TEXT[goal];
});

/** 目标热量（没有档案时按 0，环会显示空状态） */
const targetKcal = computed(() => store.targetKcal);

/** 已摄入热量 */
const intakeKcal = computed(() => intake.value.kcal);

/** 是否超出目标 */
const overTarget = computed(() => targetKcal.value > 0 && intakeKcal.value > targetKcal.value);

/** 超出多少 */
const overKcal = computed(() => Math.round(intakeKcal.value - targetKcal.value));

/** 还可以吃多少 */
const remainingKcal = computed(() =>
  targetKcal.value > 0 ? Math.round(targetKcal.value - intakeKcal.value) : 0,
);

/** 宏量目标（没有档案时全 0，MacroBars 不会出 NaN） */
const macroTargets = computed(() => ({
  proteinG: store.targets?.targetProteinG ?? 0,
  carbsG: store.targets?.targetCarbsG ?? 0,
  fatG: store.targets?.targetFatG ?? 0,
}));

/** 今天的训练日（按星期匹配计划的 positionNote） */
const todayDay = computed<PlannedDay | null>(() => {
  const days = plan.value?.days ?? [];
  if (days.length === 0) return null;
  const weekday = WEEKDAYS[parseDate(today()).getDay()] ?? '';
  if (!weekday) return null;
  return days.find((d) => (d.positionNote ?? '').includes(weekday)) ?? null;
});

/** 目标 → 中文 */
const GOAL_TEXT: Record<Goal, string> = {
  cut: '减脂',
  maintain: '维持',
  bulk: '增肌',
};

/** 星期中文（与后端 weekdayLabel 的输出对齐） */
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 拉取今日数据 */
async function loadData(): Promise<void> {
  const date = today();
  try {
    const [summary, training] = await Promise.all([api.meals.summary(date), api.plan.training()]);
    intake.value = summary;
    plan.value = training;
  } catch {
    // 请求失败已经由 api/request.ts 弹过 toast，这里保持默认值即可
  }
}

/** onShow：每次回到首页都刷新（可能在别的页面改了数据） */
onShow(() => {
  void refresh();
});

/** 下拉刷新 */
onPullDownRefresh(() => {
  void refresh().finally(() => {
    uni.stopPullDownRefresh();
  });
});

/** 刷新首页数据 */
async function refresh(): Promise<void> {
  await store.load();
  await loadData();
}

/** 去档案页 */
function goProfile(): void {
  void uni.navigateTo({ url: '/pages/profile/profile' });
}

/** 去记录页（查看餐次时间线） */
function goRecord(): void {
  void uni.navigateTo({ url: '/pages/record/record' });
}

/** 去手动添加食物页 */
function goFoodSearch(): void {
  void uni.navigateTo({ url: '/pages/food-search/food-search' });
}

/** 去训练页 */
function goWorkout(): void {
  void uni.navigateTo({ url: '/pages/workout/workout' });
}

/** 去计划页 */
function goPlan(): void {
  void uni.switchTab({ url: '/pages/plan/plan' });
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4 $sp-4 $sp-6;
  box-sizing: border-box;
}

/* ===== 顶部 ===== */
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-4;
}

.header-date {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.goal-badge {
  padding: 4px 12px;
  border-radius: 999rpx;
  background: rgba($brand, 0.1);
}

.goal-badge-text {
  font-size: $fs-xs;
  color: $brand;
  font-weight: 600;
}

/* ===== 引导卡片 ===== */
.guide {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.guide-title {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.guide-desc {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.6;
}

.guide-btn {
  margin-top: $sp-3;
  height: 88rpx;
  border-radius: $r-md;
  background: $brand;
  display: flex;
  align-items: center;
  justify-content: center;
}

.guide-btn--hover {
  opacity: 0.85;
}

.guide-btn-text {
  color: #ffffff;
  font-size: $fs-md;
  font-weight: 600;
}

/* ===== 热量环 ===== */
.ring-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: $sp-5 $sp-4;
}

.ring-over-tip {
  margin-top: $sp-3;
  font-size: $fs-sm;
  color: $danger;
  font-weight: 600;
}

.ring-remain-tip {
  margin-top: $sp-3;
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 宏量 ===== */
.macro-wrap {
  margin-top: $sp-4;
}

/* ===== 快速录入 ===== */
.actions {
  margin-top: $sp-4;
  display: flex;
  gap: $sp-3;
}

.action {
  flex: 1;
  height: 140rpx;
  border-radius: $r-lg;
  background: $card;
  box-shadow: $shadow;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: $sp-1;
}

.action--primary {
  background: $brand;
}

.action--hover {
  opacity: 0.85;
}

.action-icon {
  font-size: 40rpx;
  line-height: 1.2;
}

.action-text {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.action--primary .action-text {
  color: #ffffff;
}

/* ===== 训练 ===== */
.workout-card {
  margin-top: $sp-4;
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.workout-focus {
  margin-top: $sp-1;
  font-size: $fs-md;
  color: $text;
  font-weight: 600;
}

.workout-count {
  font-size: $fs-sm;
}

.workout-rest {
  margin-top: $sp-1;
}

.workout-btn {
  margin-top: $sp-3;
  height: 88rpx;
  border-radius: $r-md;
  background: $accent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.workout-btn--ghost {
  background: rgba($accent, 0.12);
}

/* 幽灵按钮用强调色文字（白字压浅橙底看不清） */
.workout-btn--ghost .workout-btn-text {
  color: $accent;
}

.workout-btn--hover {
  opacity: 0.85;
}

.workout-btn-text {
  color: #ffffff;
  font-size: $fs-md;
  font-weight: 600;
}
</style>
