import type { Difficulty, Part } from './training.js';

/**
 * 锻炼偏好（§新增）
 *
 * ⚠️ 偏好 ≠ 损伤：
 *   - 偏好是"我想怎么练"（喜欢什么、每次多久、什么强度）
 *   - 损伤是"我不能怎么练"（见 conditions.ts）
 *   两者独立，偏好**永远不会**放宽损伤的避让约束 —— 安全约束优先。
 *
 * ⚠️ 偏好**可以**进 LLM 的 facts（"喜欢力量训练、每次 45 分钟"不是敏感信息），
 *    但损伤信息不行。
 */

/** 偏好的训练类型 */
export type PrefType =
  | 'strength' // 力量
  | 'cardio' // 有氧
  | 'mobility' // 活动度/灵活性
  | 'core' // 核心
  | 'hiit' // 高强度间歇
  | 'stretching'; // 拉伸放松

/** 强度偏好 */
export type IntensityPref = 'light' | 'moderate' | 'challenging';

/** 时间偏好 */
export type TimePref = 'any' | 'morning' | 'evening';

/** 用户的锻炼偏好 */
export interface ExercisePreference {
  /** 偏好的训练类型（多选，空数组表示不偏好） */
  preferredTypes: PrefType[];
  /** 不喜欢的训练类型（多选） */
  avoidTypes: PrefType[];
  /** 单次训练时长偏好（分钟） */
  sessionMinutes: number;
  /** 强度偏好 */
  intensity: IntensityPref;
  /** 时间偏好 */
  preferredTime: TimePref;
  /** 额外有氧时间（分钟/次） */
  cardioMinutes: number;
  /** 备注 */
  notes?: string | null | undefined;
}

/** 默认偏好 */
export const DEFAULT_PREFERENCE: ExercisePreference = {
  preferredTypes: [],
  avoidTypes: [],
  sessionMinutes: 45,
  intensity: 'moderate',
  preferredTime: 'any',
  cardioMinutes: 0,
};

/** 强度偏好 → 允许的最高难度 */
export const INTENSITY_TO_DIFFICULTY: Readonly<Record<IntensityPref, Difficulty>> = {
  light: 'beginner',
  moderate: 'intermediate',
  challenging: 'advanced',
};

/** 训练类型 → 对应的部位（用于"我只想练背"这类定向偏好） */
export const PREF_TYPE_PARTS: Readonly<Record<PrefType, readonly Part[]>> = {
  strength: ['chest', 'back', 'legs', 'shoulders', 'biceps', 'triceps', 'glutes'],
  cardio: ['cardio'],
  mobility: ['core'],
  core: ['core'],
  hiit: ['full_body', 'cardio'],
  stretching: ['core'],
};

/** 训练类型 → 训练目的（用于选 sets/reps/rest） */
export const PREF_TYPE_FOCUS: Readonly<
  Record<PrefType, 'general' | 'strength' | 'hypertrophy' | 'fatloss'>
> = {
  strength: 'strength',
  cardio: 'fatloss',
  mobility: 'general',
  core: 'general',
  hiit: 'fatloss',
  stretching: 'general',
};

/**
 * 由偏好推导难度上限
 *
 * ⚠️ 这是【用户意愿】推出的上限，与损伤约束取更严的那个。
 */
export function difficultyFromPreference(pref: ExercisePreference): Difficulty {
  return INTENSITY_TO_DIFFICULTY[pref.intensity];
}

/**
 * 由偏好推导每次训练的时长目标（分钟）
 *
 * ⚠️ 目标时长影响组数与休息：
 *   组数 ≈ 目标时长 / (每组含休息的估算分钟数)
 */
export function setsFromSessionMinutes(pref: ExercisePreference): number {
  // 一个动作：3 组 × (45s + 90s) = 6.75 分钟，再加热身 6 分钟
  const perExerciseMin = 7;
  const usable = Math.max(12, pref.sessionMinutes - 6);
  return Math.max(2, Math.min(5, Math.round(usable / perExerciseMin)));
}

/**
 * 偏好里"不喜欢的训练类型"对应的部位（要减少的动作）
 *
 * ⚠️ 只用于【减少该部位的占比】，不用于排除 —— 排除会造成空槽位。
 */
export function partsToReduce(pref: ExercisePreference): Part[] {
  const out: Part[] = [];
  for (const t of pref.avoidTypes) {
    out.push(...PREF_TYPE_PARTS[t]);
  }
  return [...new Set(out)];
}

/**
 * 偏好里"喜欢的训练类型"对应的部位（可以多给）
 */
export function partsToFavor(pref: ExercisePreference): Part[] {
  const out: Part[] = [];
  for (const t of pref.preferredTypes) {
    out.push(...PREF_TYPE_PARTS[t]);
  }
  return [...new Set(out)];
}

/**
 * 偏好的展示文案（给前端表单用）
 */
export const PREF_TYPE_LABEL: Readonly<Record<PrefType, string>> = {
  strength: '力量训练',
  cardio: '有氧运动',
  mobility: '活动度/灵活性',
  core: '核心训练',
  hiit: '高强度间歇',
  stretching: '拉伸放松',
};

export const INTENSITY_LABEL: Readonly<Record<IntensityPref, string>> = {
  light: '轻松（能边练边聊天）',
  moderate: '中等（有点累但能坚持）',
  challenging: '有挑战（接近力竭）',
};

export const TIME_LABEL: Readonly<Record<TimePref, string>> = {
  any: '不挑时间',
  morning: '早上',
  evening: '晚上',
};

/**
 * 偏好的隐私说明
 *
 * ⚠️ 偏好不是敏感信息，可以进 LLM；但【伤害/病历】是 —— 那个永远不进。
 */
export const PREFERENCE_PRIVACY_NOTE =
  '锻炼偏好（喜欢的训练类型、每次时长、强度）属于一般个人信息，' +
  '只保存在你自己的设备上，用于调整计划编排。' +
  '而你在「运动损伤」里填写的内容属于健康信息，' +
  '不会上传到任何第三方服务，也不会写入 AI 模型的输入。';
