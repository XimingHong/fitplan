import { describe, expect, it } from 'vitest';
import {
  allocateSlotKcal,
  buildDietPlan,
  type DietFood,
  type DietPlan,
} from '../src/calc/diet.js';
import type { Goal, MacroTarget } from '../src/types/profile.js';

/**
 * 配餐算法（§7）
 *
 * ⚠️ 这个模块之前【没有任何测试覆盖】 —— 贪心配平在极端档案下的表现完全没验证过。
 */

/** 一个覆盖各功能分组的候选池（数值取自 CFCT） */
const FOODS: DietFood[] = [
  {
    id: 1,
    name: '鸡胸脯肉',
    category: 'protein',
    kcalPer100: 118,
    proteinPer100: 24.6,
    carbsPer100: 0.6,
    fatPer100: 1.9,
  },
  {
    id: 2,
    name: '鸡蛋',
    category: 'protein',
    kcalPer100: 144,
    proteinPer100: 13.3,
    carbsPer100: 2.8,
    fatPer100: 8.8,
  },
  {
    id: 3,
    name: '纯牛奶',
    category: 'protein',
    kcalPer100: 54,
    proteinPer100: 3.0,
    carbsPer100: 3.4,
    fatPer100: 3.2,
  },
  {
    id: 4,
    name: '瘦牛肉',
    category: 'protein',
    kcalPer100: 106,
    proteinPer100: 20.2,
    carbsPer100: 1.2,
    fatPer100: 2.3,
  },
  {
    id: 5,
    name: '米饭',
    category: 'carb',
    kcalPer100: 116,
    proteinPer100: 2.6,
    carbsPer100: 25.9,
    fatPer100: 0.3,
  },
  {
    id: 6,
    name: '馒头',
    category: 'carb',
    kcalPer100: 223,
    proteinPer100: 7.0,
    carbsPer100: 47.0,
    fatPer100: 1.1,
  },
  {
    id: 7,
    name: '红薯',
    category: 'carb',
    kcalPer100: 90,
    proteinPer100: 1.6,
    carbsPer100: 20.7,
    fatPer100: 0.2,
  },
  {
    id: 8,
    name: '西兰花',
    category: 'vegetable',
    kcalPer100: 36,
    proteinPer100: 4.1,
    carbsPer100: 4.3,
    fatPer100: 0.6,
  },
  {
    id: 9,
    name: '大白菜',
    category: 'vegetable',
    kcalPer100: 20,
    proteinPer100: 1.5,
    carbsPer100: 3.2,
    fatPer100: 0.1,
  },
  {
    id: 10,
    name: '花生油',
    category: 'fat',
    kcalPer100: 899,
    proteinPer100: 0,
    carbsPer100: 0,
    fatPer100: 99.9,
  },
  {
    id: 11,
    name: '核桃',
    category: 'fat',
    kcalPer100: 646,
    proteinPer100: 14.9,
    carbsPer100: 19.1,
    fatPer100: 58.8,
  },
  {
    id: 12,
    name: '苹果',
    category: 'fruit',
    kcalPer100: 53,
    proteinPer100: 0.2,
    carbsPer100: 13.5,
    fatPer100: 0.2,
  },
];

/** 造一个配平的宏量目标 */
function macros(kcal: number, protein: number, carbs: number, fat: number): MacroTarget {
  const computed = protein * 4 + carbs * 4 + fat * 9;
  return {
    targetKcal: kcal,
    proteinG: protein,
    carbsG: carbs,
    fatG: fat,
    computedKcal: computed,
    errorKcal: computed - kcal,
  };
}

/** 递归找出所有非有限数字 */
function findNonFinite(value: unknown, path = ''): string[] {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? [] : [`${path}=${value}`];
  }
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findNonFinite(v, `${path}[${i}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => findNonFinite(v, path ? `${path}.${k}` : k));
  }
  return [];
}

describe('餐次热量分配', () => {
  it('⚠️ 四餐之和恒等于目标热量（不是"±10 kcal"）', () => {
    // 目标热量几乎不会正好是 10 的倍数 —— 早期版本在 target=3475 时会稳定差 5 kcal
    for (const target of [1200, 1500, 1734, 2056, 2647, 3475, 4001]) {
      for (const goal of ['cut', 'maintain', 'bulk'] as Goal[]) {
        const alloc = allocateSlotKcal(target, goal);
        expect(alloc.reduce((a, b) => a + b, 0)).toBe(target);
        expect(alloc.every((v) => Number.isFinite(v))).toBe(true);
      }
    }
  });

  it('加餐为 0 时不算这一餐', () => {
    // bulk 的加餐是 5%，1200 kcal → 60 kcal，仍是一餐
    const alloc = allocateSlotKcal(1200, 'bulk');
    expect(alloc.length).toBe(4);
    expect(alloc[3]).toBeGreaterThan(0);
  });

  it('比例符合目标', () => {
    const alloc = allocateSlotKcal(1000, 'cut');
    expect(alloc[0]).toBe(300); // 早 30%
    expect(alloc[1]).toBe(350); // 午 35%
    expect(alloc[2]).toBe(250); // 晚 25%
  });
});

describe('配餐结果', () => {
  const cases: Array<[string, number, MacroTarget]> = [
    ['极低热量 1200', 1200, macros(1200, 120, 100, 40)],
    ['常规 2000', 2000, macros(2000, 130, 220, 55)],
    ['极高 3500', 3500, macros(3500, 180, 400, 90)],
    ['碳水为 0', 2000, macros(2000, 130, 0, 55)],
    ['脂肪为 0', 2000, macros(2000, 130, 220, 0)],
    ['蛋白极高（占 80%）', 2000, macros(2000, 400, 50, 50)],
    ['蛋白为 0', 2000, macros(2000, 0, 220, 55)],
  ];

  for (const [name, kcal, m] of cases) {
    it(`⚠️ ${name} → 四餐热量和 === 目标、每餐 ≥3 种、偏差 ≤10%、无 NaN`, () => {
      const plan = buildDietPlan({ targetKcal: kcal, macros: m, goal: 'cut', foods: FOODS });

      // ① 四餐热量和 === 目标
      const sum = plan.slots.reduce((a, s) => a + s.targetKcal, 0);
      expect(sum).toBe(kcal);

      // ② 每餐热量偏差 ≤ 10%
      for (const slot of plan.slots) {
        if (slot.targetKcal === 0) continue;
        expect(Math.abs(slot.kcalDeviation)).toBeLessThanOrEqual(0.1);
      }

      // ③ 每餐至少 3 种食物
      for (const slot of plan.slots) {
        if (slot.targetKcal === 0) continue;
        expect(slot.items.length).toBeGreaterThanOrEqual(3);
      }

      // ④ 没有 NaN / Infinity
      expect(findNonFinite(plan)).toEqual([]);
    });
  }

  it('⚠️ 各餐宏量之和与目标的误差 ≤5%', () => {
    const target = macros(2000, 130, 220, 55);
    const plan = buildDietPlan({ targetKcal: 2000, macros: target, goal: 'cut', foods: FOODS });

    const sum = (pick: (s: (typeof plan.slots)[number]) => number): number =>
      plan.slots.reduce((a, s) => a + pick(s), 0);

    const protein = sum((s) => s.items.reduce((a, i) => a + i.proteinG, 0));
    const carbs = sum((s) => s.items.reduce((a, i) => a + i.carbsG, 0));
    const fat = sum((s) => s.items.reduce((a, i) => a + i.fatG, 0));

    expect(Math.abs(protein - target.proteinG) / target.proteinG).toBeLessThanOrEqual(0.05);
    expect(Math.abs(carbs - target.carbsG) / target.carbsG).toBeLessThanOrEqual(0.05);
    expect(Math.abs(fat - target.fatG) / target.fatG).toBeLessThanOrEqual(0.05);
  });

  it('空候选池 → 不崩溃，四餐仍有目标（每餐 0 种）', () => {
    const plan = buildDietPlan({
      targetKcal: 2000,
      macros: macros(2000, 130, 220, 55),
      goal: 'cut',
      foods: [],
    });
    expect(plan.slots.length).toBe(4);
    expect(findNonFinite(plan)).toEqual([]);
  });

  it('全部忌口 → 同空池，不崩溃', () => {
    const plan = buildDietPlan({
      targetKcal: 2000,
      macros: macros(2000, 130, 220, 55),
      goal: 'cut',
      foods: FOODS,
      excludeFoodIds: FOODS.map((f) => f.id),
    });
    expect(plan.slots.length).toBe(4);
    expect(findNonFinite(plan)).toEqual([]);
  });

  it('⚠️ 份量上下限随餐次热量缩放（小餐次不该塞大份量）', () => {
    // 加餐目标 = 200 kcal（2000 的 10%），不能塞进「蔬菜200g×2+蛋白200g+主食300g」
    const plan = buildDietPlan({
      targetKcal: 2000,
      macros: macros(2000, 130, 220, 55),
      goal: 'cut',
      foods: FOODS,
    });
    const snack = plan.slots.find((s) => s.slot === 'snack');
    expect(snack).toBeDefined();
    if (!snack) return;
    const snackKcal = snack.items.reduce((a, i) => a + i.kcal, 0);
    // 加餐实际热量不该超过目标的 2 倍
    expect(snackKcal).toBeLessThanOrEqual(snack.targetKcal * 2);
  });

  it('同输入两次 → 完全一致（纯函数）', () => {
    const input = {
      targetKcal: 2000,
      macros: macros(2000, 130, 220, 55),
      goal: 'cut' as Goal,
      foods: FOODS,
    };
    const a: DietPlan = buildDietPlan(input);
    const b: DietPlan = buildDietPlan(input);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
