<template>
  <view class="page">
    <!-- ===== 搜索框 ===== -->
    <view class="search-bar">
      <input
        class="search-input"
        type="text"
        v-model="keyword"
        placeholder="搜索食物，如「鸡胸肉」"
        placeholder-class="search-placeholder"
        confirm-type="search"
        @input="onInput"
        @confirm="doSearch"
      />
      <text v-if="keyword" class="search-clear" @click="clearKeyword">✕</text>
    </view>

    <!-- ===== 份量选择态 ===== -->
    <template v-if="selected">
      <view class="card portion-card">
        <view class="row-between">
          <text class="portion-name">{{ selected.name }}</text>
          <text class="portion-close" @click="closePortion">✕</text>
        </view>

        <!-- 单位选择 -->
        <view v-if="units.length > 0" class="units">
          <text class="units-label">份量</text>
          <view class="unit-list">
            <view
              v-for="(u, i) in units"
              :key="`${u.unitName}-${i}`"
              class="unit-chip"
              :class="{ 'unit-chip-active': activeUnitIndex === i }"
              @click="selectUnit(i)"
            >
              <text class="unit-name">{{ u.unitName }}</text>
              <text class="unit-grams num">{{ u.grams }}g</text>
            </view>
          </view>
        </view>

        <!-- 手动克数 -->
        <view class="grams-row">
          <text class="units-label">克数</text>
          <view class="row grams-input-wrap">
            <input
              class="grams-input num"
              type="digit"
              v-model="gramsInput"
              placeholder="0"
              placeholder-class="search-placeholder"
              @input="onGramsInput"
            />
            <text class="grams-unit">g</text>
          </view>
        </view>

        <!-- 这一项的实时营养 -->
        <view class="nutrition">
          <view class="nutrition-item">
            <text class="nutrition-value num">{{ Math.round(portionKcal) }}</text>
            <text class="nutrition-label">kcal</text>
          </view>
          <view class="nutrition-item">
            <text class="nutrition-value num protein">{{ round(portionProtein) }}</text>
            <text class="nutrition-label">蛋白 g</text>
          </view>
          <view class="nutrition-item">
            <text class="nutrition-value num carb">{{ round(portionCarbs) }}</text>
            <text class="nutrition-label">碳水 g</text>
          </view>
          <view class="nutrition-item">
            <text class="nutrition-value num fat">{{ round(portionFat) }}</text>
            <text class="nutrition-label">脂肪 g</text>
          </view>
        </view>
      </view>

      <!-- ===== 底部保存条 ===== -->
      <view class="bottom-bar">
        <!-- 替换模式不需要选餐次 -->
        <view v-if="!replaceMode" class="slot-picker">
          <view
            v-for="s in SLOTS"
            :key="s.slot"
            class="slot-chip"
            :class="{ 'slot-chip-active': s.slot === selectedSlot }"
            @click="selectedSlot = s.slot"
          >
            {{ s.label }}
          </view>
        </view>
        <view
          class="add-btn"
          :class="{ 'add-btn-disabled': saving || grams <= 0 }"
          @click="addToMeal"
        >
          <text class="add-btn-text">
            {{ saving ? '添加中…' : replaceMode ? '替换这一项' : `加入${currentSlotLabel}` }}
          </text>
        </view>
      </view>
    </template>

    <!-- ===== 搜索结果态 ===== -->
    <template v-else>
      <!-- 最近吃过 -->
      <view v-if="recent.length > 0" class="section">
        <text class="section-title">最近吃过</text>
        <view class="recent-list">
          <view v-for="r in recent" :key="r.id" class="recent-chip" @click="openById(r.id)">
            <text class="recent-name">{{ r.name }}</text>
            <text class="recent-times num">{{ r.times }} 次</text>
          </view>
        </view>
      </view>

      <!-- 搜索结果 -->
      <view v-if="searching" class="empty">
        <text class="empty-text">搜索中…</text>
      </view>

      <view v-else-if="keyword.trim().length > 0 && results.length === 0" class="empty">
        <text class="empty-icon">🔍</text>
        <text class="empty-text">没有找到「{{ keyword }}」</text>
        <text class="empty-sub">换个关键词试试</text>
      </view>

      <view v-else-if="keyword.trim().length === 0" class="empty">
        <text class="empty-icon">🍚</text>
        <text class="empty-text">搜索食物并选择份量</text>
        <text class="empty-sub">也可以从上面「最近吃过」直接选</text>
      </view>

      <view v-else class="results">
        <view v-for="f in results" :key="f.id" class="card result-card" @click="openById(f.id)">
          <view class="row-between">
            <text class="result-name">{{ f.name }}</text>
            <text v-if="f.estimated" class="badge badge-est">估算</text>
          </view>
          <view class="row-between result-sub">
            <text class="result-meta num">{{ Math.round(f.kcal) }} kcal / 100g</text>
            <text class="result-meta num">蛋白 {{ round(f.proteinG) }}g</text>
          </view>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { api, type FoodItem, type FoodUnit } from '@/api';
import { today } from '@/utils/date';

/**
 * 手动搜索 + 份量选择
 *
 * 两种进入方式：
 * 1. 记录页「手动」→ 正常新增一条餐次条目
 * 2. 识别页点菜名 → `?mode=replace` → 把新条目写回识别页
 */

/** 餐次槽位 */
const SLOTS: Array<{ slot: string; label: string }> = [
  { slot: 'breakfast', label: '早餐' },
  { slot: 'lunch', label: '午餐' },
  { slot: 'dinner', label: '晚餐' },
  { slot: 'snack', label: '加餐' },
];

const keyword = ref('');
const searching = ref(false);
const results = ref<FoodItem[]>([]);
const recent = ref<Array<{ id: number; name: string; lastDate: string; times: number }>>([]);

/** 份量选择态 */
const selected = ref<FoodItem | null>(null);
const units = ref<FoodUnit[]>([]);
const activeUnitIndex = ref(-1);
const gramsInput = ref('');
const grams = ref(0);

/** 底部餐次选择 */
const selectedSlot = ref('lunch');
const saving = ref(false);

/** 替换模式（从识别页跳过来时） */
const replaceMode = ref(false);

const currentSlotLabel = computed(
  () => SLOTS.find((s) => s.slot === selectedSlot.value)?.label ?? '午餐',
);

/** 这一份（按当前克数）的营养 */
const portionKcal = computed(() => {
  const f = selected.value;
  if (!f) return 0;
  return (f.kcal * grams.value) / 100;
});

const portionProtein = computed(() => {
  const f = selected.value;
  if (!f) return 0;
  return (f.proteinG * grams.value) / 100;
});

const portionCarbs = computed(() => {
  const f = selected.value;
  if (!f) return 0;
  return (f.carbsG * grams.value) / 100;
});

const portionFat = computed(() => {
  const f = selected.value;
  if (!f) return 0;
  return (f.fatG * grams.value) / 100;
});

function round(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** ===== 搜索（300ms 防抖） ===== */
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function onInput(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void doSearch(), 300);
}

/**
 * 请求序号 —— 防止【旧请求后到】覆盖新结果
 *
 * ⚠️ 典型场景：输入「鸡胸」发请求 → 马上改成「鸡胸脯」又发请求 →
 *    第一个请求后到，把第二个的结果覆盖掉 → 列表显示的是「鸡胸」的结果，
 *    但输入框里是「鸡胸脯」→ 用户点了却加错食物。
 *    防抖只能减少请求量，解决不了"响应乱序"。
 */
let searchSeq = 0;

async function doSearch(): Promise<void> {
  const seq = ++searchSeq;
  const q = keyword.value.trim();
  if (q.length === 0) {
    results.value = [];
    searching.value = false;
    return;
  }

  searching.value = true;
  try {
    const res = await api.foods.search(q);
    // 已经有更新的请求了 → 这次的结果作废
    if (seq !== searchSeq) return;
    results.value = res.items;
  } catch {
    if (seq !== searchSeq) return;
    results.value = [];
  } finally {
    if (seq === searchSeq) searching.value = false;
  }
}

function clearKeyword(): void {
  keyword.value = '';
  results.value = [];
}

/** ===== 份量选择 ===== */

/** 打开某个食物的份量选择 */
async function openById(id: number): Promise<void> {
  try {
    const detail = await api.foods.detail(id);
    if (!detail) {
      void uni.showToast({ title: '食物不存在', icon: 'none' });
      return;
    }

    selected.value = {
      id: detail.id,
      name: detail.name,
      category: detail.category,
      kcal: detail.kcal,
      proteinG: detail.proteinG,
      carbsG: detail.carbsG,
      fatG: detail.fatG,
      edibleRatio: detail.edibleRatio,
      source: detail.source,
      estimated: detail.estimated,
      aliases: detail.aliases ?? [],
      isUserDefined: detail.isUserDefined ?? false,
    };
    units.value = detail.units ?? [];

    // 默认单位：isDefault 的那个，否则第一个
    const defIdx = units.value.findIndex((u) => u.isDefault);
    activeUnitIndex.value = units.value.length > 0 ? (defIdx >= 0 ? defIdx : 0) : -1;

    const activeUnit = activeUnitIndex.value >= 0 ? units.value[activeUnitIndex.value] : undefined;
    setGrams(activeUnit ? activeUnit.grams : 100);
  } catch {
    // request.ts 已提示
  }
}

function selectUnit(index: number): void {
  activeUnitIndex.value = index;
  const u = units.value[index];
  if (u) setGrams(u.grams);
}

/** 设置克数 */
function setGrams(g: number): void {
  const rounded = Math.round(g * 10) / 10;
  grams.value = rounded;
  gramsInput.value = String(Number.isInteger(rounded) ? rounded : rounded.toFixed(1));
}

function onGramsInput(): void {
  const v = Number.parseFloat(gramsInput.value);
  grams.value = Number.isFinite(v) && v > 0 ? Math.min(3000, v) : 0;
  // 手输克数时取消单位选中态
  activeUnitIndex.value = -1;
}

function closePortion(): void {
  selected.value = null;
  units.value = [];
  grams.value = 0;
  gramsInput.value = '';
  activeUnitIndex.value = -1;
}

/** ===== 保存 ===== */
async function addToMeal(): Promise<void> {
  if (saving.value) return;
  const f = selected.value;
  if (!f) return;
  if (grams.value <= 0) {
    void uni.showToast({ title: '请输入克数', icon: 'none' });
    return;
  }

  saving.value = true;
  try {
    const payload = {
      foodId: f.id,
      displayName: f.name,
      weightG: Math.round(grams.value * 10) / 10,
      kcal: Math.round(portionKcal.value),
      proteinG: Math.round(portionProtein.value * 10) / 10,
      carbsG: Math.round(portionCarbs.value * 10) / 10,
      fatG: Math.round(portionFat.value * 10) / 10,
      estimated: f.estimated,
    };

    // 替换模式：把新条目写回识别页的 pending 数据
    if (replaceMode.value) {
      uni.setStorageSync('pending_replace_result', payload);
      void uni.navigateBack();
      return;
    }

    await api.meals.create({
      date: today(),
      slot: selectedSlot.value,
      name: '',
      source: 'manual',
      note: null,
      items: [payload],
    });
    void uni.showToast({ title: '已添加', icon: 'none' });
    setTimeout(() => void uni.navigateBack(), 800);
  } catch {
    // request.ts 已提示
  } finally {
    saving.value = false;
  }
}

/** ===== 初始化 ===== */
async function loadRecent(): Promise<void> {
  try {
    const res = await api.foods.recent();
    recent.value = res.items;
  } catch {
    recent.value = [];
  }
}

onLoad((options) => {
  if (options?.mode === 'replace') {
    replaceMode.value = true;
  }
  void loadRecent();
});
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4;
  padding-bottom: 300rpx;
}

/* ===== 搜索框 ===== */
.search-bar {
  display: flex;
  align-items: center;
  background: $card;
  border-radius: $r-md;
  padding: $sp-2 $sp-3;
  margin-bottom: $sp-3;
}

.search-input {
  flex: 1;
  font-size: $fs-md;
  color: $text;
}

.search-placeholder {
  color: #c0c0c0;
}

.search-clear {
  font-size: $fs-md;
  color: $text-sub;
  padding-left: $sp-2;
}

/* ===== 分区 ===== */
.section {
  margin-bottom: $sp-4;
}

.recent-list {
  display: flex;
  flex-wrap: wrap;
  margin-top: $sp-2;
}

.recent-chip {
  display: flex;
  align-items: center;
  background: $card;
  border: 1px solid $border;
  border-radius: 999px;
  padding: $sp-1 $sp-3;
  margin: 0 $sp-2 $sp-2 0;
}

.recent-name {
  font-size: $fs-sm;
  color: $text;
  margin-right: $sp-2;
}

.recent-times {
  font-size: $fs-xs;
  color: $text-sub;
}

/* ===== 搜索结果 ===== */
.result-card {
  margin-bottom: $sp-2;
}

.result-name {
  font-size: $fs-md;
  color: $text;
}

.badge-est {
  font-size: $fs-xs;
  color: $warning;
  background: rgba(245, 165, 36, 0.12);
  padding: 0 8px;
  border-radius: $r-sm;
  line-height: 20px;
}

.result-sub {
  margin-top: $sp-1;
}

.result-meta {
  font-size: $fs-xs;
  color: $text-sub;
}

/* ===== 份量选择 ===== */
.portion-card {
  margin-bottom: $sp-3;
}

.portion-name {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.portion-close {
  font-size: $fs-md;
  color: $text-sub;
  padding: 0 $sp-2;
}

.units {
  margin-top: $sp-3;
}

.units-label {
  font-size: $fs-sm;
  color: $text-sub;
  margin-bottom: $sp-1;
  display: block;
}

.unit-list {
  display: flex;
  flex-wrap: wrap;
}

.unit-chip {
  display: flex;
  align-items: center;
  background: $bg;
  border: 1px solid $border;
  border-radius: $r-md;
  padding: $sp-2 $sp-3;
  margin: 0 $sp-2 $sp-2 0;
}

.unit-chip-active {
  background: $brand;
  border-color: $brand;
}

.unit-name {
  font-size: $fs-sm;
  color: $text;
  margin-right: $sp-2;
}

.unit-grams {
  font-size: $fs-xs;
  color: $text-sub;
}

.unit-chip-active .unit-name,
.unit-chip-active .unit-grams {
  color: #fff;
}

.grams-row {
  margin-top: $sp-3;
}

.grams-input-wrap {
  align-items: center;
  background: $bg;
  border-radius: $r-md;
  padding: $sp-2 $sp-3;
}

.grams-input {
  flex: 1;
  font-size: $fs-lg;
  color: $text;
}

.grams-unit {
  font-size: $fs-sm;
  color: $text-sub;
  margin-left: $sp-2;
}

/* 实时营养 */
.nutrition {
  display: flex;
  margin-top: $sp-4;
  padding-top: $sp-3;
  border-top: 1px solid $border;
}

.nutrition-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.nutrition-value {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.nutrition-value.protein {
  color: $protein;
}

.nutrition-value.carb {
  color: $carb;
}

.nutrition-value.fat {
  color: $fat;
}

.nutrition-label {
  font-size: $fs-xs;
  color: $text-sub;
  margin-top: 2rpx;
}

/* ===== 底部保存条 ===== */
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

.slot-picker {
  display: flex;
  margin-bottom: $sp-3;
}

.slot-chip {
  flex: 1;
  text-align: center;
  font-size: $fs-sm;
  color: $text-sub;
  padding: $sp-2 0;
  margin: 0 $sp-1;
  border-radius: $r-md;
  background: $bg;
}

.slot-chip-active {
  background: $brand;
  color: #fff;
}

.add-btn {
  height: 84rpx;
  border-radius: $r-md;
  background: $accent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.add-btn-disabled {
  opacity: 0.5;
}

.add-btn-text {
  font-size: $fs-md;
  font-weight: 600;
  color: #fff;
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
</style>
