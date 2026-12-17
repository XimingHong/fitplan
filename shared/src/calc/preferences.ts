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
/**
 * 训练时段
 *
 * ⚠️ 5 档而不是 3 档 —— 实际训练的人里，中午（午休/饭前）和
 *    下午（下班到傍晚）非常常见，只有"早上/晚上"两个选项逼得用户乱选。
 */
export type TimePref = 'any' | 'morning' | 'noon' | 'afternoon' | 'evening';

/** 用户的锻炼偏好 */
/**
 * 训练经验
 *
 * ⚠️ 为什么要有这个字段（原来没有）：
 *    难度上限原本是从【最早一条体重记录距今天数】推断的 —— 那只能反映
 *    "什么时候开始用这个 App 记体重"，反映不了"练了多久"。
 *    一个练了三年、今天才开始记体重的用户会被当成新手，
 *    于是「有挑战」这个选项永远没效果 —— 用户会以为功能坏了。
 *    改成让用户自己声明经验年限（这是他自己的知识，App 猜不出来）。
 */
export type ExperienceLevel = 'auto' | 'newcomer' | 'few_months' | 'year_plus';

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
  /** 训练经验（用户自填）—— 决定难度上限的基础档 */
  experience: ExperienceLevel;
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
  experience: 'auto',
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
 * 训练经验 → 难度上限
 *
 * ⚠️ 频率也参与：每周 1 练的人即便"练了一年"，也不该被安排 advanced。
 */
export function difficultyFromExperience(
  experience: ExperienceLevel,
  trainingFreq: number,
): Difficulty | null {
  // ⚠️ 'auto' = 让 App 按体重记录推断（用户没表态时的默认）
  if (experience === 'auto') return null;
  const base: Difficulty =
    experience === 'newcomer'
      ? 'beginner'
      : experience === 'few_months'
        ? 'intermediate'
        : 'advanced';
  // 频率很低 → 降一档（练得少的人不适合大重量复合动作）
  if (trainingFreq <= 2 && base !== 'beginner') return 'intermediate';
  return base;
}

/** 经验档位的中文说明 */
export const EXPERIENCE_LABEL: Readonly<Record<ExperienceLevel, string>> = {
  auto: '不确定（按记录自动判断）',
  newcomer: '刚开始练（不到 3 个月）',
  few_months: '练了几个月（3 个月 ~ 1 年）',
  year_plus: '练了一年以上的',
};

/** 强度偏好 → 难度上限（只收需要的字段，便于单独测试） */
export function difficultyFromIntensity(intensity: IntensityPref): Difficulty {
  return INTENSITY_TO_DIFFICULTY[intensity];
}

/**
 * 时段 → 强度上限的调整
 *
 * ⚠️ 只有【晚上】会降档：临睡前的高强度训练会影响入睡和恢复。
 *    早上不做强度调整 —— 晨练的人一般就是有准备的，
 *    降档反而会让人觉得"练了个寂寞"；改为加长热身（见 warmupAdjustByTime）。
 */
export function difficultyAdjustByTime(preferredTime: TimePref): Difficulty | null {
  if (preferredTime === 'evening') return 'intermediate';
  return null;
}

/**
 * 时段 → 热身时长调整（分钟）
 *
 * ⚠️ 早上身体没热开，关节和肌肉更僵 → 多 3 分钟热身。
 */
export function warmupAdjustByTime(preferredTime: TimePref): number {
  return preferredTime === 'morning' ? 3 : 0;
}

/**
 * 偏好 + 时段 → 最终难度上限（取最严）
 *
 * ⚠️ 强度偏好和时段都可能压上限，必须和损伤约束取最严的那个，
 *    不能出现"用户选了轻松，但计划里还是有 advanced 动作"。
 */
export function resolveDifficultyLimit(
  intensity: IntensityPref,
  preferredTime: TimePref,
  base: Difficulty,
): Difficulty {
  const rank: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
  const limits: Difficulty[] = [base, difficultyFromIntensity(intensity)];
  const timeLimit = difficultyAdjustByTime(preferredTime);
  if (timeLimit) limits.push(timeLimit);
  return limits.reduce((acc, d) => (rank[d] < rank[acc] ? d : acc));
}

/**
 * 由偏好推导每次训练的时长目标（分钟）
 *
 * ⚠️ 目标时长影响组数与休息：
 *   组数 ≈ 目标时长 / (每组含休息的估算分钟数)
 */
export function setsFromSessionMinutes(sessionMinutes: number): number {
  // 一个动作：3 组 × (45s + 90s) = 6.75 分钟，再加热身 6 分钟
  const perExerciseMin = 7;
  const usable = Math.max(12, sessionMinutes - 6);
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
  light: '轻松（能边练边聊天，休息可以长一点）',
  moderate: '中等（有点累但能坚持，标准训练量）',
  challenging: '有挑战（接近力竭，会优先安排大重量复合动作）',
};

export const TIME_LABEL: Readonly<Record<TimePref, string>> = {
  any: '不挑时间（按你方便的来）',
  morning: '早上（身体没热开，热身会多花 3 分钟）',
  noon: '中午（午休或饭前，别练太饿）',
  afternoon: '下午（下班到傍晚，一天里状态最好）',
  evening: '晚上（会避开高强度，别影响睡眠）',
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
