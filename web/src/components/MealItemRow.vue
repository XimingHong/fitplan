<template>
  <view class="item-row">
    <view class="row-between item-main">
      <!-- 左侧：菜名 + 估算角标 -->
      <view class="name-wrap">
        <text class="name">{{ item.displayName }}</text>
        <text v-if="item.estimated" class="badge badge-est">估算</text>
      </view>

      <!-- 右侧：热量 -->
      <text class="kcal num">{{ Math.round(item.kcal) }} kcal</text>
    </view>

    <view class="row-between item-sub">
      <!-- 克数：editable 时可点开弹层修改 -->
      <text class="grams num" :class="{ 'grams-editable': editable }" @click="onEditGrams">
        {{ roundWeight(item.weightG) }}g
        <text v-if="editable" class="edit-hint">· 改</text>
      </text>
      <text class="protein num">蛋白 {{ roundWeight(item.proteinG) }}g</text>
    </view>

    <!-- 克数编辑弹层 -->
    <view v-if="showEditor" class="editor-mask" @click="closeEditor">
      <view class="editor" @click.stop>
        <view class="editor-title">{{ item.displayName }} · 修改克数</view>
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
          <view class="editor-btn editor-btn-cancel" @click="closeEditor">取消</view>
          <view class="editor-btn editor-btn-ok" @click="confirmGrams">确定</view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { MealItemView } from '@/api';

/**
 * 餐次条目行
 *
 * - `editable` 为 true 时，克数可点击弹层修改
 * - 修改通过 `update` 事件抛给父组件（父组件负责调用 API）
 */
const props = withDefaults(
  defineProps<{
    item: MealItemView;
    editable?: boolean;
  }>(),
  { editable: false },
);

const emit = defineEmits<{
  (e: 'update', payload: { item: MealItemView; weightG: number }): void;
}>();

const showEditor = ref(false);
const gramsInput = ref('');

/** 克数保留一位小数，去掉多余的 .0 */
function roundWeight(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function onEditGrams(): void {
  if (!props.editable) return;
  gramsInput.value = String(Math.round(props.item.weightG));
  showEditor.value = true;
}

function closeEditor(): void {
  showEditor.value = false;
}

function confirmGrams(): void {
  const value = Number.parseFloat(gramsInput.value);
  if (!Number.isFinite(value) || value <= 0) {
    void uni.showToast({ title: '请输入有效的克数', icon: 'none' });
    return;
  }
  // 后端限制单条 ≤3000g
  const weightG = Math.min(3000, Math.round(value * 10) / 10);
  showEditor.value = false;
  emit('update', { item: props.item, weightG });
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.item-row {
  padding: $sp-2 0;
}

.item-main {
  align-items: flex-start;
}

.name-wrap {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
}

.name {
  font-size: $fs-md;
  color: $text;
  margin-right: $sp-2;
}

.kcal {
  font-size: $fs-sm;
  color: $text-sub;
  margin-left: $sp-2;
  flex-shrink: 0;
}

.item-sub {
  margin-top: $sp-1;
}

.grams {
  font-size: $fs-xs;
  color: $text-sub;
}

.grams-editable {
  color: $brand;
}

.edit-hint {
  font-size: $fs-xs;
}

.protein {
  font-size: $fs-xs;
  color: $text-sub;
}

/* 估算角标（橙色小标签） */
.badge {
  font-size: $fs-xs;
  padding: 0 6px;
  border-radius: $r-sm;
  line-height: 18px;
}

.badge-est {
  color: $warning;
  background: rgba(245, 165, 36, 0.12);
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
</style>
