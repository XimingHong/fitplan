import type { ActivityLevel, Sex } from '../types/profile.js';

/**
 * BMR 与 TDEE（§5.1）
 *
 * 关键设计：活动水平与训练消耗是两个**互不重叠**的口径。
 *   activity_level → 只表示日常活动（工作/通勤/家务/走动），用标准 PAL
 *   训练消耗      → 由 §6.7 的编排时长推出，单独叠加
 *
 * ⚠️ 不要用"上移版 PAL"（1.30/1.45/1.60/1.75/1.90）—— 那个 1.90 本身
 *    已经是"含训练"的 athlete 值，再叠加训练必然撞上限（实测会静默吞掉
 *    70kg 男 + 500kcal/周训练 的 71 kcal）。详见方案 §5.1。
 */

/** 标准 PAL 系数（只含日常活动） */
export const BASE_PAL: Readonly<Record<ActivityLevel, number>> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
  athlete: 1.9,
};

/** 等效活动系数的下限与上限 */
export const PAL_MIN = 1.15;
export const PAL_MAX = 2.2;

/** 每周训练额外消耗 → 等效 PAL 增量 */
export interface TdeeInput {
  bmr: number;
  activityLevel: ActivityLevel;
  /** 每周训练额外消耗（kcal/周），由训练计划编排推出 */
  weeklyTrainingExtraKcal: number;
}

/** TDEE 计算结果 */
export interface TdeeResult {
  tdee: number;
  /** 最终等效活动系数（含训练消耗折算） */
  palTotal: number;
  /** 折算前的原始等效系数 */
  rawPal: number;
  /** 是否被上限/下限钳制 */
  clamped: boolean;
  /** 钳制原因（'pal_cap' 表示训练消耗超出上限被截断） */
  clampReason: 'pal_cap' | 'pal_floor' | null;
}

/**
 * BMR —— Mifflin-St Jeor 公式
 *
 *   男: 10×体重 + 6.25×身高 − 5×年龄 + 5
 *   女: 10×体重 + 6.25×身高 − 5×年龄 − 161
 */
export function calcBmr(params: {
  sex: Sex;
  weightKg: number;
  heightCm: number;
  age: number;
}): number {
  const { sex, weightKg, heightCm, age } = params;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return Math.round(sex === 'male' ? base + 5 : base - 161);
}

/**
 * TDEE = BMR × 等效活动系数
 *
 * 等效系数 = 基础 PAL + 每周训练额外消耗 / BMR / 7
 */
export function calcTdee(input: TdeeInput): TdeeResult {
  const { bmr, activityLevel, weeklyTrainingExtraKcal } = input;
  if (bmr <= 0) throw new RangeError('BMR 必须大于 0');

  const basePal = BASE_PAL[activityLevel];
  const trainingPal = weeklyTrainingExtraKcal / bmr / 7;
  const rawPal = basePal + trainingPal;

  const palTotal = Math.min(PAL_MAX, Math.max(PAL_MIN, rawPal));
  const clamped = palTotal !== rawPal;

  return {
    tdee: Math.round(bmr * palTotal),
    palTotal: round2(palTotal),
    rawPal: round2(rawPal),
    clamped,
    clampReason: clamped ? (palTotal < rawPal ? 'pal_cap' : 'pal_floor') : null,
  };
}

/**
 * 根据训练频率反向建议活动水平（UI 提示用，不强改用户选择）
 *
 *   freq 0-1 → sedentary/light
 *   freq 2-3 → light/moderate
 *   freq 4-5 → moderate
 *   freq 6-7 → high
 */
export function suggestActivityLevel(trainingFreq: number): ActivityLevel {
  if (trainingFreq <= 1) return 'sedentary';
  if (trainingFreq <= 3) return 'light';
  if (trainingFreq <= 5) return 'moderate';
  return 'high';
}

/** 保留 2 位小数 */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
