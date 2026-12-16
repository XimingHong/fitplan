<template>
  <view class="macro-bars">
    <view v-for="item in rows" :key="item.key" class="macro-row">
      <view class="macro-head">
        <text class="macro-label">{{ item.label }}</text>
        <text class="macro-value num">
          <text class="num">{{ formatNum(item.current) }}</text>
          <text class="macro-target num">/{{ formatNum(item.target) }}g</text>
        </text>
      </view>
      <view class="track">
        <!-- ⚠️ style 必须绑【字符串】—— 微信小程序的 :style 不支持对象，
             绑对象的话小程序端宽度/颜色全都不生效（进度条画不出来） -->
        <view class="fill" :style="`width:${item.percent}%;background:${item.color}`"></view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/**
 * 宏量进度条（蛋白 / 碳水 / 脂肪）
 *
 * ⚠️ 三色必须与品牌绿区分开（§12.1）：
 *    蛋白=蓝、碳水=紫、脂肪=琥珀。品牌绿只留给按钮和标题。
 */

const props = defineProps<{
  /** 已摄入蛋白（g） */
  protein: number;
  /** 已摄入碳水（g） */
  carb: number;
  /** 已摄入脂肪（g） */
  fat: number;
  /** 目标宏量（g） */
  targets: {
    proteinG: number;
    carbsG: number;
    fatG: number;
  };
}>();

const PROTEIN_COLOR = '#3b82f6'; // 蓝
const CARB_COLOR = '#a855f7'; // 紫
const FAT_COLOR = '#f59e0b'; // 琥珀
const OVER_COLOR = '#f5a524'; // 超额用 warning

/** 一行宏量的展示模型 */
interface MacroRow {
  key: string;
  label: string;
  current: number;
  target: number;
  /** 0~100，填充宽度百分比 */
  percent: number;
  /** 是否超额 */
  over: boolean;
  /** 填充色：正常用宏量色，超额用 warning */
  color: string;
}

/** 数值兜底：NaN / Infinity / 负数一律当 0 */
function safe(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 目标为 0 时比例算作 0（避免 NaN），但超额判断仍按实际值走 */
function buildRow(
  key: string,
  label: string,
  current: number,
  target: number,
  color: string,
): MacroRow {
  const cur = safe(current);
  const tgt = safe(target);
  const percent = tgt > 0 ? Math.min((cur / tgt) * 100, 100) : 0;
  const over = tgt > 0 && cur > tgt;
  return {
    key,
    label,
    current: cur,
    target: tgt,
    percent,
    over,
    color: over ? OVER_COLOR : color,
  };
}

const rows = computed<MacroRow[]>(() => [
  buildRow('protein', '蛋白', props.protein, props.targets.proteinG, PROTEIN_COLOR),
  buildRow('carb', '碳水', props.carb, props.targets.carbsG, CARB_COLOR),
  buildRow('fat', '脂肪', props.fat, props.targets.fatG, FAT_COLOR),
]);

/** 数值格式化：去掉小数点尾巴（整数就是整数） */
function formatNum(value: number): string {
  const v = safe(value);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.macro-bars {
  display: flex;
  flex-direction: column;
  gap: $sp-4;
}

.macro-row {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.macro-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.macro-label {
  font-size: $fs-sm;
  color: $text-sub;
}

.macro-value {
  font-size: $fs-sm;
  color: $text;
  font-weight: 600;
}

.macro-target {
  color: $text-sub;
  font-weight: 400;
  margin-left: 2px;
}

.track {
  height: 12px;
  border-radius: $r-sm;
  background: #eceef1;
  overflow: hidden;
}

.fill {
  height: 100%;
  border-radius: $r-sm;
  transition: width 0.25s ease;
}
</style>
