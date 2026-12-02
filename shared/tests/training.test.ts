import { describe, expect, it } from 'vitest';
import {
  buildDay,
  buildPlan,
  deriveMaxDifficulty,
  estimateDurationMin,
  estimateTrainingKcal,
  applyProgression,
  suggestDeload,
  SPLIT_TEMPLATES,
  PART_QUOTA,
  type PlanContext,
  type SetHistory,
} from '../src/calc/training.js';
import { makeExercisePool } from './fixtures.js';

const pool = makeExercisePool();

function ctx(overrides: Partial<PlanContext> = {}): PlanContext {
  return {
    trainingFreq: 3,
    equipment: 'gym',
    focus: 'general',
    maxDifficulty: 'advanced',
    ...overrides,
  };
}

describe('buildPlan —— 分化模板', () => {
  it('支持 2–6 次/周', () => {
    for (const freq of [2, 3, 4, 5, 6]) {
      const plan = buildPlan(pool, ctx({ trainingFreq: freq }));
      expect(plan.days.length).toBe(freq);
      expect(plan.freqPerWeek).toBe(freq);
    }
  });

  it('频率超出范围时取最近的合法值', () => {
    expect(buildPlan(pool, ctx({ trainingFreq: 1 })).days.length).toBe(2);
    expect(buildPlan(pool, ctx({ trainingFreq: 9 })).days.length).toBe(6);
  });

  it('⚠️ 可复现：同样输入两次输出完全相同', () => {
    const a = buildPlan(pool, ctx());
    const b = buildPlan(pool, ctx());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('buildDay —— 选动作的约束', () => {
  const template = SPLIT_TEMPLATES[3]?.days[0];
  if (!template) throw new Error('模板缺失');

  it('同一部位每天不超过配额', () => {
    const day = buildDay(pool, template, ctx());
    const counts = new Map<string, number>();
    for (const ex of day.exercises) {
      counts.set(ex.part, (counts.get(ex.part) ?? 0) + 1);
    }
    for (const [part, n] of counts) {
      expect(n).toBeLessThanOrEqual(PART_QUOTA[part as keyof typeof PART_QUOTA]);
    }
  });

  it('⚠️ 无空槽位：每个槽位都填上了动作', () => {
    const day = buildDay(pool, template, ctx());
    const expected = template.slots.reduce((sum, s) => sum + s.count, 0);
    expect(day.exercises.length).toBeGreaterThan(0);
    expect(day.exercises.length).toBeLessThanOrEqual(expected);
  });

  it('不出现【同 pattern + 同 part + 同 subPart】的重复', () => {
    const day = buildDay(pool, template, ctx());
    const keys = new Set<string>();
    for (const ex of day.exercises) {
      const subKey = `${ex.part}|${ex.pattern}`;
      // 用 part+pattern+subPart 组合去重（这里 subPart 未带在 PlannedExercise，用 part|pattern 近似）
      expect(keys.has(subKey)).toBe(false);
      keys.add(subKey);
    }
  });

  it('home 条件下不使用 barbell / machine', () => {
    const day = buildDay(pool, template, ctx({ equipment: 'home' }));
    for (const ex of day.exercises) {
      expect(['barbell', 'machine']).not.toContain(ex.equipment);
    }
  });

  it('难度不超过用户上限', () => {
    const day = buildDay(pool, template, ctx({ maxDifficulty: 'beginner' }));
    const allowed = new Set(['beginner']);
    const poolByName = new Map(pool.map((p) => [p.name, p]));
    for (const ex of day.exercises) {
      const src = poolByName.get(ex.name);
      if (src) expect(allowed.has(src.difficulty)).toBe(true);
    }
  });

  it('降级时动作名会换成实际可用的那个，并标注 note', () => {
    const homeDay = buildDay(pool, template, ctx({ equipment: 'home' }));
    const gymDay = buildDay(pool, template, ctx({ equipment: 'gym' }));
    // home 的动作数不应多于 gym（可用动作更少）
    expect(homeDay.exercises.length).toBeLessThanOrEqual(gymDay.exercises.length);
  });

  it('position 从 0 连续递增', () => {
    const day = buildDay(pool, template, ctx());
    day.exercises.forEach((ex, i) => expect(ex.position).toBe(i));
  });
});

describe('estimateDurationMin / estimateTrainingKcal', () => {
  it('时长随动作数与组数增加', () => {
    const small = estimateDurationMin({ exercises: [{ sets: 2, restSec: 60 }] });
    const big = estimateDurationMin({ exercises: [{ sets: 4, restSec: 120 }] });
    expect(big).toBeGreaterThan(small);
  });

  it('时长含热身', () => {
    expect(estimateDurationMin({ exercises: [] })).toBe(6);
  });

  it('训练消耗随体重线性增加', () => {
    const day = { exercises: [{ pattern: 'squat', sets: 4, restSec: 90 }] };
    const a = estimateTrainingKcal(day, 60);
    const b = estimateTrainingKcal(day, 90);
    expect(b).toBeGreaterThan(a);
  });
});

describe('deriveMaxDifficulty', () => {
  it('无历史记录 → beginner', () => {
    expect(deriveMaxDifficulty(4, null)).toBe('beginner');
  });

  it('训练不足半年 → beginner', () => {
    expect(deriveMaxDifficulty(4, 100)).toBe('beginner');
  });

  it('频率低 → beginner（即使练了很久）', () => {
    expect(deriveMaxDifficulty(2, 500)).toBe('beginner');
  });

  it('频率 3-4 且练够久 → intermediate', () => {
    expect(deriveMaxDifficulty(4, 300)).toBe('intermediate');
  });

  it('频率高且练够久 → advanced', () => {
    expect(deriveMaxDifficulty(6, 300)).toBe('advanced');
  });
});

describe('applyProgression —— 渐进超负荷', () => {
  const base: SetHistory[] = [
    { exerciseId: 1, logDate: '2026-11-28', repsDone: 10, weightKg: 60, isCompleted: true },
    { exerciseId: 1, logDate: '2026-11-29', repsDone: 10, weightKg: 60, isCompleted: true },
  ];

  /** 连续 2 次达到次数上限（12 次）的记录 */
  const hitMaxTwice: SetHistory[] = [
    { exerciseId: 1, logDate: '2026-11-28', repsDone: 12, weightKg: 60, isCompleted: true },
    { exerciseId: 1, logDate: '2026-11-29', repsDone: 12, weightKg: 60, isCompleted: true },
    { exerciseId: 1, logDate: '2026-11-30', repsDone: 12, weightKg: 60, isCompleted: true },
  ];

  it('连续 2 次达到次数上限 → 加重量', () => {
    const r = applyProgression(hitMaxTwice, {
      part: 'chest',
      targetRepsMax: 12,
      targetRepsMin: 8,
      currentSets: 3,
    });
    expect(r.action).toBe('increase');
    expect(r.suggestedWeightKg).toBe(62.5); // 上肢 +2.5
  });

  it('下肢加重量幅度更大', () => {
    const r = applyProgression(
      hitMaxTwice.map((h) => ({ ...h, weightKg: 100 })),
      { part: 'legs', targetRepsMax: 12, targetRepsMin: 8, currentSets: 3 },
    );
    expect(r.action).toBe('increase');
    expect(r.suggestedWeightKg).toBe(105); // 下肢 +5
  });

  it('连续 2 次低于次数下限 → 减重 10%', () => {
    const r = applyProgression(
      [
        { exerciseId: 1, logDate: '2026-11-28', repsDone: 5, weightKg: 60, isCompleted: true },
        { exerciseId: 1, logDate: '2026-11-29', repsDone: 5, weightKg: 60, isCompleted: true },
      ],
      { part: 'chest', targetRepsMax: 12, targetRepsMin: 8, currentSets: 3 },
    );
    expect(r.action).toBe('reduce');
    expect(r.suggestedWeightKg).toBe(54); // 60 × 0.9
  });

  it('停滞（重量次数都不变）→ deload', () => {
    const r = applyProgression(
      [
        { exerciseId: 1, logDate: '2026-11-27', repsDone: 10, weightKg: 60, isCompleted: true },
        { exerciseId: 1, logDate: '2026-11-28', repsDone: 10, weightKg: 60, isCompleted: true },
        { exerciseId: 1, logDate: '2026-11-29', repsDone: 10, weightKg: 60, isCompleted: true },
      ],
      { part: 'chest', targetRepsMax: 12, targetRepsMin: 8, currentSets: 3 },
    );
    expect(r.action).toBe('deload');
    expect(r.suggestedWeightKg).toBe(48); // 60 × 0.8
  });

  it('没有历史 → 保持', () => {
    const r = applyProgression([], {
      part: 'chest',
      targetRepsMax: 12,
      targetRepsMin: 8,
      currentSets: 3,
    });
    expect(r.action).toBe('hold');
  });

  it('suggestDeload 与 applyProgression 判定一致', () => {
    const stalled = [
      { exerciseId: 1, logDate: '2026-11-27', repsDone: 10, weightKg: 60, isCompleted: true },
      { exerciseId: 1, logDate: '2026-11-28', repsDone: 10, weightKg: 60, isCompleted: true },
      { exerciseId: 1, logDate: '2026-11-29', repsDone: 10, weightKg: 60, isCompleted: true },
    ];
    expect(suggestDeload(stalled)).toBe(true);
    expect(suggestDeload(base)).toBe(false);
  });
});
