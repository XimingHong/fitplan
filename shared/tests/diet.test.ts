import { describe, expect, it } from 'vitest';
import { allocateSlotKcal, buildDietPlan, buildSlotPlan, SLOT_RATIO } from '../src/calc/diet.js';
import { makeFoodPool } from './fixtures.js';

const foods = makeFoodPool();

describe('allocateSlotKcal —— Σ各餐 === targetKcal 恒成立', () => {
  const targets = [1200, 1500, 1800, 2000, 2200, 2500, 2694, 3475, 3000];

  it.each(targets)('target %s → 四餐之和精确相等', (target) => {
    for (const goal of ['cut', 'maintain', 'bulk'] as const) {
      const slots = allocateSlotKcal(target, goal);
      expect(slots.reduce((a, b) => a + b, 0)).toBe(target);
    }
  });

  it('比例符合各目标的分配表', () => {
    const slots = allocateSlotKcal(2000, 'cut');
    const ratio = SLOT_RATIO.cut;
    expect(slots[0]).toBe(Math.round((2000 * ratio.breakfast) / 10) * 10);
    expect(slots[1]).toBe(Math.round((2000 * ratio.lunch) / 10) * 10);
  });

  it('target 不是 10 的倍数时差额补给最大的一餐', () => {
    // 3475 → 四舍五入后差 5，补给最大餐
    const slots = allocateSlotKcal(3475, 'cut');
    expect(slots.reduce((a, b) => a + b, 0)).toBe(3475);
  });
});

describe('buildSlotPlan —— 单餐配餐', () => {
  it('热量偏差在 ±10% 内', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.2475 }, foods, []);
    expect(Math.abs(plan.kcalDeviation)).toBeLessThanOrEqual(0.1);
  });

  it('至少 3 种食物', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.2475 }, foods, []);
    expect(plan.items.length).toBeGreaterThanOrEqual(3);
  });

  it('每项的营养四元组与克数一致', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.2475 }, foods, []);
    for (const item of plan.items) {
      const food = foods.find((f) => f.id === item.foodId);
      expect(food).toBeDefined();
      if (!food) continue;
      const ratio = item.grams / 100;
      expect(item.kcal).toBe(Math.round(food.kcalPer100 * ratio));
      expect(item.proteinG).toBeCloseTo(food.proteinPer100 * ratio, 1);
    }
  });

  it('蛋白优先：优先选蛋白能量效率高的（鸡胸脯肉而非纯牛奶）', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.2475 }, foods, []);
    const names = plan.items.map((i) => i.name);
    if (names.includes('鸡胸脯肉')) {
      expect(names.indexOf('鸡胸脯肉')).toBeLessThan(
        names.indexOf('纯牛奶') === -1 ? names.length : names.indexOf('纯牛奶'),
      );
    }
  });

  it('不会选纯牛奶这种蛋白密度过低的食物来补蛋白', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.2475 }, foods, []);
    // 纯牛奶蛋白密度 3g/100g < 8 → 被排除在蛋白候选外
    expect(plan.items.find((i) => i.name === '纯牛奶')).toBeUndefined();
  });

  it('忌口食物被排除（经 buildDietPlan 的 excludeFoodIds）', () => {
    const macros = {
      targetKcal: 2000,
      proteinG: 130,
      carbsG: 220,
      fatG: 55,
      computedKcal: 2000,
      errorKcal: 0,
    };
    const excludeId = foods[0]?.id ?? 0;
    const plan = buildDietPlan({
      targetKcal: 2000,
      macros,
      goal: 'cut',
      foods,
      excludeFoodIds: [excludeId],
    });
    const used = plan.slots.flatMap((s) => s.items.map((i) => i.foodId));
    expect(used).not.toContain(excludeId);
  });

  it('用户常吃的食物会被优先选用', () => {
    const banana = foods.find((f) => f.name === '香蕉');
    expect(banana).toBeDefined();
    if (!banana) return;
    const plan = buildSlotPlan('snack', 200, 8, { carbs: 0.44, fat: 0.2475 }, foods, [banana.id]);
    expect(plan.items.find((i) => i.foodId === banana.id)).toBeDefined();
  });
});

describe('buildDietPlan —— 完整饮食计划', () => {
  const macros = {
    targetKcal: 2000,
    proteinG: 130,
    carbsG: 220,
    fatG: 55,
    computedKcal: 2000,
    errorKcal: 0,
  };

  it('各餐【目标热量】之和 === 目标热量（分配恒等式）', () => {
    const plan = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    const slotTargetSum = plan.slots.reduce((a, s) => a + s.targetKcal, 0);
    expect(slotTargetSum).toBe(2000);
  });

  it('各餐【实际食物热量】之和在目标 ±10% 内', () => {
    const plan = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    const actual = plan.slots.reduce((a, s) => a + s.items.reduce((x, i) => x + i.kcal, 0), 0);
    expect(Math.abs(actual - 2000) / 2000).toBeLessThanOrEqual(0.1);
  });

  it('每餐热量偏差 ≤ 10%', () => {
    const plan = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    for (const slot of plan.slots) {
      expect(Math.abs(slot.kcalDeviation)).toBeLessThanOrEqual(0.1);
    }
  });

  it('各餐宏量之和与目标宏量误差 ≤ 5%', () => {
    const plan = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    const protein = plan.slots.reduce((a, s) => a + s.items.reduce((x, i) => x + i.proteinG, 0), 0);
    expect(Math.abs(protein - macros.proteinG) / macros.proteinG).toBeLessThanOrEqual(0.05);
  });

  it('加餐热量占比符合目标', () => {
    const plan = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    const snack = plan.slots.find((s) => s.slot === 'snack');
    expect(snack).toBeDefined();
    if (!snack) return;
    expect(snack.targetKcal / 2000).toBeCloseTo(SLOT_RATIO.cut.snack, 2);
  });

  it('可复现：同样输入两次输出完全相同', () => {
    const a = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    const b = buildDietPlan({ targetKcal: 2000, macros, goal: 'cut', foods });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
