/**
 * 图表坐标计算
 *
 * 抽成独立模块是为了【可测】—— 组件里的 canvas 绘制逻辑没法在单测里跑，
 * 复制一份算法到测试里就等于没测（两边会各自漂移）。
 */

/** 一个数据点 */
export interface ChartPoint {
  date: string;
  weightKg: number;
}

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
 *
 * @param points 已按日期升序排列的数据点
 * @param index 目标点的下标
 * @param plotLeft 绘图区左边界（px）
 * @param plotWidth 绘图区宽度（px）
 */
export function xByDate(
  points: readonly ChartPoint[],
  index: number,
  plotLeft: number,
  plotWidth: number,
): number {
  if (points.length === 1) return plotLeft + plotWidth / 2;

  // 退化路径：按序号等距
  const fallback = plotLeft + (index / (points.length - 1)) * plotWidth;

  const firstT = Date.parse(points[0]?.date ?? '');
  const lastT = Date.parse(points[points.length - 1]?.date ?? '');
  const curT = Date.parse(points[index]?.date ?? '');
  if (!Number.isFinite(firstT) || !Number.isFinite(lastT) || lastT <= firstT) {
    return fallback; // 日期非法或全在同一天 → 退回等距
  }
  if (!Number.isFinite(curT)) return fallback;

  return plotLeft + ((curT - firstT) / (lastT - firstT)) * plotWidth;
}

/**
 * 数值 → Y 像素（值越大越靠上）
 *
 * @param value 要定位的数值
 * @param min Y 轴最小值
 * @param max Y 轴最大值
 * @param plotBottom 绘图区底边（px）
 * @param plotHeight 绘图区高度（px）
 */
export function yByValue(
  value: number,
  min: number,
  max: number,
  plotBottom: number,
  plotHeight: number,
): number {
  const span = max - min > 0 ? max - min : 1;
  return plotBottom - ((value - min) / span) * plotHeight;
}

/**
 * Y 轴取值范围（含目标体重，上下各留余量）
 *
 * ⚠️ 所有点一样时（span = 0）不能除零 —— 用 ±1 兜底。
 */
export function yRange(
  values: readonly number[],
  target?: number | null,
  padRatio = 0.15,
): { min: number; max: number } {
  const all = [...values];
  if (target !== null && target !== undefined && Number.isFinite(target) && target > 0) {
    all.push(target);
  }
  if (all.length === 0) return { min: 0, max: 1 };

  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min;
  const pad = span > 0 ? span * padRatio : 1;
  return { min: min - pad, max: max + pad };
}
