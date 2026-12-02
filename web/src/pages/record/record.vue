<template>
  <view class="page">
    <!-- ===== 日期切换 ===== -->
    <view class="date-bar">
      <view class="date-title">{{ displayDate(currentDate) }}</view>
      <scroll-view class="date-scroll" scroll-x :show-scrollbar="false">
        <view class="date-chips">
          <view
            v-for="d in dateOptions"
            :key="d.value"
            class="date-chip"
            :class="{ 'date-chip-active': d.value === currentDate }"
            @click="switchDate(d.value)"
          >
            {{ d.label }}
          </view>
        </view>
      </scroll-view>
    </view>

    <!-- ===== 餐次时间线 ===== -->
    <view class="timeline">
      <view v-if="loading" class="empty">
        <text class="empty-text">加载中…</text>
      </view>

      <view v-else-if="groupedMeals.length === 0" class="empty">
        <text class="empty-icon">🍽️</text>
        <text class="empty-text">
          {{ currentDate === todayStr ? '今天还没有记录' : '这天还没有记录' }}
        </text>
        <text class="empty-sub">用下面的按钮拍照或手动添加</text>
      </view>

      <!-- 按 早/午/晚/加餐 分组 -->
      <view v-for="group in groupedMeals" :key="group.slot" class="slot-group">
        <view class="slot-header">
          <text class="slot-name">{{ group.label }}</text>
          <text class="slot-kcal num">{{ group.kcal }} kcal</text>
        </view>

        <view
          v-for="meal in group.meals"
          :key="meal.id"
          class="card meal-card"
          @longpress="confirmRemoveMeal(meal)"
        >
          <view class="row-between meal-head">
            <view class="row meal-time">
              <text class="meal-time-text num">{{ slotTime(meal.slot) }}</text>
              <text v-if="meal.source === 'photo'" class="badge badge-src">拍照</text>
            </view>
            <text class="meal-kcal num">{{ mealKcal(meal) }} kcal</text>
          </view>

          <view class="items">
            <MealItemRow
              v-for="item in meal.items"
              :key="item.id"
              :item="item"
              :editable="true"
              @update="onItemUpdate"
            />
          </view>

          <!-- 照片缩略图 -->
          <image
            v-if="meal.photoPath"
            class="meal-photo"
            :src="meal.photoPath"
            mode="aspectFill"
            @click="previewPhoto(meal.photoPath)"
          />

          <view class="meal-actions">
            <text class="meal-action" @click="confirmRemoveMeal(meal)">删除这餐</text>
          </view>
        </view>
      </view>
    </view>

    <!-- ===== 底部汇总条 + 录入入口 ===== -->
    <view class="bottom-bar">
      <view class="summary">
        <view class="row-between summary-line">
          <text class="summary-label">已摄入</text>
          <text class="summary-value num">{{ summary.kcal }} / {{ targetKcal }} kcal</text>
        </view>
        <view class="progress">
          <view class="progress-fill" :style="{ width: progressWidth }"></view>
        </view>
        <view class="row-between summary-sub">
          <text class="summary-label num">蛋白 {{ summary.proteinG }}g</text>
          <text class="summary-label num">{{ remainingKcal }} kcal 可摄入</text>
        </view>
      </view>

      <view class="entries">
        <view class="entry entry-photo" @click="onTakePhoto">
          <text class="entry-icon">📷</text>
          <text class="entry-text">拍照</text>
        </view>
        <view class="entry entry-manual" @click="onManual">
          <text class="entry-icon">🔍</text>
          <text class="entry-text">手动</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { api, type DailySummary, type MealItemView, type MealView } from '@/api';
import { useProfileStore } from '@/stores/profile';
import { takePhoto } from '@/utils/media';
import { displayDate, shiftDate, today } from '@/utils/date';
import MealItemRow from '@/components/MealItemRow.vue';

/**
 * 记录页 —— 餐次时间线
 *
 * 数据来源：
 * - `api.meals.list(date)`     → 餐次分组
 * - `api.meals.summary(date)`  → 底部汇总
 */

const store = useProfileStore();

const currentDate = ref(today());
const todayStr = today();
const loading = ref(false);

const meals = ref<MealView[]>([]);
const summary = ref<DailySummary>({
  date: todayStr,
  kcal: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  bySlot: {},
  mealCount: 0,
});

/** 餐次槽位定义（顺序即展示顺序） */
const SLOTS: Array<{ slot: string; label: string }> = [
  { slot: 'breakfast', label: '早餐' },
  { slot: 'lunch', label: '午餐' },
  { slot: 'dinner', label: '晚餐' },
  { slot: 'snack', label: '加餐' },
];

/** 日期切换按钮组：今天 / 昨天 / 前天 / 更早 */
const dateOptions = computed(() => {
  const t = todayStr;
  return [
    { value: t, label: '今天' },
    { value: shiftDate(t, -1), label: '昨天' },
    { value: shiftDate(t, -2), label: '前天' },
    { value: shiftDate(t, -3), label: displayDate(shiftDate(t, -3)) },
  ];
});

/** 按 早/午/晚/加餐 分组 */
const groupedMeals = computed(() => {
  return SLOTS.map(({ slot, label }) => {
    const list = meals.value.filter((m) => m.slot === slot);
    const kcal = list.reduce((sum, m) => sum + mealKcal(m), 0);
    return { slot, label, meals: list, kcal: Math.round(kcal) };
  }).filter((g) => g.meals.length > 0);
});

/** 目标热量（store 未加载时兜底 0） */
const targetKcal = computed(() => store.targetKcal);

const progressWidth = computed(() => {
  const target = targetKcal.value;
  if (target <= 0) return '0%';
  const pct = Math.min(100, (summary.value.kcal / target) * 100);
  return `${pct.toFixed(1)}%`;
});

/** 剩余可摄入热量 */
const remainingKcal = computed(() => Math.max(0, targetKcal.value - summary.value.kcal));

/** 餐次热量（条目之和） */
function mealKcal(meal: MealView): number {
  return Math.round(meal.items.reduce((s, i) => s + i.kcal, 0));
}

/**
 * 餐次的默认时间
 *
 * ⚠️ 后端 meal 表没有存"具体时间"列，只有餐次槽位；
 *    这里按 早/午/晚/加餐 给出合理的默认时间。
 */
function slotTime(slot: string): string {
  switch (slot) {
    case 'breakfast':
      return '7:30';
    case 'lunch':
      return '12:10';
    case 'dinner':
      return '18:30';
    case 'snack':
      return '15:30';
    default:
      return '';
  }
}

/** 加载某天的数据 */
async function loadData(date: string): Promise<void> {
  loading.value = true;
  try {
    const [list, sum] = await Promise.all([api.meals.list(date), api.meals.summary(date)]);
    meals.value = list.meals;
    summary.value = sum;
  } catch {
    // 失败时 request.ts 已弹 toast，这里保持空列表即可
    meals.value = [];
  } finally {
    loading.value = false;
  }
}

function switchDate(date: string): void {
  if (date === currentDate.value) return;
  currentDate.value = date;
  void loadData(date);
}

/** 拍照识别 */
async function onTakePhoto(): Promise<void> {
  try {
    const shot = await takePhoto();
    if (!shot) return;

    void uni.showLoading({ title: '识别中…', mask: true });
    const result = await api.recognize.photo(shot.path);
    uni.hideLoading();

    // 把待确认数据交给识别确认页
    uni.setStorageSync('pending_recognize', {
      items: result.items,
      photoPath: shot.path,
      date: currentDate.value,
    });
    void uni.navigateTo({ url: '/pages/recognize/recognize' });
  } catch {
    uni.hideLoading();
  }
}

/** 手动搜索 */
function onManual(): void {
  void uni.navigateTo({ url: '/pages/food-search/food-search' });
}

/** 长按餐次 → 二次确认后删除 */
function confirmRemoveMeal(meal: MealView): void {
  void uni.showModal({
    title: '删除这餐？',
    content: `将删除「${meal.name || mealSlotLabel(meal.slot)}」及其 ${meal.items.length} 个条目`,
    confirmText: '删除',
    confirmColor: '#e5484d',
    success: (res) => {
      if (res.confirm) void removeMeal(meal);
    },
  });
}

async function removeMeal(meal: MealView): Promise<void> {
  try {
    await api.meals.remove(meal.id);
    void uni.showToast({ title: '已删除', icon: 'none' });
    await loadData(currentDate.value);
  } catch {
    // request.ts 已提示
  }
}

/** 修改条目克数 —— 记录页没有单独的 update 接口，这里重新提交整餐 */
async function onItemUpdate(payload: { item: MealItemView; weightG: number }): Promise<void> {
  const { item, weightG } = payload;
  const meal = meals.value.find((m) => m.items.some((i) => i.id === item.id));
  if (!meal) return;

  const ratio = item.weightG > 0 ? weightG / item.weightG : 1;
  const items = meal.items.map((i) =>
    i.id === item.id
      ? {
          foodId: i.foodId,
          displayName: i.displayName,
          weightG,
          kcal: Math.round(i.kcal * ratio),
          proteinG: Math.round(i.proteinG * ratio * 10) / 10,
          carbsG: Math.round(i.carbsG * ratio * 10) / 10,
          fatG: Math.round(i.fatG * ratio * 10) / 10,
          estimated: i.estimated,
        }
      : {
          foodId: i.foodId,
          displayName: i.displayName,
          weightG: i.weightG,
          kcal: Math.round(i.kcal),
          proteinG: Math.round(i.proteinG * 10) / 10,
          carbsG: Math.round(i.carbsG * 10) / 10,
          fatG: Math.round(i.fatG * 10) / 10,
          estimated: i.estimated,
        },
  );

  try {
    // 后端只有整餐增删 —— 先删旧餐再按新克数重建
    await api.meals.remove(meal.id);
    await api.meals.create({
      date: meal.date,
      slot: meal.slot,
      name: meal.name,
      source: meal.source,
      note: meal.note,
      items,
    });
    void uni.showToast({ title: '已更新', icon: 'none' });
    await loadData(currentDate.value);
  } catch {
    // request.ts 已提示
  }
}

/** 预览照片 */
function previewPhoto(path: string): void {
  void uni.previewImage({ urls: [path], current: path });
}

/** 槽位中文名 */
function mealSlotLabel(slot: string): string {
  return SLOTS.find((s) => s.slot === slot)?.label ?? slot;
}

// tabBar 页面：从别的页面返回时刷新
onShow(() => {
  if (!store.targets) void store.load();
  void loadData(currentDate.value);
});
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding-bottom: 320rpx;
}

/* ===== 日期切换 ===== */
.date-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: $bg;
  padding: $sp-3 $sp-4 $sp-2;
}

.date-title {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
  margin-bottom: $sp-2;
}

.date-scroll {
  white-space: nowrap;
}

.date-chips {
  display: inline-flex;
  align-items: center;
}

.date-chip {
  display: inline-block;
  padding: $sp-1 $sp-3;
  margin-right: $sp-2;
  border-radius: 999px;
  background: $card;
  border: 1px solid $border;
  font-size: $fs-sm;
  color: $text-sub;
}

.date-chip-active {
  background: $brand;
  border-color: $brand;
  color: #fff;
}

/* ===== 时间线 ===== */
.timeline {
  padding: 0 $sp-4;
}

.slot-group {
  margin-bottom: $sp-4;
}

.slot-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $sp-2 0;
}

.slot-name {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.slot-kcal {
  font-size: $fs-sm;
  color: $text-sub;
}

.meal-card {
  margin-bottom: $sp-3;
}

.meal-head {
  margin-bottom: $sp-2;
}

.meal-time {
  flex: 1;
}

.meal-time-text {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
  margin-right: $sp-2;
}

.meal-kcal {
  font-size: $fs-md;
  font-weight: 600;
  color: $brand;
}

.badge-src {
  font-size: $fs-xs;
  color: $info;
  background: rgba(59, 130, 246, 0.12);
  padding: 0 8px;
  border-radius: $r-sm;
  line-height: 20px;
}

.items {
  border-top: 1px solid $border;
  padding-top: $sp-1;
}

.meal-photo {
  width: 120rpx;
  height: 120rpx;
  border-radius: $r-sm;
  margin-top: $sp-2;
  background: $bg;
}

.meal-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: $sp-2;
  border-top: 1px solid $border;
  padding-top: $sp-2;
}

.meal-action {
  font-size: $fs-xs;
  color: $danger;
}

/* ===== 空状态 ===== */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 100rpx 0;
}

.empty-icon {
  font-size: 64rpx;
  margin-bottom: $sp-3;
}

.empty-text {
  font-size: $fs-md;
  color: $text-sub;
}

.empty-sub {
  font-size: $fs-sm;
  color: $text-sub;
  margin-top: $sp-1;
}

/* ===== 底部固定条 ===== */
.bottom-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  background: $card;
  box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.06);
  padding: $sp-3 $sp-4 calc(#{$sp-3} + env(safe-area-inset-bottom));
}

.summary {
  margin-bottom: $sp-3;
}

.summary-line {
  margin-bottom: $sp-1;
}

.summary-label {
  font-size: $fs-sm;
  color: $text-sub;
}

.summary-value {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.progress {
  height: 10rpx;
  background: $bg;
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: $brand;
  border-radius: 999px;
}

.summary-sub {
  margin-top: $sp-1;
}

.entries {
  display: flex;
}

.entry {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 84rpx;
  border-radius: $r-md;
}

.entry-photo {
  background: $brand;
  margin-right: $sp-2;
}

.entry-manual {
  background: $accent;
  margin-left: $sp-2;
}

.entry-icon {
  font-size: $fs-lg;
  margin-right: $sp-2;
}

.entry-text {
  font-size: $fs-md;
  font-weight: 600;
  color: #fff;
}
</style>
