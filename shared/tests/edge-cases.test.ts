import { describe, expect, it } from 'vitest';
import { computeTargets, weeklyTrainingExtraFromPlan } from '../src/calc/compute.js';
import { allocateMacros, calcCalorieTarget } from '../src/calc/macros.js';
import { estimateWeeks } from '../src/calc/goal-weight.js';
import {
  estimateDurationMin,
  estimateTrainingKcal,
  SPLIT_TEMPLATES,
} from '../src/calc/training.js';
import { buildSlotPlan } from '../src/calc/diet.js';
import {
  matchFood,
  normalizeFoodName,
  searchFoods,
  similarity,
} from '../src/matching/food-match.js';
import type { UserProfile } from '../src/types/profile.js';

const profile: UserProfile = {
  sex: 'male',
  age: 30,
  heightCm: 175,
  weightKg: 70,
  targetWeightKg: null,
  activityLevel: 'moderate',
  goal: 'cut',
  trainingFreq: 3,
  equipment: 'gym',
  bmiStandard: 'cn',
};

describe('computeTargets —— 钳制与训练消耗', () => {
  it('PAL 上限被触发时把原因带出来', () => {
    const r = computeTargets({ profile, weeklyTrainingExtraKcal: 100000 });
    expect(r.calories.clamped).toBe(true);
    expect(r.calories.clampReason).toBe('pal_cap');
  });

  it('weeklyTrainingExtraFromPlan 汇总各天的训练消耗', () => {
    const days = [
      { exercises: [{ pattern: 'squat', sets: 4, restSec: 90 }] },
      { exercises: [{ pattern: 'horizontal_push', sets: 3, restSec: 90 }] },
    ];
    const extra = weeklyTrainingExtraFromPlan(days, 70);
    expect(extra).toBeGreaterThan(0);
    // 体重翻倍 → 消耗翻倍
    expect(weeklyTrainingExtraFromPlan(days, 140)).toBeGreaterThan(extra);
  });

  it('空计划 → 0', () => {
    expect(weeklyTrainingExtraFromPlan([], 70)).toBe(0);
  });
});

describe('calcCalorieTarget —— 钳制原因', () => {
  it('赤字被压到体重的 1%/周 → max_deficit', () => {
    // 体重很小 → 赤字上限很小 → 触发 max_deficit
    const r = calcCalorieTarget({
      sex: 'male',
      weightKg: 40,
      bmr: 1200,
      tdee: 2000,
      goal: 'cut',
      goalWeightKg: 38,
    });
    expect(r.clamped).toBe(true);
    expect(r.clampReason).toBe('max_deficit');
  });

  it('BMR 下限优先于绝对下限时原因是 bmr_floor', () => {
    const r = calcCalorieTarget({
      sex: 'female',
      weightKg: 60,
      bmr: 1400,
      tdee: 1500,
      goal: 'cut',
      goalWeightKg: 55,
    });
    expect(r.clampReason).toBe('bmr_floor');
  });
});

describe('allocateMacros —— 极端输入', () => {
  it('蛋白基数大到顶满 40% 热量上限时，碳水仍不为负', () => {
    const m = allocateMacros({
      targetKcal: 1500,
      weightKg: 300,
      goal: 'cut',
      goalWeightKg: 300,
    });
    expect(m.carbsG).toBeGreaterThanOrEqual(0);
    expect(m.errorKcal).toBeLessThanOrEqual(5);
  });

  it('极小目标热量也能配平（不抛错）', () => {
    const m = allocateMacros({ targetKcal: 1200, weightKg: 30, goal: 'cut', goalWeightKg: 30 });
    expect(m.proteinG).toBeGreaterThanOrEqual(0);
    expect(m.carbsG).toBeGreaterThanOrEqual(0);
    expect(m.errorKcal).toBeLessThanOrEqual(5);
  });
});

describe('estimateWeeks —— 边界', () => {
  it('目标体重 ≥ 当前体重 → null（不需要减）', () => {
    expect(estimateWeeks(70, 70)).toBeNull();
    expect(estimateWeeks(70, 75)).toBeNull();
  });

  it('体重为 0 → null', () => {
    expect(estimateWeeks(0, 70)).toBeNull();
  });
});

describe('estimateDurationMin / estimateTrainingKcal —— 边界', () => {
  it('空动作列表 → 只有热身时间', () => {
    expect(estimateDurationMin({ exercises: [] })).toBe(6);
    expect(estimateTrainingKcal({ exercises: [] }, 70)).toBe(0);
  });

  it('未知 pattern 用保守的默认 MET', () => {
    const k = estimateTrainingKcal(
      { exercises: [{ pattern: 'unknown', sets: 3, restSec: 60 }] },
      70,
    );
    expect(k).toBeGreaterThan(0);
  });

  it('体重大 → 消耗大', () => {
    const day = { exercises: [{ pattern: 'squat', sets: 3, restSec: 60 }] };
    expect(estimateTrainingKcal(day, 100)).toBeGreaterThan(estimateTrainingKcal(day, 50));
  });
});

describe('buildSlotPlan —— 边界与降级', () => {
  it('食物池为空 → 返回空项且不崩', () => {
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.44, fat: 0.25 }, [], []);
    expect(plan.items).toHaveLength(0);
    expect(plan.kcalOverflow).toBe(false);
  });

  it('只有蔬菜可用时也能配出餐次', () => {
    const vegOnly = [
      {
        id: 1,
        name: '大白菜',
        category: 'vegetable' as const,
        kcalPer100: 17,
        proteinPer100: 1.5,
        carbsPer100: 3.2,
        fatPer100: 0.1,
      },
    ];
    const plan = buildSlotPlan('lunch', 300, 10, { carbs: 0.44, fat: 0.25 }, vegOnly, []);
    expect(plan.items.length).toBeGreaterThan(0);
  });

  it('脂肪超标时标记 fatOverflow', () => {
    const fatty = [
      {
        id: 1,
        name: '五花肉',
        category: 'protein' as const,
        kcalPer100: 508,
        proteinPer100: 7.7,
        carbsPer100: 2.4,
        fatPer100: 53,
      },
    ];
    // 目标脂肪占比 70% → 目标脂肪 23g，但五花肉本身脂肪率极高 → 必然超标
    const plan = buildSlotPlan('lunch', 300, 5, { carbs: 0.05, fat: 0.7 }, fatty, []);
    expect(plan.fatOverflow).toBe(true);
  });
});

describe('normalizeFoodName —— 更多边界', () => {
  it('去掉中英文括号混排', () => {
    expect(normalizeFoodName('牛奶（全脂）')).toBe('牛奶');
    expect(normalizeFoodName('牛奶(全脂)')).toBe('牛奶');
  });

  it('去掉常见标点', () => {
    expect(normalizeFoodName('苹果·红富士')).toBe('苹果红富士');
  });

  it('保留中文烹饪词', () => {
    expect(normalizeFoodName('糖醋里脊')).toBe('糖醋里脊');
    expect(normalizeFoodName('白切鸡')).toBe('白切鸡');
  });

  it('去掉阿拉伯数字量词组合', () => {
    expect(normalizeFoodName('2个鸡蛋')).toBe('鸡蛋');
  });
});

describe('matchFood —— 更多边界', () => {
  const pool = [
    { id: 1, name: '米饭(蒸)', aliases: ['白米饭'] },
    { id: 2, name: '鸡蛋', aliases: ['水煮蛋'] },
    { id: 3, name: '牛奶', aliases: ['纯牛奶'] },
  ];

  it('别名精确命中', () => {
    const r = matchFood('水煮蛋', pool);
    expect(r.food?.id).toBe(2);
    expect(r.level).toBe('alias');
  });

  it('查询串更长时走 contains', () => {
    const r = matchFood('蒸米饭', pool);
    expect(r.food?.id).toBe(1);
  });

  it('空别名数组不报错', () => {
    const r = matchFood('米饭', [{ id: 9, name: '米饭', aliases: [] }]);
    expect(r.food?.id).toBe(9);
  });
});

describe('searchFoods —— 更多边界', () => {
  it('无结果时 hasMore 为 false', () => {
    const { results, hasMore } = searchFoods('zzzz', [{ id: 1, name: '米饭', aliases: [] }]);
    expect(results).toHaveLength(0);
    expect(hasMore).toBe(false);
  });

  it('拼音首字母只对全字母查询生效', () => {
    // "米饭" 的拼音是 m-i-f-a-n，前缀是 "mi"
    const pool = [{ id: 1, name: '米饭', aliases: ['mifan'] }];
    expect(searchFoods('mi', pool).results.length).toBeGreaterThan(0);
    // 查询里的数字是噪声，归一化后仍应命中（"米1" → "米" → 命中"米饭"）
    expect(searchFoods('米1', pool).results.length).toBeGreaterThan(0);
    // 拼音分支只对纯字母查询生效：中文查询不走拼音逻辑
    expect(searchFoods('米', pool).results.length).toBeGreaterThan(0);
  });

  it('similarity 对空串返回 0', () => {
    expect(similarity('', 'abc')).toBe(0);
  });
});

describe('SPLIT_TEMPLATES —— 模板完整性', () => {
  it('6 套模板都有对应天数的训练日', () => {
    for (const [freq, template] of Object.entries(SPLIT_TEMPLATES)) {
      expect(template.days.length).toBe(Number(freq));
      for (const day of template.days) {
        expect(day.slots.length).toBeGreaterThan(0);
        expect(day.focusParts.length).toBeGreaterThan(0);
      }
    }
  });
});
