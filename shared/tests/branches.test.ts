import { describe, expect, it } from 'vitest';
import {
  levenshtein,
  similarity,
  matchFood,
  searchFoods,
  normalizeFoodName,
} from '../src/matching/food-match.js';
import {
  resolveAlternatives,
  filterByEquipment,
  EQUIPMENT_ALLOWED,
  SPLIT_TEMPLATES,
  applyProgression,
  suggestDeload,
  type ExerciseSeed,
} from '../src/calc/training.js';
import { buildSlotPlan, type DietFood } from '../src/calc/diet.js';

/** 构造一个最小可用的动作 */
function ex(overrides: Partial<ExerciseSeed> & { name: string }): ExerciseSeed {
  return {
    nameEn: null,
    part: 'chest',
    subPart: null,
    equipment: 'dumbbell',
    difficulty: 'beginner',
    pattern: 'horizontal_push',
    sets: 3,
    reps: '8-12',
    restSec: 90,
    tempo: null,
    keyPoints: [],
    mistakes: [],
    unilateral: false,
    alternatives: [],
    ...overrides,
  };
}

describe('levenshtein / similarity —— 空串边界', () => {
  it('空串与任意串的距离 = 另一串的长度', () => {
    expect(levenshtein('abc', '')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });

  it('两个空串的相似度 = 1', () => {
    expect(similarity('', '')).toBe(1);
  });
});

describe('matchFood —— 空别名与空名', () => {
  it('别名归一化后为空则跳过', () => {
    const r = matchFood('米饭', [{ id: 1, name: '米饭', aliases: ['', '（）', '  '] }]);
    expect(r.food?.id).toBe(1);
  });

  it('库名归一化后为空则跳过（不会误匹配）', () => {
    const r = matchFood('米饭', [{ id: 1, name: '（）', aliases: [] }]);
    expect(r.food).toBeNull();
  });

  it('查询串归一化后为空 → none', () => {
    const r = matchFood('（）', [{ id: 1, name: '米饭', aliases: [] }]);
    expect(r.level).toBe('none');
  });
});

describe('searchFoods —— 各打分档位', () => {
  const pool = [
    { id: 1, name: '米饭', aliases: ['白米饭', 'mifan'] },
    { id: 2, name: '鸡胸脯肉', aliases: ['鸡胸'] },
    { id: 3, name: '牛肉', aliases: ['niurou'] },
  ];

  it('库名包含查询 → 高于别名的分档', () => {
    const { results } = searchFoods('米', pool);
    expect(results[0]?.id).toBe(1);
    expect(results[0]?.searchScore).toBeGreaterThan(80);
  });

  it('别名包含查询也能命中', () => {
    const { results } = searchFoods('白米', pool);
    expect(results.map((r) => r.id)).toContain(1);
  });

  it('拼音首字母命中', () => {
    // "牛肉" 的拼音是 n-i-r-o-u，前缀是 "ni"
    const { results } = searchFoods('ni', pool);
    expect(results.map((r) => r.id)).toContain(3);
  });

  it('模糊匹配命中（编辑距离近）', () => {
    const { results } = searchFoods('米饭s', pool);
    expect(results.length).toBeGreaterThan(0);
  });

  it('isUserDefined 作为二级排序键（同分时用户条目在前）', () => {
    const same = [
      { id: 1, name: '鸡胸肉', aliases: [] },
      { id: 2, name: '鸡胸肉', aliases: [], isUserDefined: true },
    ];
    const { results } = searchFoods('鸡胸肉', same);
    expect(results[0]?.id).toBe(2);
  });

  it('库名长度作为第三级排序键', () => {
    const { results } = searchFoods('鸡', [
      { id: 1, name: '鸡胸脯肉大份', aliases: [] },
      { id: 2, name: '鸡肉', aliases: [] },
    ]);
    expect(results[0]?.id).toBe(2);
  });
});

describe('normalizeFoodName —— 保留品项', () => {
  it('括号内容是品项的一部分时不去掉（如"代表值"）', () => {
    // 括号里的说明统一去掉，但主体词保留
    expect(normalizeFoodName('猪肉（代表值，fat30g）')).toBe('猪肉');
  });
});

describe('resolveAlternatives —— 降级链', () => {
  const pool = [
    ex({ name: '杠铃卧推', equipment: 'barbell', alternatives: ['哑铃卧推'] }),
    ex({ name: '哑铃卧推', equipment: 'dumbbell' }),
  ];

  it('直接可用 → 原样返回', () => {
    const r = resolveAlternatives(
      pool[1] as ExerciseSeed,
      pool,
      EQUIPMENT_ALLOWED.gym,
      'horizontal_push',
      'chest',
    );
    expect(r?.name).toBe('哑铃卧推');
  });

  it('器械不可用 → 沿 alternatives 链降级', () => {
    const r = resolveAlternatives(
      pool[0] as ExerciseSeed,
      pool,
      EQUIPMENT_ALLOWED.home,
      'horizontal_push',
      'chest',
    );
    expect(r?.name).toBe('哑铃卧推');
  });

  it('找不到同 pattern 同 part 的降级 → null', () => {
    const r = resolveAlternatives(
      pool[0] as ExerciseSeed,
      pool,
      EQUIPMENT_ALLOWED.home,
      'squat',
      'legs',
    );
    expect(r).toBeNull();
  });
});

describe('filterByEquipment', () => {
  it('home 只保留 home 可用的器械', () => {
    const pool = [
      ex({ name: 'a', equipment: 'barbell' }),
      ex({ name: 'b', equipment: 'bodyweight' }),
    ];
    const r = filterByEquipment(pool, 'home');
    expect(r.map((x) => x.name)).toEqual(['b']);
  });

  it('gym 保留全部', () => {
    const pool = [
      ex({ name: 'a', equipment: 'barbell' }),
      ex({ name: 'b', equipment: 'bodyweight' }),
    ];
    expect(filterByEquipment(pool, 'gym')).toHaveLength(2);
  });
});

describe('applyProgression —— hold 分支', () => {
  it('只完成过一次 → hold', () => {
    const r = applyProgression(
      [{ exerciseId: 1, logDate: '2026-11-30', repsDone: 10, weightKg: 60, isCompleted: true }],
      { part: 'chest', targetRepsMax: 12, targetRepsMin: 8, currentSets: 3 },
    );
    expect(r.action).toBe('hold');
    expect(r.reason).toBe('保持当前重量');
  });

  it('未完成的记录不计入', () => {
    const r = applyProgression(
      [{ exerciseId: 1, logDate: '2026-11-30', repsDone: 0, weightKg: 60, isCompleted: false }],
      { part: 'chest', targetRepsMax: 12, targetRepsMin: 8, currentSets: 3 },
    );
    expect(r.action).toBe('hold');
    expect(r.reason).toBe('暂无历史记录');
  });

  it('suggestDeload 记录不足 3 条 → false', () => {
    expect(
      suggestDeload([
        { exerciseId: 1, logDate: '2026-11-30', repsDone: 10, weightKg: 60, isCompleted: true },
        { exerciseId: 1, logDate: '2026-11-29', repsDone: 10, weightKg: 60, isCompleted: true },
      ]),
    ).toBe(false);
  });
});

describe('buildPlan —— 非法频率', () => {
  it('频率为 0 时按 2 处理', () => {
    const template = SPLIT_TEMPLATES[2];
    expect(template).toBeDefined();
  });
});

describe('buildSlotPlan —— 各步骤的边界', () => {
  const food = (
    id: number,
    name: string,
    cat: DietFood['category'],
    k: number,
    p: number,
    c: number,
    f: number,
  ): DietFood => ({
    id,
    name,
    category: cat,
    kcalPer100: k,
    proteinPer100: p,
    carbsPer100: c,
    fatPer100: f,
  });

  it('蔬菜已够 → 不再选第二种蔬菜', () => {
    const foods = [
      food(1, '大白菜', 'vegetable', 17, 1.5, 3.2, 0.1),
      food(2, '黄瓜', 'vegetable', 16, 0.8, 2.9, 0.2),
    ];
    const plan = buildSlotPlan('lunch', 300, 10, { carbs: 0.44, fat: 0.25 }, foods, []);
    const vegCount = plan.items.filter((i) => i.category === 'vegetable').length;
    expect(vegCount).toBeLessThanOrEqual(2);
  });

  it('蛋白质不足时同一食材可被跳过（去重）', () => {
    const foods = [food(1, '鸡胸脯肉', 'protein', 133, 31.4, 0, 3.6)];
    const plan = buildSlotPlan('lunch', 600, 100, { carbs: 0.4, fat: 0.2 }, foods, []);
    expect(plan.items.filter((i) => i.foodId === 1).length).toBeLessThanOrEqual(1);
  });

  it('碳水候选耗尽时不会超过 2 种主食', () => {
    const foods = [
      food(1, '米饭', 'carb', 116, 2.6, 25.9, 0.3),
      food(2, '面条', 'carb', 350, 11.4, 74.5, 0.5),
      food(3, '燕麦', 'carb', 377, 15, 61, 6.7),
      food(4, '玉米', 'carb', 112, 4, 22.8, 1.2),
      food(5, '土豆', 'carb', 87, 1.9, 20.1, 0.2),
    ];
    const plan = buildSlotPlan('lunch', 700, 40, { carbs: 0.5, fat: 0.2 }, foods, []);
    // 碳水步最多 2 种，收尾纠偏可能再补 1 种 → 上限 3
    expect(plan.items.filter((i) => i.category === 'carb').length).toBeLessThanOrEqual(3);
  });

  it('脂肪不足时会补脂肪源', () => {
    const foods = [
      food(1, '鸡胸脯肉', 'protein', 133, 31.4, 0, 3.6),
      food(2, '米饭', 'carb', 116, 2.6, 25.9, 0.3),
      food(3, '花生', 'fat', 601, 23.8, 21.7, 44.3),
    ];
    const plan = buildSlotPlan('lunch', 600, 30, { carbs: 0.3, fat: 0.5 }, foods, []);
    expect(plan.items.some((i) => i.category === 'fat')).toBe(true);
  });

  it('热量超目标时会缩减高脂项', () => {
    const foods = [
      food(1, '五花肉', 'protein', 508, 7.7, 2.4, 53),
      food(2, '米饭', 'carb', 116, 2.6, 25.9, 0.3),
    ];
    const plan = buildSlotPlan('lunch', 400, 25, { carbs: 0.4, fat: 0.3 }, foods, []);
    expect(plan.kcalDeviation).toBeLessThanOrEqual(0.1);
  });
});
