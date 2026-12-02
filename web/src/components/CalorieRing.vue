<template>
  <view class="ring-wrap" :style="wrapStyle">
    <canvas :canvas-id="canvasId" :id="canvasId" class="ring-canvas" :style="canvasStyle"></canvas>
  </view>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onMounted, ref, watch } from 'vue';

/**
 * 热量环（canvas 自绘，不引入任何图表库）
 *
 * ⚠️ 小程序端 canvas 是最高层级，会盖住 view/text，
 *    所以圆心的文字用 canvas 自己画（fillText），不要叠 view。
 */

const props = withDefaults(
  defineProps<{
    /** 已摄入热量（kcal） */
    value: number;
    /** 目标热量（kcal） */
    target: number;
    /** 环直径，单位 rpx */
    size?: number;
  }>(),
  { size: 220 },
);

/** canvas-id 必须是唯一字符串（多实例共存时不能重复） */
const canvasId = `calorie-ring-${Math.random().toString(36).slice(2, 10)}`;

/** 组件实例：小程序端 createCanvasContext 需要它才能在组件内找到 canvas */
const instance = getCurrentInstance();

/** 是否已经挂载（未挂载时 canvas 还不存在，不能画） */
const mounted = ref(false);

/** canvas 的像素尺寸（用系统信息 + upx2px 算，不能写死 rpx） */
const canvasPx = ref(0);

const wrapStyle = computed(() => `width:${props.size}rpx;height:${props.size}rpx;`);
const canvasStyle = computed(() => `width:${props.size}rpx;height:${props.size}rpx;`);

/** 百分比（0~1），target<=0 时按 0 处理，避免 NaN */
const ratio = computed(() => {
  const t = props.target;
  const v = props.value;
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(v / t, 1);
});

/** 是否超额（超出目标） */
const over = computed(() => {
  const t = props.target;
  const v = props.value;
  return Number.isFinite(t) && t > 0 && Number.isFinite(v) && v > t;
});

/** 百分比文案 */
const percentText = computed(() => {
  const t = props.target;
  if (!Number.isFinite(t) || t <= 0) return '0%';
  const v = Number.isFinite(props.value) && props.value > 0 ? props.value : 0;
  return `${Math.round((v / t) * 100)}%`;
});

/** 品牌绿；超额用 danger */
const BRAND = '#2e7d32';
const DANGER = '#e5484d';
const TRACK = '#eceef1';

/** 计算 canvas 的像素尺寸 */
function computeCanvasPx(): number {
  // windowWidth 是 px，用来兜底 upx2px 在个别端上的偏差
  const sys = uni.getSystemInfoSync();
  const byRpx = uni.upx2px(props.size);
  const fallback = Math.round((sys.windowWidth / 750) * props.size);
  const px = Math.round(byRpx > 0 ? byRpx : fallback);
  return Math.max(1, px);
}

/**
 * 绘制环形进度
 *
 * ⚠️ canvas 绘制必须在下一帧、且组件已挂载之后，
 *    否则小程序端拿不到 canvas 节点。
 */
function draw(): void {
  if (!mounted.value) return;

  const px = canvasPx.value;
  if (px <= 0) return;

  const ctx = uni.createCanvasContext(canvasId, instance ?? undefined);
  const center = px / 2;
  // 线宽取直径的 8%，左右各留一点余量
  const lineWidth = Math.max(4, Math.round(px * 0.08));
  const radius = center - lineWidth / 2 - 1;

  ctx.clearRect(0, 0, px, px);

  // 底环
  ctx.beginPath();
  ctx.strokeStyle = TRACK;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.arc(center, center, radius, 0, Math.PI * 2);
  ctx.stroke();

  // 进度环
  const r = ratio.value;
  if (r > 0) {
    ctx.beginPath();
    ctx.strokeStyle = over.value ? DANGER : BRAND;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    // 从 12 点方向顺时针
    ctx.arc(center, center, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * r);
    ctx.stroke();
  }

  // ===== 圆心文字 =====
  const kcalText = Math.max(
    0,
    Math.round(Number.isFinite(props.value) ? props.value : 0),
  ).toString();

  ctx.setTextAlign('center');
  ctx.setTextBaseline('middle');

  // 主数字
  ctx.setFontSize(Math.round(px * 0.19));
  ctx.setFillStyle(over.value ? DANGER : '#1a1d21');
  ctx.fillText(kcalText, center, center - px * 0.11);

  // "/ 目标"
  ctx.setFontSize(Math.round(px * 0.095));
  ctx.setFillStyle('#6b7280');
  const targetText = Math.max(
    0,
    Math.round(Number.isFinite(props.target) ? props.target : 0),
  ).toString();
  ctx.fillText(`/ ${targetText} kcal`, center, center + px * 0.04);

  // 百分比
  ctx.setFontSize(Math.round(px * 0.085));
  ctx.setFillStyle(over.value ? DANGER : '#6b7280');
  ctx.fillText(percentText.value, center, center + px * 0.16);

  ctx.draw();
}

/** 尺寸 / 数据变化后重画 */
function redraw(): void {
  void nextTick(() => {
    draw();
  });
}

onMounted(() => {
  canvasPx.value = computeCanvasPx();
  mounted.value = true;
  redraw();
});

watch(
  () => [props.value, props.target, props.size],
  () => {
    canvasPx.value = computeCanvasPx();
    redraw();
  },
);
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.ring-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ring-canvas {
  display: block;
}
</style>
