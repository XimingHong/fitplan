import type { Focus } from '../types/profile.js';

/**
 * 训练计划编排（§6）
 *
 * 全部是**纯函数、零 IO**，输入动作库 + 上下文，输出完整训练计划。
 * 可复现性是硬要求：同样的输入必须得到完全一样的输出（所以所有排序都带
 * tiebreaker，见 pickMain）。
 */

// ===== 类型 =====

import {
  difficultyLimit,
  findViolatingConstraint,
  isExcluded,
  INJURY_DISCLAIMER,
} from './conditions.js';
import type { AvoidConstraint } from './conditions.js';
import {
  difficultyFromExperience,
  resolveDifficultyLimit,
  setsFromSessionMinutes,
  warmupAdjustByTime,
} from './preferences.js';
import type { ExperienceLevel, IntensityPref, TimePref } from './preferences.js';

export type Part =
  | 'chest'
  | 'back'
  | 'legs'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'core'
  | 'full_body'
  | 'cardio'
  | 'glutes';

export type EquipmentType =
  'bodyweight' | 'dumbbell' | 'barbell' | 'machine' | 'band' | 'kettlebell' | 'cardio';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';

export type Pattern =
  | 'squat'
  | 'hinge'
  | 'horizontal_push'
  | 'horizontal_pull'
  | 'vertical_push'
  | 'vertical_pull'
  | 'isolation'
  | 'rotation'
  | 'carry';

export interface ExerciseSeed {
  name: string;
  nameEn: string | null;
  part: Part;
  /** 细分部位，如 legs 的 quads；胸/背的角度 flat/incline/decline */
  subPart: string | null;
  equipment: EquipmentType;
  difficulty: Difficulty;
  pattern: Pattern;
  sets: number;
  reps: string;
  restSec: number;
  tempo: string | null;
  keyPoints: string[];
  mistakes: string[];
  unilateral: boolean;
  /** 器械降级链（按易→难或替代顺序），name 必须是库中真实存在的动作 */
  alternatives: string[];
}

export type SlotRole = 'main' | 'secondary' | 'isolation';

export interface TrainingSlot {
  role: SlotRole;
  pattern: Pattern;
  part: Part;
  /** 该槽位期望的动作数 */
  count: number;
}

export interface DayTemplate {
  name: string;
  focusParts: Part[];
  slots: TrainingSlot[];
}

export interface SplitTemplate {
  key: string;
  freqPerWeek: number;
  days: DayTemplate[];
}

export interface PlannedExercise {
  name: string;
  part: Part;
  pattern: Pattern;
  equipment: EquipmentType;
  role: SlotRole;
  sets: number;
  reps: string;
  restSec: number;
  position: number;
  /** 降级/回填时的说明，如「替代：杠铃卧推」 */
  note: string | null;
}

export interface PlannedDay {
  dayIndex: number;
  name: string;
  focusParts: Part[];
  exercises: PlannedExercise[];
  /** 预计时长（分钟） */
  durationMin: number;
  /**
   * 因避让约束而被跳过的动作（附原因）
   *
   * ⚠️ 展示给用户看 —— 让他知道"为什么今天没有深蹲"，
   *    而不是以为计划漏了内容。
   */
  skipped: SkippedExercise[];
  /**
   * 这一天的说明（比如"因膝伤调整为通用训练"）
   */
  note?: string | null;
  /**
   * 非空 = 这天是休息日（所有可用动作都被避让了）
   *
   * ⚠️ **绝不允许静默给一个空训练日** —— 用户看到空白会以为 App 坏了。
   *    明确标成休息日并说明原因，比塞一个伤的动作进去安全。
   */
  restReason: string | null;
}

/** 被跳过的动作 */
export interface SkippedExercise {
  name: string;
  /** 命中的约束标签（如"膝关节"） */
  reason: string;
  /** 该动作原本的角色 */
  role: SlotRole;
}

export interface TrainingPlan {
  splitType: string;
  freqPerWeek: number;
  days: PlannedDay[];
  /**
   * 针对用户损伤的训练提示（每个损伤一条）
   *
   * ⚠️ 本地生成，**绝不进 LLM**（健康信息不出本机）。
   */
  safetyNotes: SafetyNote[];
  /** 全局免责声明 */
  disclaimer: string;
}

/** 针对某条损伤的训练提示 */
export interface SafetyNote {
  /** 约束 key */
  key: string;
  /** 部位名 */
  label: string;
  /** 训练建议 */
  guidance: string;
  /** 替代方向 */
  alternatives: string[];
  /** 一共跳过了几个动作 */
  skippedCount: number;
}

// ===== 常量表 =====

/** 各器械条件下允许使用的器械类型 */
export const EQUIPMENT_ALLOWED: Readonly<Record<'home' | 'gym', readonly EquipmentType[]>> = {
  home: ['bodyweight', 'dumbbell', 'band', 'kettlebell', 'cardio'],
  gym: ['bodyweight', 'dumbbell', 'barbell', 'machine', 'band', 'kettlebell', 'cardio'],
};

/** 同一部位每天最多几个动作 */
export const PART_QUOTA: Readonly<Record<Part, number>> = {
  chest: 2,
  back: 2,
  legs: 2,
  shoulders: 2,
  biceps: 2,
  triceps: 2,
  core: 2,
  full_body: 2,
  cardio: 2,
  glutes: 2,
};

/** 难度排序（用于比较） */
export const DIFFICULTY_RANK: Readonly<Record<Difficulty, number>> = {
  beginner: 0,
  intermediate: 1,
  advanced: 2,
};

/** 净额外 MET（相对静息 1.0），用于算训练消耗 */
export const NET_EXTRA_MET: Readonly<Record<Pattern, number>> = {
  squat: 5.0,
  hinge: 5.0,
  horizontal_push: 5.0,
  horizontal_pull: 5.0,
  vertical_push: 3.5,
  vertical_pull: 3.5,
  isolation: 3.5,
  rotation: 3.0,
  carry: 4.0,
};

/** 有氧动作的净额外 MET（覆盖 pattern） */
export const CARDIO_NET_EXTRA_MET = 5.0;

/** 单组动作时长（秒） */
export const SEC_PER_SET = 45;
/** 强度系数（模板默认保守，实际时长常被高估） */
export const INTENSITY_FACTOR = 0.8;
/** 热身时长（分钟） */
export const WARMUP_MIN = 6;

/** sets × reps × rest 规则表（§6.4） */
export const SETS_REPS_REST: Readonly<
  Record<Focus, { role: SlotRole; sets: number; reps: string; restSec: number }[]>
> = {
  general: [
    { role: 'main', sets: 3, reps: '8-12', restSec: 90 },
    { role: 'secondary', sets: 3, reps: '10-12', restSec: 90 },
    { role: 'isolation', sets: 2, reps: '12-15', restSec: 60 },
  ],
  strength: [
    { role: 'main', sets: 5, reps: '4-6', restSec: 180 },
    { role: 'secondary', sets: 4, reps: '6-8', restSec: 120 },
    { role: 'isolation', sets: 3, reps: '8-10', restSec: 90 },
  ],
  hypertrophy: [
    { role: 'main', sets: 4, reps: '8-12', restSec: 90 },
    { role: 'secondary', sets: 3, reps: '10-15', restSec: 90 },
    { role: 'isolation', sets: 3, reps: '12-20', restSec: 60 },
  ],
  fatloss: [
    { role: 'main', sets: 3, reps: '12-15', restSec: 60 },
    { role: 'secondary', sets: 3, reps: '12-15', restSec: 60 },
    { role: 'isolation', sets: 2, reps: '15-20', restSec: 45 },
  ],
};

// ===== 分化模板 =====

/** 推日 */
const PUSH_DAY: DayTemplate = {
  name: '推',
  focusParts: ['chest', 'shoulders', 'triceps'],
  slots: [
    { role: 'main', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'secondary', pattern: 'vertical_push', part: 'shoulders', count: 1 },
    { role: 'secondary', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'triceps', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'shoulders', count: 1 },
  ],
};

/** 拉日 */
const PULL_DAY: DayTemplate = {
  name: '拉',
  focusParts: ['back', 'biceps'],
  slots: [
    { role: 'main', pattern: 'vertical_pull', part: 'back', count: 1 },
    { role: 'secondary', pattern: 'horizontal_pull', part: 'back', count: 1 },
    { role: 'secondary', pattern: 'horizontal_pull', part: 'back', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'biceps', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'back', count: 1 },
  ],
};

/** 腿日 */
const LEG_DAY: DayTemplate = {
  name: '腿',
  focusParts: ['legs', 'glutes'],
  slots: [
    { role: 'main', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'secondary', pattern: 'hinge', part: 'glutes', count: 1 },
    { role: 'secondary', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'legs', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'calves' as Part, count: 1 },
  ],
};

/** 全身日 A */
const FULL_BODY_A: DayTemplate = {
  name: '全身 A',
  focusParts: ['full_body', 'core'],
  slots: [
    { role: 'main', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'secondary', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'secondary', pattern: 'horizontal_pull', part: 'back', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'core', count: 1 },
  ],
};

/** 全身日 B */
const FULL_BODY_B: DayTemplate = {
  name: '全身 B',
  focusParts: ['full_body', 'core'],
  slots: [
    { role: 'main', pattern: 'hinge', part: 'glutes', count: 1 },
    { role: 'secondary', pattern: 'vertical_push', part: 'shoulders', count: 1 },
    { role: 'secondary', pattern: 'vertical_pull', part: 'back', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'core', count: 1 },
  ],
};

/** 上肢日（力量） */
const UPPER_STRENGTH: DayTemplate = {
  name: '上肢 · 力量',
  focusParts: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  slots: [
    { role: 'main', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'secondary', pattern: 'horizontal_pull', part: 'back', count: 1 },
    { role: 'secondary', pattern: 'vertical_push', part: 'shoulders', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'biceps', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'triceps', count: 1 },
  ],
};

/** 上肢日（增肌） */
const UPPER_HYPERTROPHY: DayTemplate = {
  name: '上肢 · 增肌',
  focusParts: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  slots: [
    { role: 'main', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'secondary', pattern: 'horizontal_push', part: 'chest', count: 1 },
    { role: 'secondary', pattern: 'horizontal_pull', part: 'back', count: 1 },
    { role: 'secondary', pattern: 'vertical_push', part: 'shoulders', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'triceps', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'biceps', count: 1 },
  ],
};

/** 下肢日（力量） */
const LOWER_STRENGTH: DayTemplate = {
  name: '下肢 · 力量',
  focusParts: ['legs', 'glutes'],
  slots: [
    { role: 'main', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'secondary', pattern: 'hinge', part: 'glutes', count: 1 },
    { role: 'secondary', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'legs', count: 1 },
  ],
};

/** 下肢日（增肌） */
const LOWER_HYPERTROPHY: DayTemplate = {
  name: '下肢 · 增肌',
  focusParts: ['legs', 'glutes'],
  slots: [
    { role: 'main', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'secondary', pattern: 'squat', part: 'legs', count: 1 },
    { role: 'secondary', pattern: 'hinge', part: 'glutes', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'legs', count: 1 },
    { role: 'isolation', pattern: 'isolation', part: 'glutes', count: 1 },
  ],
};

/** 6 套分化模板（按每周训练次数） */
export const SPLIT_TEMPLATES: Readonly<Record<number, SplitTemplate>> = {
  2: { key: 'full_body_ab', freqPerWeek: 2, days: [FULL_BODY_A, FULL_BODY_B] },
  3: { key: 'push_pull_leg', freqPerWeek: 3, days: [PUSH_DAY, PULL_DAY, LEG_DAY] },
  4: {
    key: 'upper_lower',
    freqPerWeek: 4,
    days: [UPPER_STRENGTH, LOWER_STRENGTH, UPPER_HYPERTROPHY, LOWER_HYPERTROPHY],
  },
  5: {
    key: 'ppl_full',
    freqPerWeek: 5,
    days: [PUSH_DAY, PULL_DAY, LEG_DAY, FULL_BODY_A, UPPER_HYPERTROPHY],
  },
  6: {
    key: 'bro_split',
    freqPerWeek: 6,
    days: [
      { ...PUSH_DAY, name: '胸', focusParts: ['chest'] },
      { ...PULL_DAY, name: '背', focusParts: ['back'] },
      { ...LEG_DAY, name: '腿', focusParts: ['legs'] },
      { ...PUSH_DAY, name: '肩', focusParts: ['shoulders'] },
      { ...PULL_DAY, name: '臂', focusParts: ['biceps', 'triceps'] },
      { ...LEG_DAY, name: '腿', focusParts: ['legs'] },
    ],
  },
};

// ===== 上下文 =====

export interface PlanContext {
  /** 每周训练次数 */
  trainingFreq: number;
  /** 器械条件 */
  equipment: 'home' | 'gym';
  /** 训练重点 */
  focus: Focus;
  /** 允许的最高难度 */
  maxDifficulty: Difficulty;
  /**
   * 运动损伤避让约束（可选）
   *
   * ⚠️ 带约束时，编排器会：
   *   ① 排除命中约束的动作
   *   ② 记录被排除的动作与原因（给用户看"为你的膝伤跳过了什么"）
   *   ③ 把难度上限压到约束要求的水平
   */
  constraints?: readonly AvoidConstraint[];

  /**
   * 用户的锻炼偏好（可选）
   *
   * ⚠️ 之前这些偏好只是"存下来"，计划生成完全不看它们 ——
   *    用户选了"轻松"，计划里照样出现 advanced 动作。
   *    现在偏好会真正影响：
   *   ① 难度上限（强度偏好 + 时段，与损伤约束取最严）
   *   ② 组数上限（单次训练时长偏好）
   *   ③ 部位配额（喜欢的类型多给、不想练的类型少给）
   *   ④ 热身时长（早上多 3 分钟）
   */
  preference?: PlanPreference;
}

/** 编排时用到的偏好子集（由 preferences.ts 的 ExercisePreference 转换而来） */
export interface PlanPreference {
  /** 训练经验（用户自填）→ 难度上限的基础档 */
  experience: ExperienceLevel;
  /** 强度偏好 → 难度上限 */
  intensity: IntensityPref;
  /** 训练时段 → 强度调整 + 热身时长 */
  preferredTime: TimePref;
  /** 单次训练时长（分钟）→ 组数上限 */
  sessionMinutes: number;
  /** 偏好的部位（多给配额） */
  favoredParts: readonly Part[];
  /** 要减少的部位（少给配额） */
  reducedParts: readonly Part[];
}

/**
 * 根据训练频率与训练时长推导允许的最高难度（§6.3 规则 4）
 *
 * ⚠️ 不引入"训练年限"字段（user_profile 里没有）。用 weight_log 最早一条
 *    距今天数推导 —— 零 DDL 变更，且真实反映"练了多久"。
 */
export function deriveMaxDifficulty(trainingFreq: number, trainingDays: number | null): Difficulty {
  const isNewcomer = trainingDays === null || trainingDays < 180 || trainingFreq <= 2;
  if (isNewcomer) return 'beginner';
  if (trainingFreq <= 4) return 'intermediate';
  return 'advanced';
}

// ===== 器械过滤与降级 =====

/**
 * 沿 alternatives 链找可用动作。
 *
 * ⚠️ 降级只接受【同 pattern + 同 part】的候选 —— 否则主项的 pattern 会被换掉
 *    （如"杠铃卧推"降级成"器械划船"，pattern 变成 pull，训练日就串了）。
 */
export function resolveAlternatives(
  ex: ExerciseSeed,
  pool: readonly ExerciseSeed[],
  allowed: readonly EquipmentType[],
  requiredPattern: Pattern,
  requiredPart: Part,
): ExerciseSeed | null {
  if (
    allowed.includes(ex.equipment) &&
    ex.pattern === requiredPattern &&
    ex.part === requiredPart
  ) {
    return ex;
  }
  for (const altName of ex.alternatives) {
    const cand = pool.find((n) => n.name === altName);
    if (
      cand &&
      allowed.includes(cand.equipment) &&
      cand.pattern === requiredPattern &&
      cand.part === requiredPart
    ) {
      return cand;
    }
  }
  return null;
}

/** 过滤出当前器械条件下可用的动作（不改变 pattern/part） */
export function filterByEquipment(
  pool: readonly ExerciseSeed[],
  equipment: 'home' | 'gym',
): ExerciseSeed[] {
  const allowed = EQUIPMENT_ALLOWED[equipment];
  return pool.filter((ex) => allowed.includes(ex.equipment));
}

// ===== 选动作 =====

interface PickContext {
  pool: readonly ExerciseSeed[];
  allowed: readonly EquipmentType[];
  maxDifficulty: Difficulty;
  /** 运动损伤避让约束 */
  constraints: readonly AvoidConstraint[];
  /** 同一部位每天的动作数上限（可被锻炼偏好调整） */
  quotaFor?: (part: Part) => number;
  /** 本天已选动作 */
  used: PlannedExercise[];
  /** 本天已用次数：part → 次数，subPart → 次数 */
  partCount: Map<string, number>;
  subPartCount: Map<string, number>;
}

/** 同一天不允许出现【同 pattern + 同 part + 同 sub_part】的两个动作 */
function isDuplicate(ex: ExerciseSeed, ctx: PickContext): boolean {
  const subKey = `${ex.part}|${ex.subPart ?? ''}`;
  return (ctx.subPartCount.get(subKey) ?? 0) > 0;
}

/** 同一部位是否已达配额 */
function partQuotaReached(ex: ExerciseSeed, ctx: PickContext): boolean {
  const quota = ctx.quotaFor ? ctx.quotaFor(ex.part) : PART_QUOTA[ex.part];
  return (ctx.partCount.get(ex.part) ?? 0) >= quota;
}

/**
 * 按优先级挑一个动作
 *
 * 优先级：pattern 匹配 → part 匹配 → 器械可用 → 难度不超上限 → 未被占用
 * 同分时按 difficulty 升序（先给简单的）、再按 name 字典序（**保证可复现**）
 */
export function pickExercise(pattern: Pattern, part: Part, ctx: PickContext): ExerciseSeed | null {
  const candidates = ctx.pool
    .filter((ex) => ex.pattern === pattern && ex.part === part)
    // ⚠️ 器械过滤：home 用户不能出现 barbell / machine
    .filter((ex) => ctx.allowed.includes(ex.equipment))
    .filter((ex) => DIFFICULTY_RANK[ex.difficulty] <= DIFFICULTY_RANK[ctx.maxDifficulty])
    // ⚠️ 运动损伤避让：命中约束的动作直接排除
    .filter((ex) => !isExcluded(ex, ctx.constraints))
    .filter((ex) => !partQuotaReached(ex, ctx))
    .filter((ex) => !isDuplicate(ex, ctx))
    .sort((a, b) => {
      // ⚠️ 优先选【难度接近上限】的动作，而不是永远挑最简单的那一个。
      //    旧实现按难度升序 → 永远选最简单的 → 难度上限只用来"排除"，
      //    而算法本来就偏好简单 → 上限形同虚设 →
      //    「轻松」和「有挑战」生成的计划完全一样（用户会以为功能坏了）。
      const d = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
      if (d !== 0) return d;
      return a.name.localeCompare(b.name);
    });

  return candidates[0] ?? null;
}

// ===== 编排一天 =====

/**
 * 编排一个训练日。
 *
 * 每个槽位依次尝试：
 *   ① 精确匹配（pattern + part + 难度 + 器械 + 配额 + 去重）
 *   ② 沿 alternatives 降级（同 pattern + 同 part）
 *   ③ 回填（放宽 pattern → 放宽难度 → 该 part 的 beginner 动作池）
 *
 * ⚠️ **绝不允许空槽位** —— 用户看到残缺计划会直接流失。
 */
export function buildDay(
  pool: readonly ExerciseSeed[],
  template: DayTemplate,
  ctx: PlanContext,
): PlannedDay {
  const allowed = EQUIPMENT_ALLOWED[ctx.equipment];
  const constraints = ctx.constraints ?? [];

  // ⚠️ 难度上限有四个来源，取【最严】的：
  //   ① 用户自填的训练经验（最优先 —— 比"体重记录最早哪天"准得多）
  //   ② 体验推断的（ctx.maxDifficulty，体重记录推断，作为兜底）
  //   ③ 运动损伤约束（difficultyLimit）
  //   ④ 锻炼偏好的强度 + 时段
  //   之前只算了 ②③，①④ 完全没用 → 用户选"轻松"但计划里照样是 advanced 动作。
  const limit = difficultyLimit(constraints);
  let maxDifficulty: Difficulty =
    limit !== null && DIFFICULTY_RANK[limit] < DIFFICULTY_RANK[ctx.maxDifficulty]
      ? limit
      : ctx.maxDifficulty;
  if (ctx.preference) {
    const fromExperience = difficultyFromExperience(ctx.preference.experience, ctx.trainingFreq);
    // ⚠️ 用户【自填】的经验要【取代】"体重记录推断"的那个，不能与之取更严 ——
    //    否则一个练了三年、今天才开始记体重的用户会被锁死在 beginner，
    //    「有挑战」这个选项永远没效果（用户会以为功能坏了）。
    //    'auto'（用户没表态）→ 沿用体重记录的推断。
    if (fromExperience !== null) {
      maxDifficulty = fromExperience;
    }
  }
  if (ctx.preference) {
    maxDifficulty = resolveDifficultyLimit(
      ctx.preference.intensity,
      ctx.preference.preferredTime,
      maxDifficulty,
    );
  }

  // ⚠️ 组数上限：按单次训练时长偏好（避免"每次练 90 分钟"却排了 5 组大重量）
  const maxSets = ctx.preference
    ? setsFromSessionMinutes(ctx.preference.sessionMinutes)
    : Number.POSITIVE_INFINITY;

  // ⚠️ 部位配额调整：喜欢的部位多给一个，不想练的少给一个
  const partQuotaFor = (part: Part): number => {
    const base = PART_QUOTA[part];
    let q = base;
    if (ctx.preference?.favoredParts.includes(part)) q += 1;
    if (ctx.preference?.reducedParts.includes(part)) q = Math.max(0, q - 1);
    return q;
  };

  const pickCtx: PickContext = {
    pool,
    allowed,
    maxDifficulty,
    constraints,
    quotaFor: partQuotaFor,
    used: [],
    partCount: new Map(),
    subPartCount: new Map(),
  };

  const presets = SETS_REPS_REST[ctx.focus];
  const exercises: PlannedExercise[] = [];
  const skipped: SkippedExercise[] = [];
  const skippedSeen = new Set<string>();
  let position = 0;

  for (const slot of template.slots) {
    for (let i = 0; i < slot.count; i++) {
      // ⚠️ 先记下"本该用但被避让的动作" —— 用户要看到"为什么少了深蹲"
      if (constraints.length > 0) {
        for (const cand of pool) {
          if (cand.pattern !== slot.pattern || cand.part !== slot.part) continue;
          const violated = findViolatingConstraint(cand, constraints);
          if (violated && !skippedSeen.has(cand.name)) {
            skippedSeen.add(cand.name);
            skipped.push({ name: cand.name, reason: violated.label, role: slot.role });
          }
        }
      }

      const found = resolveSlot(slot, pickCtx);
      if (!found) continue;

      const { ex, note } = found;
      const preset = presets.find((p) => p.role === slot.role) ?? presets[presets.length - 1];

      // ⚠️ 组数受【单次训练时长偏好】封顶 —— 练 30 分钟却排 5 组大重量不合理
      const wantSets = preset?.sets ?? ex.sets;
      const sets = Number.isFinite(maxSets) ? Math.min(wantSets, maxSets) : wantSets;

      exercises.push({
        name: ex.name,
        part: ex.part,
        pattern: ex.pattern,
        equipment: ex.equipment,
        role: slot.role,
        sets,
        reps: preset?.reps ?? ex.reps,
        restSec: preset?.restSec ?? ex.restSec,
        position: position++,
        note,
      });

      pickCtx.used.push(exercises[exercises.length - 1] as PlannedExercise);
      pickCtx.partCount.set(ex.part, (pickCtx.partCount.get(ex.part) ?? 0) + 1);
      const subKey = `${ex.part}|${ex.subPart ?? ''}`;
      pickCtx.subPartCount.set(subKey, (pickCtx.subPartCount.get(subKey) ?? 0) + 1);
    }
  }

  // ⚠️ 一个动作都没排出来（该部位的所有动作都被避让了）——
  //    绝不能返回一个空训练日。先试通用替代日，再退到休息日。
  let dayNote: string | null = null;
  if (exercises.length === 0 && constraints.length > 0) {
    const generic = buildGenericDay(pool, ctx, pickCtx);
    if (generic.length > 0) {
      exercises.push(...generic);
      dayNote = '因运动损伤调整为通用训练（已避开不适动作）';
    }
  }

  const restReason =
    exercises.length === 0
      ? constraints.length > 0
        ? '可用动作都被当前的运动损伤避让了，今天休息'
        : '动作库里没有匹配的动作'
      : null;

  return {
    dayIndex: 0,
    name: template.name,
    focusParts: template.focusParts,
    exercises,
    // ⚠️ 热身时长：早上身体没热开 → 多 3 分钟
    durationMin:
      estimateDurationMin({ exercises }) +
      (ctx.preference ? warmupAdjustByTime(ctx.preference.preferredTime) : 0),
    skipped,
    note: dayNote,
    restReason,
  };
}

/**
 * 通用替代日：当原定训练日的所有动作都被避让时，用【其他部位】的动作凑一天
 *
 * ⚠️ 目标：既不空、也不塞伤的动作 —— 换一个不冲突的部位练。
 */
function buildGenericDay(
  pool: readonly ExerciseSeed[],
  ctx: PlanContext,
  pickCtx: PickContext,
): PlannedExercise[] {
  const presets = SETS_REPS_REST[ctx.focus];
  const out: PlannedExercise[] = [];

  // 取没被避让、还没用过的动作，按"同 pattern 不同 part"优先
  const candidates = pool
    .filter((ex) => !isExcluded(ex, pickCtx.constraints))
    .filter((ex) => pickCtx.allowed.includes(ex.equipment))
    .filter((ex) => DIFFICULTY_RANK[ex.difficulty] <= DIFFICULTY_RANK[pickCtx.maxDifficulty])
    .filter((ex) => !isDuplicate(ex, pickCtx))
    .sort((a, b) => {
      // ⚠️ 与 pickExercise 一致：优先接近上限的难度（升序会永远选最简单的）
      const d = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
      if (d !== 0) return d;
      return a.name.localeCompare(b.name);
    });

  let position = 0;
  for (const ex of candidates) {
    if (out.length >= 4) break;
    const preset = presets.find((p) => p.role === 'main') ?? presets[0];
    out.push({
      name: ex.name,
      part: ex.part,
      pattern: ex.pattern,
      equipment: ex.equipment,
      role: 'main',
      sets: preset?.sets ?? ex.sets,
      reps: preset?.reps ?? ex.reps,
      restSec: preset?.restSec ?? ex.restSec,
      position: position++,
      note: '通用替代动作',
    });
  }
  return out;
}

interface ResolvedSlot {
  ex: ExerciseSeed;
  note: string | null;
}

/** 解析一个槽位（含降级与回填） */
function resolveSlot(slot: TrainingSlot, ctx: PickContext): ResolvedSlot | null {
  // ① 精确匹配
  const direct = pickExercise(slot.pattern, slot.part, ctx);
  if (direct) return { ex: direct, note: null };

  // ② 沿 alternatives 降级：找一个同 pattern+part 但器械不可用的动作
  const downgradeCandidates = ctx.pool
    .filter((ex) => ex.pattern === slot.pattern && ex.part === slot.part)
    .filter((ex) => DIFFICULTY_RANK[ex.difficulty] <= DIFFICULTY_RANK[ctx.maxDifficulty])
    // ⚠️ 避让约束在【每一条】候选路径上都要生效 ——
    //    只在 pickExercise 里过滤的话，回退路径会把被避开的动作又捞回来
    .filter((ex) => !isExcluded(ex, ctx.constraints))
    .filter((ex) => !partQuotaReached(ex, ctx))
    .filter((ex) => !isDuplicate(ex, ctx))
    .sort((a, b) => {
      // ⚠️ 与 pickExercise 一致：优先接近上限的难度（升序会永远选最简单的）
      const d = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
      if (d !== 0) return d;
      return a.name.localeCompare(b.name);
    });

  for (const cand of downgradeCandidates) {
    const resolved = resolveAlternatives(cand, ctx.pool, ctx.allowed, slot.pattern, slot.part);
    if (resolved) {
      const note = resolved.name === cand.name ? null : `替代：${cand.name}`;
      return { ex: resolved, note };
    }
  }

  // ③ 回填：放宽 pattern（同 part 的其他 pattern）
  const samePart = ctx.pool
    .filter((ex) => ex.part === slot.part)
    .filter((ex) => ctx.allowed.includes(ex.equipment))
    .filter((ex) => DIFFICULTY_RANK[ex.difficulty] <= DIFFICULTY_RANK[ctx.maxDifficulty])
    .filter((ex) => !isExcluded(ex, ctx.constraints))
    .filter((ex) => !partQuotaReached(ex, ctx))
    .filter((ex) => !isDuplicate(ex, ctx))
    .sort((a, b) => {
      // ⚠️ 与 pickExercise 一致：优先接近上限的难度（升序会永远选最简单的）
      const d = DIFFICULTY_RANK[b.difficulty] - DIFFICULTY_RANK[a.difficulty];
      if (d !== 0) return d;
      return a.name.localeCompare(b.name);
    });
  const fallback = samePart[0];
  if (fallback) return { ex: fallback, note: `替代：${slot.pattern}` };

  // ④ 放宽难度：从该 part 的 beginner 动作池取
  const beginner = ctx.pool
    .filter((ex) => ex.part === slot.part && ex.difficulty === 'beginner')
    .filter((ex) => ctx.allowed.includes(ex.equipment))
    .filter((ex) => !isExcluded(ex, ctx.constraints))
    .filter((ex) => !partQuotaReached(ex, ctx))
    .filter((ex) => !isDuplicate(ex, ctx))
    .sort((a, b) => a.name.localeCompare(b.name));
  const novice = beginner[0];
  if (novice) return { ex: novice, note: `替代：${slot.pattern}` };

  return null;
}

// ===== 编排整套 =====

export function buildPlan(pool: readonly ExerciseSeed[], ctx: PlanContext): TrainingPlan {
  const freq = Math.max(2, Math.min(6, ctx.trainingFreq));
  const template = SPLIT_TEMPLATES[freq];
  if (!template) throw new RangeError(`不支持的训练频次：${ctx.trainingFreq}`);

  const days = template.days.map((dayTpl, index) => {
    const day = buildDay(pool, dayTpl, ctx);
    return { ...day, dayIndex: index };
  });

  // ⚠️ 每个约束一条提示，附上"一共跳过了几个动作"
  const constraints = ctx.constraints ?? [];
  const safetyNotes: SafetyNote[] = constraints.map((c) => {
    // ⚠️ 跨天去重 —— 同一个动作可能在多个训练日被跳过
    //    （例：full_body 的两天都有腿日），直接累加会把"避开 1 个动作"报成 2 个
    const names = new Set<string>();
    for (const d of days) {
      for (const sk of d.skipped) {
        if (sk.reason === c.label) names.add(sk.name);
      }
    }
    const skippedCount = names.size;
    return {
      key: c.key,
      label: c.label,
      guidance: c.guidance,
      alternatives: c.alternatives,
      skippedCount,
    };
  });

  return {
    splitType: template.key,
    freqPerWeek: template.freqPerWeek,
    days,
    safetyNotes,
    // ⚠️ 没有约束时也要给免责声明 —— 任何训练计划都不是医疗建议
    disclaimer: INJURY_DISCLAIMER,
  };
}

// ===== 时长与能耗（§6.7）=====

/** 训练时长估算（分钟） */
export function estimateDurationMin(day: {
  exercises: Array<{ sets: number; restSec: number }>;
}): number {
  let seconds = 0;
  for (const ex of day.exercises) {
    seconds += ex.sets * (SEC_PER_SET + ex.restSec);
  }
  return Math.round((seconds / 60) * INTENSITY_FACTOR + WARMUP_MIN);
}

/** 单次训练额外消耗（kcal） */
export function estimateTrainingKcal(
  day: { exercises: Array<{ pattern: string; sets: number; restSec: number }> },
  weightKg: number,
): number {
  // 没有动作 → 不算训练消耗（纯热身的能量归入日常活动）
  if (day.exercises.length === 0) return 0;
  const minutes = estimateDurationMin(day);
  const hours = minutes / 60;

  // 取该天最重的 pattern 的净额外 MET 作为整天的近似值
  let met = 3.5;
  for (const ex of day.exercises) {
    const m = NET_EXTRA_MET[ex.pattern as Pattern] ?? 3.5;
    if (m > met) met = m;
  }
  return Math.round(met * weightKg * hours);
}

// ===== 渐进超负荷（§6.5）=====

/** 一次训练中某个动作的实际完成记录 */
export interface SetHistory {
  exerciseId: number;
  logDate: string;
  repsDone: number;
  weightKg: number;
  isCompleted: boolean;
}

/** 进阶建议 */
export interface ProgressionAdvice {
  action: 'increase' | 'reduce' | 'deload' | 'hold';
  /** 建议的新重量（increase/reduce 时有效） */
  suggestedWeightKg: number | null;
  /** 建议的组数增量 */
  suggestedExtraSets: number;
  reason: string;
}

/** 上肢/下肢的加重量幅度 */
const INCREASE_KG_UPPER = 2.5;
const INCREASE_KG_LOWER = 5;
/** 连续达标次数 → 加重量 */
const INCREASE_STREAK = 2;
/** 连续不达标次数 → 减重量 */
const REDUCE_STREAK = 2;
/** 停滞周数 → deload */
const STALL_WEEKS = 3;

/** 判断某动作属于上肢还是下肢（决定加重量幅度） */
function isUpperBody(part: Part): boolean {
  return (
    part === 'chest' ||
    part === 'back' ||
    part === 'shoulders' ||
    part === 'biceps' ||
    part === 'triceps'
  );
}

/**
 * 根据历史记录给出进阶建议
 *
 * 读的是 workout_set 表的逐组数据（§6.5 的 SQL）。
 */
export function applyProgression(
  history: readonly SetHistory[],
  target: { part: Part; targetRepsMax: number; targetRepsMin: number; currentSets: number },
): ProgressionAdvice {
  const done = history.filter((h) => h.isCompleted);
  if (done.length === 0) {
    return {
      action: 'hold',
      suggestedWeightKg: null,
      suggestedExtraSets: 0,
      reason: '暂无历史记录',
    };
  }

  // 按日期倒序取最近 3 条
  const recent = [...done].sort((a, b) => b.logDate.localeCompare(a.logDate)).slice(0, 3);
  const latest = recent[0];
  if (!latest) {
    return {
      action: 'hold',
      suggestedWeightKg: null,
      suggestedExtraSets: 0,
      reason: '暂无历史记录',
    };
  }

  const hitMax = recent.filter((h) => h.repsDone >= target.targetRepsMax).length;
  const missMin = recent.filter((h) => h.repsDone < target.targetRepsMin).length;

  if (hitMax >= INCREASE_STREAK) {
    const step = isUpperBody(target.part) ? INCREASE_KG_UPPER : INCREASE_KG_LOWER;
    return {
      action: 'increase',
      suggestedWeightKg: Math.round((latest.weightKg + step) * 2) / 2,
      suggestedExtraSets: 0,
      reason: `连续 ${hitMax} 次达到目标次数上限（${target.targetRepsMax}），可以加重量`,
    };
  }

  if (missMin >= REDUCE_STREAK) {
    const reduced = Math.round(latest.weightKg * 0.9 * 2) / 2;
    return {
      action: 'reduce',
      suggestedWeightKg: reduced,
      suggestedExtraSets: 0,
      reason: `连续 ${missMin} 次低于目标次数下限（${target.targetRepsMin}），减重 10% 回到能完成上限的重量`,
    };
  }

  // 停滞检测：最近 3 条的重量和次数都没进步
  if (recent.length >= 3) {
    const [a, b, c] = recent;
    if (
      a &&
      b &&
      c &&
      a.weightKg === b.weightKg &&
      b.weightKg === c.weightKg &&
      a.repsDone <= b.repsDone &&
      b.repsDone <= c.repsDone
    ) {
      return {
        action: 'deload',
        suggestedWeightKg: Math.round(c.weightKg * 0.8 * 2) / 2,
        suggestedExtraSets: 0,
        reason: `重量与次数连续 ${STALL_WEEKS} 周无进步，建议 deload（重量 ×0.8，组数不变）`,
      };
    }
  }

  return { action: 'hold', suggestedWeightKg: null, suggestedExtraSets: 0, reason: '保持当前重量' };
}

/** 是否建议 deload（供 UI 提示） */
export function suggestDeload(history: readonly SetHistory[]): boolean {
  const done = history.filter((h) => h.isCompleted);
  if (done.length < 3) return false;
  const recent = [...done].sort((a, b) => b.logDate.localeCompare(a.logDate)).slice(0, 3);
  const [a, b, c] = recent;
  if (!a || !b || !c) return false;
  return (
    a.weightKg === b.weightKg &&
    b.weightKg === c.weightKg &&
    a.repsDone <= b.repsDone &&
    b.repsDone <= c.repsDone
  );
}
