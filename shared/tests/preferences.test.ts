import { describe, expect, it } from 'vitest';
import {
  buildPlan,
  difficultyAdjustByTime,
  difficultyFromExperience,
  difficultyFromIntensity,
  INTENSITY_LABEL,
  partsToFavor,
  partsToReduce,
  resolveDifficultyLimit,
  setsFromSessionMinutes,
  TIME_LABEL,
  warmupAdjustByTime,
  type ExerciseSeed,
  type PlanContext,
  type PlanPreference,
} from '../src/index.js';

/**
 * 锻炼偏好必须【真的影响】训练计划
 *
 * ⚠️ 这些偏好之前只是"存下来"，计划生成完全不看它们 ——
 *    用户选了"轻松"，计划里照样出现 advanced 动作。
 *    这里的测试就是防止它再退化成摆设。
 */

function ex(
  name: string,
  part: ExerciseSeed['part'],
  pattern: ExerciseSeed['pattern'],
  difficulty: ExerciseSeed['difficulty'] = 'beginner',
): ExerciseSeed {
  return {
    name,
    nameEn: name,
    part,
    subPart: 'flat',
    equipment: 'bodyweight',
    difficulty,
    pattern,
    sets: 3,
    reps: '8-12',
    restSec: 90,
    tempo: null,
    keyPoints: [],
    mistakes: [],
    unilateral: false,
    alternatives: [],
  };
}

const POOL: ExerciseSeed[] = [
  ex('上斜俯卧撑', 'chest', 'horizontal_push', 'intermediate'),
  ex('标准俯卧撑', 'chest', 'horizontal_push', 'beginner'),
  ex('哑铃卧推', 'chest', 'horizontal_push', 'advanced'),
  ex('哑铃推举', 'shoulders', 'vertical_push', 'advanced'),
  ex('坐姿划船', 'back', 'horizontal_pull', 'beginner'),
  ex('引体向上', 'back', 'vertical_pull', 'advanced'),
  ex('深蹲', 'legs', 'squat', 'advanced'),
  ex('徒手深蹲', 'legs', 'squat', 'beginner'),
  ex('臀桥', 'glutes', 'hinge', 'beginner'),
  ex('平板支撑', 'core', 'isolation', 'beginner'),
];

const CTX: PlanContext = {
  trainingFreq: 3,
  equipment: 'gym',
  focus: 'general',
  maxDifficulty: 'advanced',
};

function pref(over: Partial<PlanPreference> = {}): PlanPreference {
  return {
    experience: 'year_plus',
    intensity: 'moderate',
    preferredTime: 'any',
    sessionMinutes: 45,
    favoredParts: [],
    reducedParts: [],
    ...over,
  };
}

/** 计划里出现的所有动作难度 */
function difficulties(plan: ReturnType<typeof buildPlan>): string[] {
  return plan.days.flatMap((d) => d.exercises.map((e) => e.name));
}

describe('强度偏好 → 难度上限', () => {
  it('轻松 → 只用 beginner 动作', () => {
    expect(difficultyFromIntensity('light')).toBe('beginner');
    expect(difficultyFromIntensity('moderate')).toBe('intermediate');
    expect(difficultyFromIntensity('challenging')).toBe('advanced');
  });

  it('⚠️ 选了"轻松"，计划里就不能出现 advanced 动作', () => {
    const plan = buildPlan(POOL, { ...CTX, preference: pref({ intensity: 'light' }) });
    const names = difficulties(plan);
    expect(names).not.toContain('哑铃卧推');
    expect(names).not.toContain('哑铃推举');
    expect(names).not.toContain('引体向上');
  });

  it('选了"有挑战" → 允许 advanced 动作', () => {
    const plan = buildPlan(POOL, { ...CTX, preference: pref({ intensity: 'challenging' }) });
    expect(difficulties(plan)).toContain('哑铃卧推');
  });
});

describe('训练时段 → 强度与热身', () => {
  it('晚上 → 强度上限降一档（别影响睡眠）', () => {
    expect(difficultyAdjustByTime('evening')).toBe('intermediate');
    expect(difficultyAdjustByTime('morning')).toBeNull();
    expect(difficultyAdjustByTime('noon')).toBeNull();
    expect(difficultyAdjustByTime('afternoon')).toBeNull();
    expect(difficultyAdjustByTime('any')).toBeNull();
  });

  it('早上 → 热身多 3 分钟', () => {
    expect(warmupAdjustByTime('morning')).toBe(3);
    expect(warmupAdjustByTime('evening')).toBe(0);
  });

  it('⚠️ 三个来源取最严：基础难度 + 强度偏好 + 时段', () => {
    // 基础 beginner + 强度 challenging + 晚上 → 仍应是 beginner
    expect(resolveDifficultyLimit('challenging', 'evening', 'beginner')).toBe('beginner');
    // 基础 advanced + 强度 moderate + 晚上 → moderate（两者都是 intermediate，取更严）
    expect(resolveDifficultyLimit('moderate', 'evening', 'advanced')).toBe('intermediate');
    // 基础 advanced + 强度 challenging + 中午 → advanced
    expect(resolveDifficultyLimit('challenging', 'noon', 'advanced')).toBe('advanced');
  });

  it('⚠️ 晚上训练 → 计划里不出现 advanced 动作', () => {
    const plan = buildPlan(POOL, { ...CTX, preference: pref({ preferredTime: 'evening' }) });
    expect(difficulties(plan)).not.toContain('哑铃卧推');
  });

  it('⚠️ 早上训练 → 预计时长多 3 分钟（热身更长）', () => {
    const any = buildPlan(POOL, { ...CTX, preference: pref({ preferredTime: 'any' }) });
    const morning = buildPlan(POOL, { ...CTX, preference: pref({ preferredTime: 'morning' }) });
    const a = any.days.reduce((n, d) => n + d.durationMin, 0);
    const m = morning.days.reduce((n, d) => n + d.durationMin, 0);
    expect(m).toBe(a + 3 * any.days.length);
  });
});

describe('单次训练时长 → 组数上限', () => {
  it('时长越长，允许的组数越多（单调不减，且封顶 5 组）', () => {
    const s30 = setsFromSessionMinutes(30);
    const s45 = setsFromSessionMinutes(45);
    const s60 = setsFromSessionMinutes(60);
    const s90 = setsFromSessionMinutes(90);
    expect(s30).toBeLessThan(s45);
    expect(s45).toBeLessThanOrEqual(s60);
    expect(s60).toBeLessThanOrEqual(s90);
    // ⚠️ 上限是 5 组 —— 45 分钟和 90 分钟会封顶到同一个值（不是 bug，是上限）
    expect(s90).toBeLessThanOrEqual(5);
  });

  it('⚠️ 选了 30 分钟 → 动作组数不超过对应上限', () => {
    const plan = buildPlan(POOL, { ...CTX, preference: pref({ sessionMinutes: 30 }) });
    const cap = setsFromSessionMinutes(30);
    for (const day of plan.days) {
      for (const e of day.exercises) {
        expect(e.sets).toBeLessThanOrEqual(cap);
      }
    }
  });
});

describe('喜欢的/不想练的类型 → 部位配额', () => {
  it('partsToFavor / partsToReduce 映射到部位', () => {
    const p = {
      preferredTypes: ['cardio'],
      avoidTypes: ['strength'],
    } as unknown as Parameters<typeof partsToFavor>[0];
    expect(partsToFavor(p)).toContain('cardio');
    expect(partsToReduce(p).length).toBeGreaterThan(0);
  });

  it('⚠️ 不想练力量 → 力量类动作变少', () => {
    const withStrength = buildPlan(POOL, CTX);
    const withoutStrength = buildPlan(POOL, {
      ...CTX,
      preference: pref({ reducedParts: ['chest', 'shoulders', 'back'] }),
    });
    const count = (plan: ReturnType<typeof buildPlan>): number =>
      plan.days.reduce(
        (n, d) =>
          n + d.exercises.filter((e) => ['chest', 'shoulders', 'back'].includes(e.part)).length,
        0,
      );
    expect(count(withoutStrength)).toBeLessThanOrEqual(count(withStrength));
  });
});

describe('训练经验 → 难度上限（取代"体重记录推断"）', () => {
  it('auto → 不设限（沿用 App 的推断）', () => {
    expect(difficultyFromExperience('auto', 3)).toBeNull();
  });

  it('⚠️ 自填的经验要【取代】推断值，不能与之取更严', () => {
    // 模拟：App 推断出 beginner（体重记录只有 1 天），但用户自填"练了一年以上的"
    const inferred = 'beginner';
    const plan = buildPlan(POOL, {
      ...CTX,
      maxDifficulty: inferred,
      preference: pref({ experience: 'year_plus', intensity: 'challenging' }),
    });
    // ⚠️ 如果只是"取更严"，这里会被 beginner 压死 → 永远没有进阶动作
    expect(difficulties(plan)).toContain('哑铃卧推');
  });

  it('频率很低时，即使自填"练了一年"也不给大重量', () => {
    expect(difficultyFromExperience('year_plus', 1)).toBe('intermediate');
    expect(difficultyFromExperience('year_plus', 3)).toBe('advanced');
  });
});

describe('文案', () => {
  it('⚠️ 每个强度档位都有说明', () => {
    for (const label of Object.values(INTENSITY_LABEL)) {
      expect(label.length).toBeGreaterThan(6);
    }
  });

  it('⚠️ 5 个时段都有说明', () => {
    expect(Object.keys(TIME_LABEL)).toHaveLength(5);
    for (const label of Object.values(TIME_LABEL)) {
      expect(label.length).toBeGreaterThan(6);
    }
  });
});
