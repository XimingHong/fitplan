<template>
  <view class="chart-wrap" :style="wrapStyle">
    <canvas :canvas-id="canvasId" :id="canvasId" class="chart-canvas" :style="canvasStyle"></canvas>
    <!-- 无数据时的占位提示（画布上是最高层级，文字只能叠在外面） -->
    <view v-if="points.length === 0" class="chart-empty text-sub">还没有体重记录</view>
  </view>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onMounted, ref, watch } from 'vue';
import type { WeightPoint } from '@/api';
import { xByDate, yByValue, yRange as computeYRange, type ChartPoint } from '@/utils/chart';

/**
 * 体重趋势折线（canvas 自绘，不引入任何图表库）
 *
 * ⚠️ 小程序端 canvas 是最高层级，会盖住 view/text，
 *    所以图例/坐标轴文字都用 canvas 自己画（fillText）。
 */

const props = withDefaults(
  defineProps<{
    /** 体重记录（按日期升序） */
    points: WeightPoint[];
    /** 目标体重（画虚线），没有则不画 */
    targetWeight?: number | null;
    /** 图表高度，单位 rpx */
    height?: number;
  }>(),
  { targetWeight: null, height: 320 },
);

/** canvas-id 必须唯一（多实例共存时不能重复） */
const canvasId = `weight-chart-${Math.random().toString(36).slice(2, 10)}`;

/** 组件实例：小程序端 createCanvasContext 需要它才能在组件内找到 canvas */
const instance = getCurrentInstance();

/** 是否已经挂载（未挂载时 canvas 还不存在，不能画） */
const mounted = ref(false);

/** canvas 的像素宽高 */
const canvasW = ref(0);
const canvasH = ref(0);

const wrapStyle = computed(() => `width:100%;height:${props.height}rpx;`);
const canvasStyle = computed(() => `width:100%;height:${props.height}rpx;`);

/** 颜色 */
const BRAND = '#2e7d32';
const GRID = '#eceef1';
const TARGET = '#ff6f3c';
const FILL = 'rgba(46, 125, 50, 0.10)';
const TEXT = '#6b7280';

/** 图表内边距（像素） */
const PAD_LEFT = 44;
const PAD_RIGHT = 12;
const PAD_TOP = 14;
const PAD_BOTTOM = 26;

/** 计算 canvas 的像素尺寸（rpx → px 用 upx2px，不能写死） */
function computeCanvasSize(): void {
  const sys = uni.getSystemInfoSync();
  // 宽度：窗口宽减去页面左右内边距（页面 padding 24rpx × 2 ≈ 32px）
  const pagePad = uni.upx2px(48);
  const w = Math.max(120, Math.round(sys.windowWidth - pagePad));
  const h = Math.max(100, uni.upx2px(props.height));
  canvasW.value = w;
  canvasH.value = h;
}

/** 有效数据点（过滤掉非法体重，按日期升序） */
const validPoints = computed<ChartPoint[]>(() =>
  props.points
    .filter((p) => Number.isFinite(p.weightKg) && p.weightKg > 0)
    .map((p) => ({ date: p.date, weightKg: p.weightKg }))
    .sort((a, b) => a.date.localeCompare(b.date)),
);

/** Y 轴取值范围（含目标体重的虚线位置） */
const yAxisRange = computed<{ min: number; max: number }>(() =>
  // 上下各留 15% 余量，避免折线贴边
  computeYRange(
    validPoints.value.map((p) => p.weightKg),
    props.targetWeight,
  ),
);

/**
 * 绘制折线图
 *
 * ⚠️ 必须在下一帧、且组件已挂载之后调用，否则小程序端拿不到 canvas 节点。
 */
function draw(): void {
  if (!mounted.value) return;

  const w = canvasW.value;
  const h = canvasH.value;
  if (w <= 0 || h <= 0) return;

  const ctx = uni.createCanvasContext(canvasId, instance ?? undefined);
  ctx.clearRect(0, 0, w, h);

  const points = validPoints.value;
  if (points.length === 0) {
    ctx.draw();
    return;
  }

  const plotLeft = PAD_LEFT;
  const plotRight = w - PAD_RIGHT;
  const plotTop = PAD_TOP;
  const plotBottom = h - PAD_BOTTOM;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const { min, max } = yAxisRange.value;
  const span = max - min > 0 ? max - min : 1;

  /** 数值 → Y 像素 */
  const toY = (value: number): number => yByValue(value, min, max, plotBottom, plotH);
  /**
   * 数据点 → X 像素
   *
   * ⚠️ 必须按【日期比例】定位，不能按序号等距排。
   *    按序号排的话：12-01、12-02、12-20 三个点会被画成等距 →
   *    "12-20"紧挨着"12-02"，图上看不出这 18 天的间隔 ——
   *    而用户看体重曲线正是为了看【下降速度】。
   *
   * ⚠️ Date.parse('YYYY-MM-DD') 按 UTC 解析 —— 所有日期用同一种解析，
   *    差值比例不受时区影响（不会差一天）。
   */
  const toX = (index: number): number => xByDate(points, index, plotLeft, plotW);

  // ===== 网格 + Y 轴刻度 =====
  const gridLines = 4;
  for (let i = 0; i <= gridLines; i++) {
    const ratio = i / gridLines;
    const y = plotTop + ratio * plotH;
    const value = max - ratio * span;

    ctx.beginPath();
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 1;
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();

    ctx.setFontSize(10);
    ctx.setFillStyle(TEXT);
    ctx.setTextAlign('right');
    ctx.setTextBaseline('middle');
    ctx.fillText(value.toFixed(1), plotLeft - 6, y);
  }

  // ===== 目标体重虚线 =====
  const target = props.targetWeight;
  if (target !== null && target !== undefined && Number.isFinite(target) && target > 0) {
    const ty = toY(target);
    ctx.beginPath();
    ctx.strokeStyle = TARGET;
    ctx.lineWidth = 1;
    // ⚠️ 虚线：分段绘制（canvas setLineDash 在小程序端支持有限）
    const dash = 4;
    const gap = 4;
    for (let x = plotLeft; x < plotRight; x += dash + gap) {
      ctx.moveTo(x, ty);
      ctx.lineTo(Math.min(x + dash, plotRight), ty);
    }
    ctx.stroke();

    ctx.setFontSize(10);
    ctx.setFillStyle(TARGET);
    ctx.setTextAlign('left');
    ctx.setTextBaseline('bottom');
    ctx.fillText('目标 ' + target.toFixed(1), plotLeft + 2, ty - 2);
  }

  // ===== 折线 =====
  ctx.beginPath();
  ctx.strokeStyle = BRAND;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  points.forEach((p, index) => {
    const x = toX(index);
    const y = toY(p.weightKg);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // ===== 面积填充 =====
  if (points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(toX(0), plotBottom);
    points.forEach((p, index) => ctx.lineTo(toX(index), toY(p.weightKg)));
    ctx.lineTo(toX(points.length - 1), plotBottom);
    ctx.closePath();
    ctx.setFillStyle(FILL);
    ctx.fill();
  }

  // ===== 数据点 =====
  points.forEach((p, index) => {
    const x = toX(index);
    const y = toY(p.weightKg);
    ctx.beginPath();
    ctx.fillStyle = BRAND;
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  });

  // ===== X 轴首尾日期 =====
  ctx.setFontSize(10);
  ctx.setFillStyle(TEXT);
  ctx.setTextBaseline('top');

  const first = points[0];
  const last = points[points.length - 1];
  if (first) {
    ctx.setTextAlign('left');
    ctx.fillText(first.date.slice(5), plotLeft, plotBottom + 6);
  }
  if (last && last.date !== first?.date) {
    ctx.setTextAlign('right');
    ctx.fillText(last.date.slice(5), plotRight, plotBottom + 6);
  }

  // ===== 最新体重标注 =====
  if (last) {
    const x = toX(points.length - 1);
    const y = toY(last.weightKg);
    ctx.setFontSize(11);
    ctx.setFillStyle(BRAND);
    ctx.setTextAlign(x > plotRight - 40 ? 'right' : 'left');
    ctx.setTextBaseline('bottom');
    ctx.fillText(last.weightKg.toFixed(1) + 'kg', x, y - 6);
  }

  ctx.draw();
}

/** 尺寸 / 数据变化后重画 */
function redraw(): void {
  void nextTick(() => {
    draw();
  });
}

onMounted(() => {
  computeCanvasSize();
  mounted.value = true;
  redraw();
});

watch(
  () => [props.points, props.targetWeight, props.height],
  () => {
    computeCanvasSize();
    redraw();
  },
);
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.chart-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.chart-canvas {
  display: block;
  width: 100%;
}

.chart-empty {
  position: absolute;
  left: 0;
  right: 0;
  text-align: center;
  font-size: $fs-sm;
}
</style>
