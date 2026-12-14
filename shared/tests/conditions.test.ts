import { describe, expect, it } from 'vitest';
import {
  buildConstraints,
  CONDITION_RULES,
  difficultyLimit,
  findViolatingConstraint,
  guessConditionKey,
  INJURY_DISCLAIMER,
  isExcluded,
  SEVERITY_LABEL,
  type ExerciseSeed,
} from '../src/index.js';
import { buildPlan, PART_QUOTA, type PlanContext } from '../src/index.js';

/**
 * 运动损伤避让规则（§新增）
 *
 * ⚠️ 这些测试的价值不在"代码能跑"，而在证明：
 *   ① 规则确实排除了该排的动作
 *   ② 排除后【不会产生空槽位】（计划仍然完整）
 *   ③ 严重程度越严，避让越强
 *   ④ 免责/隐私文案到位
 */

/** 造一个动作 */
function ex(
  name: string,
  part: ExerciseSeed['part'],
  pattern: ExerciseSeed['pattern'],
  difficulty: ExerciseSeed['difficulty'] = 'beginner',
  equipment: ExerciseSeed['equipment'] = 'bodyweight',
  alternatives: string[] = [],
): ExerciseSeed {
  return {
    name,
    nameEn: name,
    part,
    subPart: 'flat',
    equipment,
    difficulty,
    pattern,
    sets: 3,
    reps: '8-12',
    restSec: 90,
    tempo: null,
    keyPoints: [],
    mistakes: [],
    unilateral: false,
    alternatives,
  };
}

/** 一个覆盖各部位的最小动作池 */
const POOL: ExerciseSeed[] = [
  ex('杠铃深蹲', 'legs', 'squat', 'intermediate', 'barbell', ['徒手深蹲']),
  ex('徒手深蹲', 'legs', 'squat', 'beginner', 'bodyweight'),
  ex('臀桥', 'glutes', 'hinge', 'beginner', 'bodyweight'),
  ex('硬拉', 'back', 'hinge', 'advanced', 'barbell', ['罗马尼亚硬拉']),
  ex('罗马尼亚硬拉', 'legs', 'hinge', 'intermediate', 'barbell'),
  ex('杠铃卧推', 'chest', 'horizontal_push', 'intermediate', 'barbell', ['哑铃卧推']),
  ex('哑铃卧推', 'chest', 'horizontal_push', 'beginner', 'dumbbell'),
  ex('俯卧撑', 'chest', 'horizontal_push', 'beginner', 'bodyweight'),
  ex('引体向上', 'back', 'vertical_pull', 'advanced', 'bodyweight', ['高位下拉']),
  ex('高位下拉', 'back', 'vertical_pull', 'beginner', 'machine'),
  ex('杠铃推举', 'shoulders', 'vertical_push', 'intermediate', 'barbell', ['哑铃推举']),
  ex('哑铃推举', 'shoulders', 'vertical_push', 'beginner', 'dumbbell'),
  ex('坐姿划船', 'back', 'horizontal_pull', 'beginner', 'machine'),
  ex('平板支撑', 'core', 'isolation', 'beginner', 'bodyweight'),
  ex('俄罗斯转体', 'core', 'rotation', 'beginner', 'bodyweight'),
];

const CTX: PlanContext = {
  trainingFreq: 3,
  equipment: 'gym',
  focus: 'general',
  maxDifficulty: 'intermediate',
};

describe('运动损伤规则表', () => {
  it('每种预设损伤都有标签、说明和替代方向', () => {
    for (const rule of Object.values(CONDITION_RULES)) {
      expect(rule.label.length).toBeGreaterThan(0);
      expect(rule.guidance.length).toBeGreaterThan(10);
      expect(rule.bodyPart.length).toBeGreaterThan(0);
      // 自定义类型由用户自己填，允许为空
      if (rule.key !== 'custom') {
        expect(rule.alternatives.length).toBeGreaterThan(0);
      }
    }
  });

  it('⚠️ 免责文案不能出现诊断/治疗/疗效类的断言', () => {
    // 这段文案会展示给用户，必须避免"治愈""疗效""诊断"这类词
    for (const word of ['治愈', '疗效', '根治', '诊断为', '包好', '保证']) {
      expect(INJURY_DISCLAIMER).not.toContain(word);
    }
    // 必须包含"不构成医疗建议"和"立即停止"
    expect(INJURY_DISCLAIMER).toContain('不构成医疗建议');
    expect(INJURY_DISCLAIMER).toContain('立即停止');
  });

  it('严重程度都有中文标签', () => {
    expect(SEVERITY_LABEL.mild).toBe('轻微');
    expect(SEVERITY_LABEL.moderate).toBe('中等');
    expect(SEVERITY_LABEL.severe).toBe('较重');
  });
});

describe('buildConstraints', () => {
  it('膝伤 → 避开 squat 模式', () => {
    const c = buildConstraints([{ key: 'knee', severity: 'mild' }]);
    expect(c).toHaveLength(1);
    expect(c[0]?.avoidPatterns).toContain('squat');
  });

  it('⚠️ 严重程度越高 → 避让越强', () => {
    const mild = buildConstraints([{ key: 'lower_back', severity: 'mild' }]);
    const severe = buildConstraints([{ key: 'lower_back', severity: 'severe' }]);
    // mild 只避模式，severe 还压难度上限
    expect(severe[0]?.maxDifficulty).not.toBeNull();
    expect(mild[0]?.maxDifficulty).toBeNull();
  });

  it('同类型重复登记 → 合并成一条，取更严的', () => {
    const c = buildConstraints([
      { key: 'knee', severity: 'mild' },
      { key: 'knee', severity: 'severe' },
    ]);
    expect(c).toHaveLength(1);
    expect(c[0]?.severity).toBe('severe');
  });

  it('⚠️ 合并结果与登记顺序无关（回归：曾出现"先mild后severe漏封顶"）', () => {
    const mildFirst = buildConstraints([
      { key: 'knee', severity: 'mild' },
      { key: 'knee', severity: 'severe' },
    ]);
    const severeFirst = buildConstraints([
      { key: 'knee', severity: 'severe' },
      { key: 'knee', severity: 'mild' },
    ]);
    expect(mildFirst).toEqual(severeFirst);
    // severe 的封顶必须生效
    expect(mildFirst[0]?.maxDifficulty).toBe('beginner');
  });

  it('⚠️ 合并时也要重算难度上限（不只是 severity 字段）', () => {
    // recovery 规则自身有 beginner 封顶 —— 合并后不能丢
    const c = buildConstraints([
      { key: 'recovery', severity: 'mild' },
      { key: 'recovery', severity: 'severe' },
    ]);
    expect(c[0]?.maxDifficulty).toBe('beginner');
    expect(c[0]?.avoidPatterns).toContain('squat');
  });

  it('⚠️ 预设类型下用户额外勾的避让部位也要生效（不能静默丢掉）', () => {
    const c = buildConstraints([
      { key: 'knee', severity: 'mild', avoidParts: ['chest'], avoidPatterns: ['carry'] },
    ]);
    expect(c[0]?.avoidParts).toContain('chest');
    expect(c[0]?.avoidPatterns).toContain('carry');
  });

  it('custom → 用户显式指定的部位/模式生效', () => {
    const c = buildConstraints([
      { key: 'custom', severity: 'mild', avoidParts: ['shoulders'], avoidPatterns: ['carry'] },
    ]);
    expect(c[0]?.avoidParts).toContain('shoulders');
    expect(c[0]?.avoidPatterns).toContain('carry');
  });

  it('多条约束 → 难度上限取最严', () => {
    const c = buildConstraints([
      { key: 'cardio', severity: 'moderate' },
      { key: 'recovery', severity: 'severe' },
    ]);
    expect(difficultyLimit(c)).toBe('beginner');
  });
});

describe('动作排除', () => {
  const knee = buildConstraints([{ key: 'knee', severity: 'moderate' }]);

  it('深蹲被排除，臀桥不排除', () => {
    const squat = POOL.find((p) => p.name === '杠铃深蹲');
    const bridge = POOL.find((p) => p.name === '臀桥');
    expect(squat).toBeDefined();
    expect(bridge).toBeDefined();
    expect(isExcluded(squat!, knee)).toBe(true);
    expect(isExcluded(bridge!, knee)).toBe(false);
  });

  it('能说出是哪个约束排除了它', () => {
    const squat = POOL.find((p) => p.name === '杠铃深蹲');
    const c = findViolatingConstraint(squat!, knee);
    expect(c?.label).toBe('膝关节');
  });

  it('腰伤 → 排除 hinge（硬拉）', () => {
    const back = buildConstraints([{ key: 'lower_back', severity: 'moderate' }]);
    const deadlift = POOL.find((p) => p.name === '硬拉');
    expect(isExcluded(deadlift!, back)).toBe(true);
  });
});

describe('编排器集成', () => {
  it('⚠️ 膝伤时计划里不再出现深蹲', () => {
    const constraints = buildConstraints([{ key: 'knee', severity: 'moderate' }]);
    const plan = buildPlan(POOL, { ...CTX, constraints });
    const names = plan.days.flatMap((d) => d.exercises.map((e) => e.name));
    expect(names).not.toContain('杠铃深蹲');
    expect(names).not.toContain('徒手深蹲');
  });

  it('⚠️ 排除后计划仍然完整（不能有空训练日）', () => {
    const constraints = buildConstraints([
      { key: 'knee', severity: 'severe' },
      { key: 'lower_back', severity: 'severe' },
      { key: 'shoulder', severity: 'severe' },
    ]);
    const plan = buildPlan(POOL, { ...CTX, constraints });
    for (const day of plan.days) {
      expect(day.exercises.length).toBeGreaterThan(0);
    }
  });

  it('⚠️ 通用替代日也要守部位配额（不能塞 4 个同部位动作）', () => {
    // 一个"胸部动作很多"的池：通用日如果不管配额，会挑 4 个胸部动作
    const chestHeavy: ExerciseSeed[] = [
      ex('上斜俯卧撑', 'chest', 'horizontal_push'),
      ex('下斜俯卧撑', 'chest', 'horizontal_push'),
      ex('跪姿俯卧撑', 'chest', 'horizontal_push'),
      ex('标准俯卧撑', 'chest', 'horizontal_push'),
      ex('平板支撑', 'core', 'isolation'),
      ex('臀桥', 'glutes', 'hinge'),
      ex('坐姿划船', 'back', 'horizontal_pull'),
      ex('哑铃推举', 'shoulders', 'vertical_push'),
    ];
    // 排除推日要用的所有部位 → 推日变空 → 走通用替代日
    const constraints = buildConstraints([
      {
        key: 'custom',
        severity: 'mild',
        avoidParts: ['chest', 'shoulders', 'triceps', 'biceps'],
      },
    ]);
    const plan = buildPlan(chestHeavy, { ...CTX, constraints });

    for (const day of plan.days) {
      const counts = new Map<string, number>();
      for (const e of day.exercises) {
        counts.set(e.part, (counts.get(e.part) ?? 0) + 1);
      }
      for (const [part, n] of counts) {
        expect(n).toBeLessThanOrEqual(PART_QUOTA[part as keyof typeof PART_QUOTA]);
      }
    }
  });

  it('⚠️ 避开数量按动作去重（同一动作在多个训练日被跳过只算一次）', () => {
    // 3 次/周里有两天都含腿日 → 同一个深蹲动作会被记两次
    const constraints = buildConstraints([{ key: 'knee', severity: 'moderate' }]);
    const plan = buildPlan(POOL, { ...CTX, constraints });
    const note = plan.safetyNotes[0];
    expect(note).toBeDefined();
    if (!note) return;

    // 统计 skipped 里该原因的唯一动作数，应与 skippedCount 相等
    const names = new Set(
      plan.days
        .flatMap((d) => d.skipped)
        .filter((s) => s.reason === note.label)
        .map((s) => s.name),
    );
    expect(note.skippedCount).toBe(names.size);
  });

  it('记录了被跳过的动作和原因（用户要看到"为什么少了深蹲"）', () => {
    const constraints = buildConstraints([{ key: 'knee', severity: 'moderate' }]);
    const plan = buildPlan(POOL, { ...CTX, constraints });
    const skipped = plan.days.flatMap((d) => d.skipped);
    expect(skipped.length).toBeGreaterThan(0);
    expect(skipped.some((s) => s.name === '杠铃深蹲')).toBe(true);
    expect(skipped[0]?.reason).toBe('膝关节');
  });

  it('产出针对损伤的提示和免责声明', () => {
    const constraints = buildConstraints([{ key: 'knee', severity: 'moderate' }]);
    const plan = buildPlan(POOL, { ...CTX, constraints });
    expect(plan.safetyNotes).toHaveLength(1);
    expect(plan.safetyNotes[0]?.label).toBe('膝关节');
    expect(plan.safetyNotes[0]?.skippedCount).toBeGreaterThan(0);
    expect(plan.safetyNotes[0]?.alternatives.length).toBeGreaterThan(0);
    expect(plan.disclaimer).toContain('不构成医疗建议');
  });

  it('没有约束时也要给免责声明', () => {
    const plan = buildPlan(POOL, CTX);
    expect(plan.safetyNotes).toHaveLength(0);
    expect(plan.disclaimer).toContain('不构成医疗建议');
  });

  it('⚠️ 约束不会让难度上限变松（只取更严的）', () => {
    // 用户偏好 advanced，但损伤规则要求 beginner → 只能 beginner
    const constraints = buildConstraints([{ key: 'recovery', severity: 'severe' }]);
    const plan = buildPlan(POOL, { ...CTX, maxDifficulty: 'advanced', constraints });
    // advanced 难度的动作（硬拉、引体向上）不该出现
    const names = plan.days.flatMap((d) => d.exercises.map((e) => e.name));
    expect(names).not.toContain('硬拉');
    expect(names).not.toContain('引体向上');
    // 且计划仍然完整
    for (const day of plan.days) {
      expect(day.exercises.length).toBeGreaterThan(0);
    }
  });
});

describe('自由输入猜类型', () => {
  it('常见说法能猜到', () => {
    expect(guessConditionKey('跑步久了膝盖疼')).toBe('knee');
    expect(guessConditionKey('搬东西闪到腰')).toBe('lower_back');
    expect(guessConditionKey('举手过头时肩膀不适')).toBe('shoulder');
    expect(guessConditionKey('手腕撑地疼')).toBe('wrist');
    expect(guessConditionKey('术后恢复期')).toBe('recovery');
  });

  it('⚠️ 猜不到时返回 null —— 宁可让用户明确选，也不要猜错部位', () => {
    expect(guessConditionKey('就是有点不太舒服')).toBeNull();
    expect(guessConditionKey('')).toBeNull();
  });
});
