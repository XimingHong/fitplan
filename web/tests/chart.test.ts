import { describe, expect, it } from 'vitest';
import { xByDate, yByValue, yRange, type ChartPoint } from '../src/utils/chart';

/**
 * 图表坐标计算
 *
 * ⚠️ 这些逻辑原本写在组件里，canvas 绘制没法在单测里跑。
 *    现在抽到 utils/chart.ts，组件和测试用【同一份代码】——
 *    复制一份到测试里等于没测（两边会各自漂移）。
 */

const P = (date: string, weightKg = 70): ChartPoint => ({ date, weightKg });

describe('xByDate —— X 轴按日期比例定位', () => {
  it('⚠️ 按日期比例，不是按序号等距', () => {
    const pts = [P('2026-12-01'), P('2026-12-02'), P('2026-12-20')];
    expect(Math.round(xByDate(pts, 0, 0, 100))).toBe(0);
    expect(Math.round(xByDate(pts, 2, 0, 100))).toBe(100);
    // 12-02 距 12-01 是 1 天，距 12-20 是 19 天 → 1/19 ≈ 5%
    expect(Math.round(xByDate(pts, 1, 0, 100))).toBe(5);
    // ⚠️ 按序号等距的话中间点应该在 50（那才是错的）
    expect(Math.round(xByDate(pts, 1, 0, 100))).not.toBe(50);
  });

  it('等距的日期 → 等距定位', () => {
    const pts = [P('2026-12-01'), P('2026-12-02'), P('2026-12-03')];
    expect(Math.round(xByDate(pts, 1, 0, 100))).toBe(50);
  });

  it('单点 → 居中', () => {
    expect(xByDate([P('2026-12-01')], 0, 0, 100)).toBe(50);
  });

  it('plotLeft 偏移正确', () => {
    const pts = [P('2026-12-01'), P('2026-12-02')];
    expect(xByDate(pts, 0, 30, 100)).toBe(30);
    expect(xByDate(pts, 1, 30, 100)).toBe(130);
  });

  it('同一天的多条 → 退回等距（不崩、不出 NaN）', () => {
    const pts = [P('2026-12-01'), P('2026-12-01')];
    expect(Number.isFinite(xByDate(pts, 0, 0, 100))).toBe(true);
    expect(Number.isFinite(xByDate(pts, 1, 0, 100))).toBe(true);
  });

  it('非法日期 → 退回等距，不出 NaN', () => {
    const pts = [P('bad'), P('worse')];
    expect(Number.isFinite(xByDate(pts, 0, 0, 100))).toBe(true);
    expect(Number.isFinite(xByDate(pts, 1, 0, 100))).toBe(true);
  });

  it('时区不会让最后一天差一天（统一按 UTC 解析）', () => {
    const pts = [P('2026-12-01'), P('2026-12-31')];
    expect(Math.round(xByDate(pts, 0, 0, 100))).toBe(0);
    expect(Math.round(xByDate(pts, 1, 0, 100))).toBe(100);
  });
});

describe('yByValue —— Y 轴定位', () => {
  it('最小值在底边，最大值在顶边', () => {
    expect(yByValue(0, 0, 100, 200, 100)).toBe(200);
    expect(yByValue(100, 0, 100, 200, 100)).toBe(100);
    expect(yByValue(50, 0, 100, 200, 100)).toBe(150);
  });

  it('范围退化为一个点（min === max）→ 不出 NaN', () => {
    const y = yByValue(70, 70, 70, 200, 100);
    expect(Number.isFinite(y)).toBe(true);
  });
});

describe('yRange —— Y 轴取值范围', () => {
  it('包含所有数据点和目标体重', () => {
    const r = yRange([70, 68, 72], 67);
    expect(r.min).toBeLessThanOrEqual(67);
    expect(r.max).toBeGreaterThanOrEqual(72);
  });

  it('上下留余量（折线不贴边）', () => {
    const r = yRange([70, 72]);
    expect(r.min).toBeLessThan(70);
    expect(r.max).toBeGreaterThan(72);
  });

  it('所有点一样 → 不会 min === max（除零）', () => {
    const r = yRange([70, 70, 70]);
    expect(r.max).toBeGreaterThan(r.min);
  });

  it('空数据 → 返回兜底范围', () => {
    const r = yRange([]);
    expect(Number.isFinite(r.min)).toBe(true);
    expect(Number.isFinite(r.max)).toBe(true);
    expect(r.max).toBeGreaterThan(r.min);
  });

  it('目标体重非法 → 忽略（不污染范围）', () => {
    const r = yRange([70, 71], Number.NaN);
    expect(r.max).toBeGreaterThan(71);
  });
});
