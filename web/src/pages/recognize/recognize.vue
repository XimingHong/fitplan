<template>
  <view class="page">
    <!-- ===== 空状态（没有 pending 数据） ===== -->
    <view v-if="!hasPending" class="empty">
      <text class="empty-icon">📷</text>
      <text class="empty-text">还没有待确认的识别结果</text>
      <text class="empty-sub">先去拍一张照片吧</text>
      <view class="primary-btn" @click="goTakePhoto">
        <text class="primary-btn-text">去拍照</text>
      </view>
    </view>

    <template v-else>
      <!-- ===== 照片预览 ===== -->
      <image
        v-if="photoPath"
        class="photo"
        :src="photoPath"
        mode="aspectFill"
        @click="previewPhoto"
      />

      <!-- ===== 条目列表 ===== -->
      <view class="items">
        <view v-for="(item, index) in items" :key="index" class="card item-card">
          <view class="row-between item-head">
            <!-- 菜名：可点 → 去 food-search 替换 -->
            <view class="row name-wrap">
              <text class="name" @click="replaceItem(index)">{{ item.name }}</text>
              <text v-if="item.estimated" class="badge badge-est">估算</text>
            </view>
            <text class="kcal num">{{ Math.round(item.kcal) }} kcal</text>
          </view>

          <view class="row-between item-sub">
            <!-- 克数：可点 → 弹层改 -->
            <text class="grams num" @click="openGramsEditor(index)">
              {{ round(item.grams) }}g · 改
            </text>
            <text class="protein num">蛋白 {{ round(item.proteinG) }}g</text>
          </view>

          <!-- 置信度 -->
          <view v-if="item.confidence > 0" class="row conf-row">
            <text class="conf-text">识别置信度 {{ Math.round(item.confidence * 100) }}%</text>
          </view>

          <!-- 候选替换 -->
          <view v-if="item.candidates.length > 0" class="candidates">
            <text
              v-for="c in item.candidates"
              :key="c.foodId"
              class="candidate"
              @click="applyCandidate(index, c)"
            >
              {{ c.name }}
            </text>
          </view>

          <view class="item-actions">
            <text class="item-action item-action-del" @click="removeItem(index)">删除</text>
          </view>
        </view>
      </view>

      <!-- ===== 实时合计 ===== -->
      <view class="card total-card">
        <view class="row-between">
          <text class="total-label">合计</text>
          <text class="total-kcal num">{{ Math.round(totalKcal) }} kcal</text>
        </view>
        <view class="row-between total-sub">
          <text class="total-label num">蛋白 {{ round(totalProtein) }}g</text>
          <text class="total-label num">碳水 {{ round(totalCarbs) }}g</text>
          <text class="total-label num">脂肪 {{ round(totalFat) }}g</text>
        </view>
      </view>

      <!-- ===== 底部保存条 ===== -->
      <view class="bottom-bar">
        <!-- 餐次选择 -->
        <view class="slot-picker">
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
          class="save-btn"
          :class="{ 'save-btn-disabled': saving || items.length === 0 }"
          @click="save"
        >
          <text class="save-btn-text">
            {{ saving ? '保存中…' : `保存到${currentSlotLabel}` }}
          </text>
        </view>
      </view>
    </template>

    <!-- ===== 克数编辑弹层 ===== -->
    <view v-if="editingIndex >= 0" class="editor-mask" @click="closeGramsEditor">
      <view class="editor" @click.stop>
        <view class="editor-title">{{ editingName }} · 修改克数</view>
        <view class="row editor-input-row">
          <input
            class="editor-input num"
            type="digit"
            v-model="gramsInput"
            placeholder="克数"
            placeholder-class="editor-placeholder"
            focus
          />
          <text class="editor-unit">g</text>
        </view>
        <view class="editor-actions">
          <view class="editor-btn editor-btn-cancel" @click="closeGramsEditor">取消</view>
          <view class="editor-btn editor-btn-ok" @click="confirmGrams">确定</view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { api, type RecognizedItem } from '@/api';
import { today } from '@/utils/date';

/**
 * 识别结果确认页
 *
 * 数据来源：`uni.getStorageSync('pending_recognize')` —— { items, photoPath, date }
 * 取完立即 `uni.removeStorageSync`，避免下次进来读到脏数据。
 */

/** 餐次槽位 */
const SLOTS: Array<{ slot: string; label: string }> = [
  { slot: 'breakfast', label: '早餐' },
  { slot: 'lunch', label: '午餐' },
  { slot: 'dinner', label: '晚餐' },
  { slot: 'snack', label: '加餐' },
];

const items = ref<RecognizedItem[]>([]);
const photoPath = ref('');
const mealDate = ref(today());
const hasPending = ref(false);

const selectedSlot = ref('lunch');
const saving = ref(false);

/** 克数编辑弹层 */
const editingIndex = ref(-1);
const editingName = ref('');
const gramsInput = ref('');

const currentSlotLabel = computed(
  () => SLOTS.find((s) => s.slot === selectedSlot.value)?.label ?? '午餐',
);

/** 合计 */
const totalKcal = computed(() => items.value.reduce((s, i) => s + i.kcal, 0));
const totalProtein = computed(() => items.value.reduce((s, i) => s + i.proteinG, 0));
const totalCarbs = computed(() => items.value.reduce((s, i) => s + i.carbsG, 0));
const totalFat = computed(() => items.value.reduce((s, i) => s + i.fatG, 0));

/** 保留一位小数 */
function round(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** 待确认数据的存储结构 */
interface PendingRecognize {
  items?: RecognizedItem[];
  photoPath?: string;
  date?: string;
}

/** 读取待确认数据 */
function loadPending(): void {
  const raw = uni.getStorageSync<PendingRecognize | null>('pending_recognize');

  // 取完就删 —— 避免下次进入本页读到上一次的旧数据
  uni.removeStorageSync('pending_recognize');

  if (!raw || !Array.isArray(raw.items) || raw.items.length === 0) {
    hasPending.value = false;
    return;
  }

  items.value = raw.items;
  photoPath.value = raw.photoPath ?? '';
  mealDate.value = raw.date ?? today();
  hasPending.value = true;
}

/** 跳去搜索页替换某个条目 */
function replaceItem(index: number): void {
  const item = items.value[index];
  if (!item) return;
  // 把待替换的条目放到 storage，food-search 页面会读取
  uni.setStorageSync('pending_replace', {
    index,
    name: item.name,
    grams: item.grams,
  });
  void uni.navigateTo({ url: '/pages/food-search/food-search?mode=replace' });
}

/** 替换结果的结构（由 food-search 页写回） */
interface ReplaceResult {
  foodId: number | null;
  displayName: string;
  weightG: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  estimated: boolean;
}

/**
 * 从搜索页返回时应用替换结果
 *
 * ⚠️ 搜索页把新条目写在 `pending_replace_result` 里，
 *    这里在 onShow 时取出来写回对应的识别条目。
 */
function applyReplaceResult(): void {
  const raw = uni.getStorageSync<ReplaceResult | null>('pending_replace_result');
  if (!raw) return;

  uni.removeStorageSync('pending_replace_result');

  const idx = uni.getStorageSync<{ index?: number } | null>('pending_replace');
  const index = idx?.index ?? -1;
  // 用完即清 —— 避免下次替换时读到上一次的索引
  uni.removeStorageSync('pending_replace');
  if (index < 0 || index >= items.value.length) return;

  const item = items.value[index];
  if (!item) return;

  items.value[index] = {
    ...item,
    foodId: raw.foodId,
    name: raw.displayName,
    grams: raw.weightG,
    kcal: raw.kcal,
    proteinG: raw.proteinG,
    carbsG: raw.carbsG,
    fatG: raw.fatG,
    estimated: raw.estimated,
  };
  items.value = [...items.value];
}

/** 用候选食物替换 */
function applyCandidate(
  index: number,
  candidate: { foodId: number; name: string; kcal: number },
): void {
  const item = items.value[index];
  if (!item) return;

  // 候选的热量是 100g 口径，按当前克数换算
  const ratio = item.grams / 100;
  items.value[index] = {
    ...item,
    foodId: candidate.foodId,
    name: candidate.name,
    kcal: Math.round(candidate.kcal * ratio),
    estimated: false,
  };
  items.value = [...items.value];
}

/** 删除条目 */
function removeItem(index: number): void {
  items.value.splice(index, 1);
  items.value = [...items.value];
}

/** 打开克数编辑 */
function openGramsEditor(index: number): void {
  const item = items.value[index];
  if (!item) return;
  editingIndex.value = index;
  editingName.value = item.name;
  gramsInput.value = String(Math.round(item.grams));
}

function closeGramsEditor(): void {
  editingIndex.value = -1;
  gramsInput.value = '';
}

/** 确认克数 —— 按比例换算营养 */
function confirmGrams(): void {
  const index = editingIndex.value;
  const item = items.value[index];
  if (!item) {
    closeGramsEditor();
    return;
  }

  const value = Number.parseFloat(gramsInput.value);
  if (!Number.isFinite(value) || value <= 0) {
    void uni.showToast({ title: '请输入有效的克数', icon: 'none' });
    return;
  }

  const grams = Math.min(3000, Math.round(value * 10) / 10);
  const ratio = item.grams > 0 ? grams / item.grams : 1;

  items.value[index] = {
    ...item,
    grams,
    kcal: Math.round(item.kcal * ratio),
    proteinG: Math.round(item.proteinG * ratio * 10) / 10,
    carbsG: Math.round(item.carbsG * ratio * 10) / 10,
    fatG: Math.round(item.fatG * ratio * 10) / 10,
  };
  items.value = [...items.value];
  closeGramsEditor();
}

/** 保存到餐次 */
async function save(): Promise<void> {
  if (saving.value) return;
  if (items.value.length === 0) {
    void uni.showToast({ title: '没有可保存的条目', icon: 'none' });
    return;
  }

  saving.value = true;
  try {
    await api.meals.create({
      date: mealDate.value,
      slot: selectedSlot.value,
      name: '',
      source: 'photo',
      note: null,
      items: items.value.map((i) => ({
        foodId: i.foodId,
        displayName: i.name,
        weightG: i.grams,
        kcal: Math.round(i.kcal),
        proteinG: Math.round(i.proteinG * 10) / 10,
        carbsG: Math.round(i.carbsG * 10) / 10,
        fatG: Math.round(i.fatG * 10) / 10,
        estimated: i.estimated,
      })),
    });
    void uni.showToast({ title: '已保存', icon: 'none' });
    setTimeout(() => void uni.navigateBack(), 800);
  } catch {
    // request.ts 已提示
  } finally {
    saving.value = false;
  }
}

/** 去拍照 */
function goTakePhoto(): void {
  void uni.redirectTo({ url: '/pages/record/record' });
}

function previewPhoto(): void {
  if (!photoPath.value) return;
  void uni.previewImage({ urls: [photoPath.value], current: photoPath.value });
}

onLoad(() => {
  loadPending();
});

// 从搜索页返回时应用替换结果（onLoad 只跑一次，返回时走 onShow）
onShow(() => {
  if (hasPending.value) applyReplaceResult();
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

/* ===== 照片 ===== */
.photo {
  width: 200rpx;
  height: 200rpx;
  border-radius: $r-md;
  margin-bottom: $sp-3;
  background: $card;
}

/* ===== 条目 ===== */
.items {
  margin-bottom: $sp-3;
}

.item-card {
  margin-bottom: $sp-3;
}

.item-head {
  align-items: flex-start;
  margin-bottom: $sp-1;
}

.name-wrap {
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
}

.name {
  font-size: $fs-md;
  color: $brand;
  margin-right: $sp-2;
}

.kcal {
  font-size: $fs-sm;
  color: $text-sub;
  flex-shrink: 0;
}

.badge-est {
  font-size: $fs-xs;
  color: $warning;
  background: rgba(245, 165, 36, 0.12);
  padding: 0 8px;
  border-radius: $r-sm;
  line-height: 20px;
}

.item-sub {
  margin-top: $sp-1;
}

.grams {
  font-size: $fs-xs;
  color: $brand;
}

.protein {
  font-size: $fs-xs;
  color: $text-sub;
}

.conf-row {
  margin-top: $sp-1;
}

.conf-text {
  font-size: $fs-xs;
  color: $text-sub;
}

/* 候选 */
.candidates {
  display: flex;
  flex-wrap: wrap;
  margin-top: $sp-2;
}

.candidate {
  font-size: $fs-xs;
  color: $info;
  background: rgba(59, 130, 246, 0.1);
  padding: 2px 10px;
  border-radius: $r-sm;
  margin: 0 $sp-2 $sp-2 0;
}

.item-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: $sp-2;
  padding-top: $sp-2;
  border-top: 1px solid $border;
}

.item-action-del {
  font-size: $fs-xs;
  color: $danger;
}

/* ===== 合计 ===== */
.total-card {
  margin-bottom: $sp-3;
}

.total-label {
  font-size: $fs-sm;
  color: $text-sub;
}

.total-kcal {
  font-size: $fs-lg;
  font-weight: 600;
  color: $brand;
}

.total-sub {
  margin-top: $sp-2;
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

.save-btn {
  height: 84rpx;
  border-radius: $r-md;
  background: $accent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.save-btn-disabled {
  opacity: 0.5;
}

.save-btn-text {
  font-size: $fs-md;
  font-weight: 600;
  color: #fff;
}

/* ===== 克数编辑弹层 ===== */
.editor-mask {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}

.editor {
  width: 600rpx;
  background: $card;
  border-radius: $r-lg;
  padding: $sp-4;
}

.editor-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
  margin-bottom: $sp-3;
}

.editor-input-row {
  align-items: center;
  border-bottom: 1px solid $border;
  padding-bottom: $sp-2;
}

.editor-input {
  flex: 1;
  font-size: $fs-xl;
  color: $text;
}

.editor-placeholder {
  color: #c0c0c0;
}

.editor-unit {
  font-size: $fs-md;
  color: $text-sub;
  margin-left: $sp-2;
}

.editor-actions {
  display: flex;
  margin-top: $sp-4;
}

.editor-btn {
  flex: 1;
  text-align: center;
  font-size: $fs-md;
  padding: $sp-2 0;
  border-radius: $r-md;
}

.editor-btn-cancel {
  background: $bg;
  color: $text-sub;
  margin-right: $sp-2;
}

.editor-btn-ok {
  background: $brand;
  color: #fff;
}

/* ===== 空状态 ===== */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 160rpx 0;
}

.empty-icon {
  font-size: 80rpx;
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

.primary-btn {
  margin-top: $sp-4;
  padding: $sp-2 $sp-5;
  border-radius: 999px;
  background: $brand;
}

.primary-btn-text {
  font-size: $fs-md;
  color: #fff;
}
</style>
