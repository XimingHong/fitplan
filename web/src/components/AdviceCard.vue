<template>
  <view class="card advice-card" :class="`advice-${suggestion.type}`">
    <!-- 序号 + 类型标题 -->
    <view class="row head">
      <text class="idx num">{{ index + 1 }}</text>
      <text class="type-label" :class="`type-${suggestion.type}`">{{ typeLabel }}</text>
      <text class="food-name">{{ suggestion.foodName }}</text>
    </view>

    <!-- 建议正文 -->
    <view class="content">{{ suggestion.content }}</view>

    <!-- 影响量 -->
    <view class="row impacts">
      <text class="impact num" :class="kcalClass">kcal {{ signed(suggestion.kcalImpact) }}</text>
      <text class="impact num" :class="proteinClass">
        蛋白 {{ signed(suggestion.proteinImpact) }}g
      </text>
      <text v-if="suggestion.grams > 0" class="impact num grams num">
        建议 {{ suggestion.grams }}g
      </text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AdviceSuggestion } from '@/api';

/**
 * 单条建议卡片
 *
 * type 决定配色：add=绿(success)、reduce=红(danger)、swap=蓝(info)
 */
const props = defineProps<{
  suggestion: AdviceSuggestion;
  index: number;
}>();

const typeLabel = computed(() => {
  switch (props.suggestion.type) {
    case 'add':
      return '增加';
    case 'reduce':
      return '减少';
    case 'swap':
      return '替换';
    default:
      return '建议';
  }
});

/** 带符号的数值 */
function signed(v: number): string {
  const r = Math.round(v);
  return r > 0 ? `+${r}` : String(r);
}

const kcalClass = computed(() => (props.suggestion.kcalImpact > 0 ? 'pos' : 'neg'));

const proteinClass = computed(() => (props.suggestion.proteinImpact > 0 ? 'pos' : 'neg'));
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.advice-card {
  margin-bottom: $sp-3;
  border-left: 6rpx solid $border;
}

/* ===== type 配色 ===== */
.advice-add {
  border-left-color: $success;
}

.advice-reduce {
  border-left-color: $danger;
}

.advice-swap {
  border-left-color: $info;
}

.head {
  margin-bottom: $sp-2;
}

.idx {
  width: 40rpx;
  height: 40rpx;
  line-height: 40rpx;
  text-align: center;
  border-radius: 50%;
  background: $bg;
  color: $text-sub;
  font-size: $fs-sm;
  margin-right: $sp-2;
  flex-shrink: 0;
}

.type-label {
  font-size: $fs-xs;
  padding: 2px 10px;
  border-radius: $r-sm;
  margin-right: $sp-2;
  flex-shrink: 0;
}

.type-add {
  color: $success;
  background: rgba(22, 163, 74, 0.12);
}

.type-reduce {
  color: $danger;
  background: rgba(229, 72, 77, 0.12);
}

.type-swap {
  color: $info;
  background: rgba(59, 130, 246, 0.12);
}

.food-name {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
  flex: 1;
  min-width: 0;
}

.content {
  font-size: $fs-sm;
  color: $text;
  line-height: 1.6;
}

.impacts {
  margin-top: $sp-2;
  flex-wrap: wrap;
}

.impact {
  font-size: $fs-xs;
  color: $text-sub;
  margin-right: $sp-3;
}

.impact.pos {
  color: $success;
}

.impact.neg {
  color: $danger;
}

.grams {
  color: $text-sub;
}
</style>
