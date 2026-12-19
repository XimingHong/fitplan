<template>
  <view class="page">
    <!-- 分段切换 -->
    <view class="segment">
      <view
        v-for="seg in SEGMENTS"
        :key="seg.key"
        class="segment-item"
        :class="{ 'segment-item--on': activeSegment === seg.key }"
        @tap="activeSegment = seg.key"
      >
        <text class="segment-text">{{ seg.label }}</text>
      </view>
    </view>

    <!-- ================= 训练计划 ================= -->
    <view v-if="activeSegment === 'training'" class="content">
      <!-- 周排布条 -->
      <view class="week-bar card">
        <view class="week-dots">
          <view v-for="day in weekLayout" :key="day.label" class="week-dot-col">
            <view class="week-dot" :class="{ 'week-dot--on': day.isTraining }">
              <text v-if="day.isTraining" class="week-dot-inner"></text>
            </view>
            <text class="week-day-label">{{ day.label }}</text>
          </view>
        </view>
        <text v-if="plan" class="week-summary text-sub">
          {{ plan.freqPerWeek }} 次/周 · {{ splitLabel }} · {{ focusLabel(plan.focus) }}
        </text>
      </view>

      <!-- ⚠️ 计划过期提示（在安全提示之前 —— 这是更需要用户行动的一条） -->
      <view v-if="plan && plan.stale" class="stale-box">
        <text class="stale-text">{{ plan.staleMessage }}</text>
        <button class="stale-btn" @tap="openGenerate">重新生成</button>
      </view>

      <!-- ⚠️ 运动损伤的安全提示（放在训练日列表之前 —— 用户要先看到"为什么不一样了"） -->
      <view v-if="plan && plan.safetyNotes && plan.safetyNotes.length > 0" class="safety-box">
        <view v-for="note in plan.safetyNotes" :key="note.key" class="safety-note">
          <view class="safety-head">
            <text class="safety-title">已为你的{{ note.label }}调整计划</text>
            <text v-if="note.skippedCount > 0" class="safety-count">
              避开 {{ note.skippedCount }} 个动作
            </text>
          </view>
          <text class="safety-guidance">{{ note.guidance }}</text>
          <view v-if="note.alternatives.length > 0" class="safety-alts">
            <text class="safety-alts-label">可以换成：</text>
            <text v-for="alt in note.alternatives" :key="alt" class="safety-alt">{{ alt }}</text>
          </view>
        </view>
      </view>

      <!-- 训练日列表 -->
      <view v-if="plan && plan.days.length > 0" class="day-list">
        <PlanDayCard
          v-for="day in plan.days"
          :key="day.dayIndex"
          :day="day"
          @edit-exercise="openEditSheet"
          @add-exercise="openAddSheet"
        />
      </view>

      <!-- 免责声明（始终展示） -->
      <view v-if="plan && plan.disclaimer" class="disclaimer-box">
        <text class="disclaimer-text">{{ plan.disclaimer }}</text>
      </view>

      <!-- 空状态 -->
      <view v-else class="empty card">
        <text class="empty-title">还没有训练计划</text>
        <text class="empty-desc text-sub">
          生成一份专属训练计划，按周排好每个动作的组数和次数。
        </text>
        <button class="btn-primary empty-btn" @tap="openGenerate">生成计划</button>
      </view>

      <!-- 重新生成 -->
      <button v-if="plan" class="btn-ghost regenerate-btn" @tap="openGenerate">重新生成计划</button>
    </view>

    <!-- ================= 饮食计划 ================= -->
    <view v-else class="content">
      <!-- 总览 -->
      <view class="diet-summary card">
        <view class="diet-summary-head">
          <text class="diet-total num">{{ dietTarget.targetKcal }}</text>
          <text class="diet-total-unit">kcal / 天</text>
        </view>
        <view class="macro-row">
          <view class="macro-item">
            <view class="macro-bar">
              <view class="macro-bar-fill" :style="'width:100%;background:#3b82f6'"></view>
            </view>
            <text class="macro-label">蛋白目标</text>
            <text class="macro-value num">{{ dietTarget.targetProteinG }}g</text>
          </view>
          <view class="macro-item">
            <view class="macro-bar">
              <view class="macro-bar-fill" :style="'width:100%;background:#a855f7'"></view>
            </view>
            <text class="macro-label">碳水目标</text>
            <text class="macro-value num">{{ dietTarget.targetCarbsG }}g</text>
          </view>
          <view class="macro-item">
            <view class="macro-bar">
              <view class="macro-bar-fill" :style="'width:100%;background:#f59e0b'"></view>
            </view>
            <text class="macro-label">脂肪目标</text>
            <text class="macro-value num">{{ dietTarget.targetFatG }}g</text>
          </view>
        </view>
        <text v-if="goalText" class="diet-goal text-sub">当前目标：{{ goalText }}</text>
      </view>

      <!-- 四张餐次卡片 -->
      <view class="meal-grid">
        <view v-for="slot in mealSlots" :key="slot.key" class="meal-card card">
          <view class="meal-head">
            <text class="meal-name">{{ slot.label }}</text>
            <text class="meal-kcal num">约 {{ slot.kcal }} kcal</text>
          </view>
          <view class="meal-line">
            <text class="meal-dot" :style="'background:#3b82f6'"></text>
            <text class="meal-line-text">蛋白目标</text>
            <text class="meal-line-value num">{{ slot.proteinG }}g</text>
          </view>
          <view class="meal-line">
            <text class="meal-dot" :style="'background:#a855f7'"></text>
            <text class="meal-line-text">碳水目标</text>
            <text class="meal-line-value num">{{ slot.carbsG }}g</text>
          </view>
        </view>
      </view>

      <!-- 空状态 -->
      <view v-if="!hasDietTarget" class="empty card">
        <text class="empty-title">还没有饮食目标</text>
        <text class="empty-desc text-sub">
          先到「我的」页完善档案（身高、体重、目标），才能算出每日热量与宏量。
        </text>
      </view>
    </view>

    <!-- ===== 编辑动作弹层 ===== -->
    <ExerciseEditSheet
      :visible="editVisible"
      :day="editDay"
      :exercise="editExercise"
      @close="closeEditSheet"
      @saved="onPlanChanged"
    />

    <!-- ===== 添加动作弹层 ===== -->
    <view v-if="addVisible" class="mask" @tap="closeAddSheet">
      <view class="sheet" @tap.stop="noop">
        <view class="sheet-head">
          <text class="sheet-title">给{{ addDay ? addDay.name : '' }}加动作</text>
          <text class="sheet-close" @tap="closeAddSheet">取消</text>
        </view>

        <text v-if="addHint" class="sheet-hint">{{ addHint }}</text>

        <scroll-view class="sheet-list" scroll-y>
          <view v-if="addLoading" class="sheet-empty">加载中…</view>
          <view v-else-if="addCandidates.length === 0" class="sheet-empty">
            没有找到可添加的动作
          </view>
          <view
            v-for="c in addCandidates"
            :key="c.id"
            class="cand-item"
            :class="{ 'cand-item--disabled': c.exists }"
            @tap="addCandidate(c)"
          >
            <view class="cand-main">
              <text class="cand-name">{{ c.name }}</text>
              <text class="cand-meta">
                {{ partLabel(c.part) }} · {{ c.equipment }} · {{ c.difficulty }}
              </text>
            </view>
            <!-- ⚠️ 已经在这一天里的动作不能重复添加 -->
            <text v-if="c.exists" class="cand-exists">已添加</text>
          </view>
        </scroll-view>

        <view class="sheet-actions">
          <view class="btn-ghost" @tap="closeAddSheet">
            <text class="btn-text">取消</text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { api, type PlannedDay, type PlannedExercise, type TrainingPlanView } from '@/api';
import { SLOT_RATIO } from '@fit/shared';
import type { Equipment, Focus, Goal } from '@fit/shared';
import PlanDayCard from '@/components/PlanDayCard.vue';
import ExerciseEditSheet from '@/components/ExerciseEditSheet.vue';

/**
 * 计划页
 *
 * 两个分段：训练计划 / 饮食计划。
 * ⚠️ 训练计划可能为空（后端返回 null）—— 要有正常空状态，不能崩。
 */

/** 分段 */
const SEGMENTS = [
  { key: 'training' as const, label: '训练计划' },
  { key: 'diet' as const, label: '饮食计划' },
];

type SegmentKey = (typeof SEGMENTS)[number]['key'];

const activeSegment = ref<SegmentKey>('training');

/** 当前训练计划 */
const plan = ref<TrainingPlanView | null>(null);

/** 饮食目标 */
const dietTarget = ref({
  targetKcal: 0,
  targetProteinG: 0,
  targetCarbsG: 0,
  targetFatG: 0,
});

/** 档案目标（决定餐次热量比例） */
const goal = ref<Goal>('maintain');

/** 正在生成（避免重复点击） */
const generating = ref(false);

// ===== 周排布 =====

/** 周一~周日 */
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

/**
 * 各训练频次对应的星期（与后端 weekdayLabel 一致）
 */
const FREQ_WEEKDAYS: Record<number, number[]> = {
  2: [1, 4],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
};

/** 周排布（周一=0） */
interface WeekSlot {
  /** 1=一 … 7=日 */
  label: string;
  /** 是否训练日 */
  isTraining: boolean;
}

const weekLayout = computed<WeekSlot[]>(() => {
  const freq = plan.value?.freqPerWeek ?? 3;
  const trainingDays = FREQ_WEEKDAYS[freq] ?? FREQ_WEEKDAYS[3] ?? [];
  return WEEK_LABELS.map((label, index) => ({
    label,
    isTraining: trainingDays.includes(index),
  }));
});

/** 分化类型的中文名 */
const SPLIT_LABELS: Record<string, string> = {
  full_body_ab: '全身 A/B',
  push_pull_leg: '推拉腿',
  upper_lower: '上下肢',
  ppl_full: '推拉腿 + 全身',
  bro_split: 'BRO 分化',
};

const splitLabel = computed(() => {
  const key = plan.value?.splitType ?? '';
  return SPLIT_LABELS[key] ?? key;
});

/** 训练重点的中文名 */
function focusLabel(focus: Focus): string {
  const labels: Record<Focus, string> = {
    general: '综合',
    strength: '力量',
    hypertrophy: '增肌',
    fatloss: '减脂',
  };
  return labels[focus] ?? focus;
}

/** 目标的中文名 */
const GOAL_LABELS: Record<Goal, string> = {
  cut: '减脂',
  maintain: '维持',
  bulk: '增肌',
};

const goalText = computed(() => GOAL_LABELS[goal.value] ?? goal.value);

// ===== 饮食计划 =====

/** 餐次卡片 */
interface MealSlotCard {
  key: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  label: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
}

/** 是否已经拿到饮食目标 */
const hasDietTarget = computed(
  () => dietTarget.value.targetKcal > 0 && dietTarget.value.targetProteinG > 0,
);

/**
 * 四个餐次卡片
 *
 * ⚠️ 各餐热量按 SLOT_RATIO 分配（shared/src/calc/diet.ts），
 *    宏量按同一比例拆（蛋白/碳水同步缩放）。
 */
const mealSlots = computed<MealSlotCard[]>(() => {
  const ratio = SLOT_RATIO[goal.value];
  const t = dietTarget.value;
  const total = t.targetKcal;
  const perSlotRatio = [ratio.breakfast, ratio.lunch, ratio.dinner, ratio.snack];

  const slots: Array<{ key: MealSlotCard['key']; label: string }> = [
    { key: 'breakfast', label: '早餐' },
    { key: 'lunch', label: '午餐' },
    { key: 'dinner', label: '晚餐' },
    { key: 'snack', label: '加餐' },
  ];

  return slots.map((slot, index) => {
    const r = perSlotRatio[index] ?? 0;
    return {
      key: slot.key,
      label: slot.label,
      kcal: Math.round((total * r) / 10) * 10,
      proteinG: Math.round(t.targetProteinG * r),
      carbsG: Math.round(t.targetCarbsG * r),
    };
  });
});

// ===== 数据加载 =====

/** 读取训练计划 */
async function loadTrainingPlan(): Promise<void> {
  try {
    plan.value = await api.plan.training();
  } catch {
    // 请求失败时 api 层已弹 toast；这里保持旧值即可
    plan.value = null;
  }
}

/** 读取饮食目标 + 档案目标 */
async function loadDietPlan(): Promise<void> {
  try {
    const diet = await api.plan.diet();
    dietTarget.value = {
      targetKcal: diet.targetKcal,
      targetProteinG: diet.targetProteinG,
      targetCarbsG: diet.targetCarbsG,
      targetFatG: diet.targetFatG,
    };
  } catch {
    dietTarget.value = { targetKcal: 0, targetProteinG: 0, targetCarbsG: 0, targetFatG: 0 };
  }

  try {
    const view = await api.profile.get();
    goal.value = view.profile.goal;
  } catch {
    // 没有档案 —— 保持默认的 maintain
    goal.value = 'maintain';
  }
}

/** tabBar 页面：每次显示都刷新 */
onShow(() => {
  void loadTrainingPlan();
  void loadDietPlan();
});

// ===== 手动编辑训练计划 =====

/** 编辑弹层是否显示 */
const editVisible = ref(false);
/** 编辑弹层对应的训练日 */
const editDay = ref<PlannedDay | null>(null);
/** 编辑弹层对应的动作 */
const editExercise = ref<PlannedExercise | null>(null);

/** 添加弹层是否显示 */
const addVisible = ref(false);
/** 添加弹层对应的训练日 */
const addDay = ref<PlannedDay | null>(null);
/** 添加弹层的候选动作 */
const addCandidates = ref<AddCandidate[]>([]);
/** 候选加载中 */
const addLoading = ref(false);
/** 添加中（避免重复点击） */
const addSaving = ref(false);

/** 动作库条目（/api/exercises 返回里我们用得到的字段） */
interface ExerciseLibItem {
  id: number;
  name: string;
  part: string;
  equipment: string;
  difficulty: string;
}

/** 候选动作（带"已添加"标记） */
interface AddCandidate extends ExerciseLibItem {
  /** 已经在这一天里了 → 不能重复添加 */
  exists: boolean;
}

/**
 * 把后端返回的 unknown 收窄成动作库条目
 *
 * ⚠️ api 层把 /api/exercises 的返回类型写成了 unknown[]（契约还没定型），
 *    这里做一次运行时收窄，脏数据直接丢掉。
 */
function toExerciseItem(raw: unknown): ExerciseLibItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const id = o['id'];
  const name = o['name'];
  if (typeof id !== 'number' || typeof name !== 'string') return null;
  return {
    id,
    name,
    part: typeof o['part'] === 'string' ? o['part'] : '',
    equipment: typeof o['equipment'] === 'string' ? o['equipment'] : '',
    difficulty: typeof o['difficulty'] === 'string' ? o['difficulty'] : '',
  };
}

/** 部位中文名 */
const PART_LABELS: Record<string, string> = {
  chest: '胸',
  back: '背',
  legs: '腿',
  shoulders: '肩',
  biceps: '二头',
  triceps: '三头',
  core: '核心',
  full_body: '全身',
  cardio: '有氧',
  glutes: '臀',
  calves: '小腿',
};

function partLabel(part: string): string {
  return PART_LABELS[part] ?? part;
}

/** 打开编辑弹层 */
function openEditSheet(payload: { dayId: number; exercise: PlannedExercise }): void {
  const day = plan.value?.days.find((d) => d.dayId === payload.dayId) ?? null;
  if (!day) {
    void uni.showToast({ title: '找不到这一天的计划', icon: 'none' });
    return;
  }
  editDay.value = day;
  editExercise.value = payload.exercise;
  editVisible.value = true;
}

/** 关闭编辑弹层 */
function closeEditSheet(): void {
  editVisible.value = false;
  editDay.value = null;
  editExercise.value = null;
}

/**
 * 打开添加动作弹层
 *
 * ⚠️ 候选按这一天的重点部位筛选；没有重点部位（休息日）就不过滤。
 */
async function openAddSheet(payload: { dayId: number }): Promise<void> {
  const day = plan.value?.days.find((d) => d.dayId === payload.dayId) ?? null;
  if (!day) {
    void uni.showToast({ title: '找不到这一天的计划', icon: 'none' });
    return;
  }

  addDay.value = day;
  addCandidates.value = [];
  addLoading.value = true;
  addVisible.value = true;

  try {
    // ⚠️ /api/exercises 只支持按单个部位筛选 —— 多个重点部位时取第一个
    const part = day.focusParts[0] ?? '';
    const res = await api.plan.exercises(part ? { part, limit: 40 } : { limit: 40 });
    const existing = day.exercises.map((e) => e.exerciseId);
    const items = res.items
      .map(toExerciseItem)
      .filter((item): item is ExerciseLibItem => item !== null)
      .map((item) => ({ ...item, exists: existing.includes(item.id) }));
    addCandidates.value = items;
  } catch {
    // api 层已弹 toast
    addCandidates.value = [];
  } finally {
    addLoading.value = false;
  }
}

/** 关闭添加弹层 */
function closeAddSheet(): void {
  addVisible.value = false;
  addDay.value = null;
  addCandidates.value = [];
  addLoading.value = false;
}

/** 添加弹层的提示文案 */
const addHint = computed(() => {
  const day = addDay.value;
  if (!day) return '';
  const part = day.focusParts[0] ?? '';
  return part ? `已按「${partLabel(part)}」筛选，点一个加进这一天` : '点一个动作加进这一天';
});

/** 选中候选 → 加到这一天 */
async function addCandidate(candidate: AddCandidate): Promise<void> {
  if (candidate.exists) {
    void uni.showToast({ title: '这一天已经有这个动作了', icon: 'none' });
    return;
  }
  const day = addDay.value;
  if (!day || addSaving.value) return;

  addSaving.value = true;
  try {
    await api.plan.addExercise(day.dayId, { exerciseId: candidate.id });
    void uni.showToast({ title: '已添加', icon: 'success' });
    closeAddSheet();
    await loadTrainingPlan();
  } catch {
    // api 层已弹 toast
  } finally {
    addSaving.value = false;
  }
}

/** 改动落库后 —— 重新拉计划，界面跟数据库一致 */
function onPlanChanged(): void {
  void loadTrainingPlan();
}

/** 阻止弹层内的点击冒泡到遮罩层 */
function noop(): void {
  // 遮罩层点击才关闭 —— 面板内部点击不该关
}

// ===== 重新生成计划 =====

/** 频率选项 */
const FREQ_OPTIONS = [
  { label: '每周 2 次', value: 2 },
  { label: '每周 3 次', value: 3 },
  { label: '每周 4 次', value: 4 },
  { label: '每周 5 次', value: 5 },
  { label: '每周 6 次', value: 6 },
];

/** 器械选项 */
const EQUIPMENT_OPTIONS: Array<{ label: string; value: Equipment }> = [
  { label: '家里（自重/哑铃）', value: 'home' },
  { label: '健身房', value: 'gym' },
];

/** 重点选项 */
const FOCUS_OPTIONS: Array<{ label: string; value: Focus }> = [
  { label: '综合', value: 'general' },
  { label: '力量', value: 'strength' },
  { label: '增肌', value: 'hypertrophy' },
  { label: '减脂', value: 'fatloss' },
];

/**
 * 弹出选择器
 *
 * ⚠️ uni.showActionSheet 最多 6 项；用户取消时 fail 回调触发 → 返回 null。
 */
function pickOption<T>(
  title: string,
  itemList: string[],
  onPick: (index: number) => T,
): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    void uni.showActionSheet({
      itemList,
      success: (res) => {
        const picked = onPick(res.tapIndex);
        resolve(picked);
      },
      fail: () => {
        resolve(null);
      },
    });
  });
}

/**
 * 打开生成流程：依次选频率 → 器械 → 重点
 *
 * ⚠️ 用默认值预填（来自当前计划或档案），用户可以一路确认。
 */
async function openGenerate(): Promise<void> {
  if (generating.value) return;

  const freq = await pickOption(
    '每周训练几次？',
    FREQ_OPTIONS.map((o) => o.label),
    (i) => {
      const opt = FREQ_OPTIONS[i];
      return opt ? opt.value : 3;
    },
  );
  if (freq === null) return;

  const equipment = await pickOption(
    '训练器械条件？',
    EQUIPMENT_OPTIONS.map((o) => o.label),
    (i) => {
      const opt = EQUIPMENT_OPTIONS[i];
      return opt ? opt.value : 'home';
    },
  );
  if (equipment === null) return;

  const focus = await pickOption(
    '训练重点？',
    FOCUS_OPTIONS.map((o) => o.label),
    (i) => {
      const opt = FOCUS_OPTIONS[i];
      return opt ? opt.value : defaultFocus();
    },
  );
  if (focus === null) return;

  await generate(freq, equipment, focus);
}

/**
 * 默认的训练重点
 *
 * ⚠️ focus 是【训练计划】的属性，不在档案表里 ——
 *    "我的"页把它存在本地（training_prefs），这里读回来作为默认值。
 */
function defaultFocus(): Focus {
  try {
    const raw: unknown = uni.getStorageSync('training_prefs');
    if (!raw) return plan.value?.focus ?? 'general';
    const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { focus?: string };
    const found = FOCUS_OPTIONS.find((o) => o.value === obj.focus);
    return found ? found.value : (plan.value?.focus ?? 'general');
  } catch {
    return plan.value?.focus ?? 'general';
  }
}

/** 调用生成接口 */
async function generate(trainingFreq: number, equipment: Equipment, focus: Focus): Promise<void> {
  generating.value = true;
  try {
    await api.plan.generate({
      trainingFreq,
      equipment,
      focus,
      regenerate: true,
    });
    // ⚠️ 生成接口返回的是简化结构（不含 id/name/equipment 等），
    //    统一重新拉一次完整视图，保证页面字段齐全。
    plan.value = await api.plan.training();
    void uni.showToast({ title: '计划已生成', icon: 'success' });
  } catch {
    // api 层已弹 toast
    await loadTrainingPlan();
  } finally {
    generating.value = false;
  }
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4;
  padding-bottom: $sp-6;
}

/* ===== 分段 ===== */
.segment {
  display: flex;
  background: #eceef1;
  border-radius: $r-sm;
  padding: 4px;
  margin-bottom: $sp-4;
}

.segment-item {
  flex: 1;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: $r-sm;
}

.segment-item--on {
  background: $card;
  box-shadow: $shadow;
}

.segment-text {
  font-size: $fs-md;
  color: $text-sub;
}

.segment-item--on .segment-text {
  color: $text;
  font-weight: 600;
}

/* ===== 周排布 ===== */
.week-bar {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
  margin-bottom: $sp-4;
}

.week-dots {
  display: flex;
  justify-content: space-between;
}

.week-dot-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $sp-1;
  flex: 1;
}

.week-dot {
  width: 36rpx;
  height: 36rpx;
  border-radius: 50%;
  background: #eceef1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.week-dot--on {
  background: $brand;
}

.week-dot-inner {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #ffffff;
}

.week-day-label {
  font-size: $fs-xs;
  color: $text-sub;
}

.week-summary {
  font-size: $fs-xs;
}

/* ===== 训练日列表 ===== */
.day-list {
  display: flex;
  flex-direction: column;
  gap: $sp-4;
}

/* ===== 空状态 ===== */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $sp-2;
  padding: $sp-6 $sp-4;
}

.empty-title {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.empty-desc {
  font-size: $fs-sm;
  text-align: center;
  line-height: 1.6;
}

.empty-btn {
  margin-top: $sp-3;
}

/* ===== 按钮 ===== */
.btn-primary {
  background: $accent;
  color: #ffffff;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
}

.btn-primary::after {
  border: none;
}

.btn-ghost {
  background: $card;
  color: $brand;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  margin-top: $sp-4;
}

.btn-ghost::after {
  border: none;
}

/* ===== 饮食总览 ===== */
.diet-summary {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
  margin-bottom: $sp-4;
}

.diet-summary-head {
  display: flex;
  align-items: baseline;
  gap: $sp-2;
}

.diet-total {
  font-size: $fs-2xl;
  font-weight: 700;
  color: $text;
}

.diet-total-unit {
  font-size: $fs-sm;
  color: $text-sub;
}

.macro-row {
  display: flex;
  gap: $sp-3;
}

.macro-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $sp-1;
}

.macro-bar {
  height: 8px;
  border-radius: $r-sm;
  background: #eceef1;
  overflow: hidden;
}

.macro-bar-fill {
  height: 100%;
  border-radius: $r-sm;
}

.macro-label {
  font-size: $fs-xs;
  color: $text-sub;
}

.macro-value {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.diet-goal {
  font-size: $fs-xs;
}

/* ===== 餐次卡片 ===== */
.meal-grid {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.meal-card {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.meal-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.meal-name {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.meal-kcal {
  font-size: $fs-sm;
  color: $text-sub;
}

.meal-line {
  display: flex;
  align-items: center;
  gap: $sp-2;
}

.meal-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
}

.meal-line-text {
  flex: 1;
  font-size: $fs-sm;
  color: $text-sub;
}

.meal-line-value {
  font-size: $fs-sm;
  font-weight: 600;
  color: $text;
}

/* ===== 计划过期提示 ===== */
.stale-box {
  margin-top: $sp-3;
  padding: $sp-3;
  background: rgba(229, 72, 77, 0.08);
  border-left: 4rpx solid $danger;
  border-radius: $r-sm;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.stale-text {
  flex: 1;
  font-size: $fs-sm;
  color: $text;
  line-height: 1.6;
}
.stale-btn {
  margin: 0 0 0 $sp-3;
  padding: 0 $sp-3;
  height: 56rpx;
  line-height: 56rpx;
  font-size: $fs-sm;
  color: #fff;
  background: $danger;
  border-radius: $r-sm;
}

/* ===== 运动损伤安全提示 ===== */
.safety-box {
  margin-top: $sp-3;
}
.safety-note {
  background: rgba(245, 165, 36, 0.08);
  border-left: 4rpx solid $warning;
  border-radius: $r-sm;
  padding: $sp-3;
  margin-bottom: $sp-2;
}
.safety-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-2;
}
.safety-title {
  font-size: $fs-sm;
  font-weight: 600;
  color: $text;
}
.safety-count {
  font-size: $fs-xs;
  color: $warning;
}
.safety-guidance {
  display: block;
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.6;
}
.safety-alts {
  margin-top: $sp-2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
.safety-alts-label {
  font-size: $fs-xs;
  color: $text-sub;
  margin-right: $sp-2;
}
.safety-alt {
  font-size: $fs-xs;
  color: $info;
  background: rgba(59, 130, 246, 0.1);
  border-radius: $r-sm;
  padding: 2rpx 10rpx;
  margin: 0 $sp-1 $sp-1 0;
}

/* ===== 免责声明 ===== */
.disclaimer-box {
  margin-top: $sp-4;
  padding: $sp-3;
  background: rgba(107, 114, 128, 0.06);
  border-radius: $r-sm;
}
.disclaimer-text {
  display: block;
  font-size: $fs-xs;
  color: $text-sub;
  line-height: 1.7;
}

/* ===== 添加动作弹层 ===== */
.mask {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 999;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
}
.sheet {
  width: 100%;
  background: $card;
  border-radius: $r-lg $r-lg 0 0;
  padding: $sp-4;
  padding-bottom: calc(#{$sp-4} + env(safe-area-inset-bottom));
}
.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-2;
}
.sheet-title {
  font-size: $fs-lg;
  font-weight: 700;
  color: $text;
}
.sheet-close {
  font-size: $fs-md;
  color: $text-sub;
  padding: $sp-1 $sp-2;
}
.sheet-hint {
  display: block;
  font-size: $fs-xs;
  color: $text-sub;
  margin-bottom: $sp-2;
}
.sheet-list {
  height: 560rpx;
}
.sheet-empty {
  font-size: $fs-sm;
  color: $text-sub;
  text-align: center;
  padding: $sp-4 0;
}
.cand-item {
  display: flex;
  align-items: center;
  gap: $sp-2;
  padding: $sp-3;
  border-radius: $r-sm;
  background: $bg;
  margin-bottom: $sp-2;
}
.cand-item--disabled {
  opacity: 0.6;
}
.cand-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2rpx;
  min-width: 0;
}
.cand-name {
  font-size: $fs-md;
  color: $text;
}
.cand-meta {
  font-size: $fs-xs;
  color: $text-sub;
}
.cand-exists {
  font-size: $fs-xs;
  color: $text-sub;
  background: #eceef1;
  border-radius: $r-sm;
  padding: 2rpx 10rpx;
  flex-shrink: 0;
}
.sheet-actions {
  display: flex;
  gap: $sp-3;
  margin-top: $sp-3;
}
.btn-ghost {
  flex: 1;
  height: 80rpx;
  border-radius: $r-sm;
  background: $bg;
  display: flex;
  align-items: center;
  justify-content: center;
}
.btn-ghost .btn-text {
  font-size: $fs-md;
  color: $text-sub;
}
</style>
