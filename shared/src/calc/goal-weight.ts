import type { Goal, GoalWeight } from '../types/profile.js';
import { round1 } from './bmi.js';

/**
 * 目标体重反推（§5.4）
 */

/** 中国标准的正常 BMI 上限 */
const CN_NORMAL_BMI_MAX = 23;
/** 减脂时目标 BMI 至少比当前低多少 */
const BMI_STEP_DOWN = 1.0;
/** 最低目标 BMI */
const MIN_TARGET_BMI = 18.5;
/** 每周体重降幅（保守估计，含平台期） */
const WEEKLY_LOSS_RATE = 0.005;

export interface GoalWeightInput {
  currentWeightKg: number;
  heightCm: number;
  currentBmi: number;
  goal: Goal;
  /** 用户手填的目标体重（有值则优先） */
  userTargetWeightKg: number | null;
}

/**
 * 反推目标体重
 *
 * - 用户手填 → 优先用手填值
 * - cut 且当前 BMI 已在正常范围（≤23）→ 温和减脂（×0.97），不降 BMI 档位
 * - cut 且 BMI 偏高 → 目标 BMI = clamp(当前BMI − 1.0, 18.5, 23)
 * - maintain → 当前体重
 * - bulk → 当前体重 × 1.05
 */
export function calcGoalWeight(input: GoalWeightInput): GoalWeight {
  const { currentWeightKg, heightCm, currentBmi, goal, userTargetWeightKg } = input;
  const heightM = heightCm / 100;

  if (userTargetWeightKg !== null && userTargetWeightKg > 0) {
    const targetBmi = userTargetWeightKg / (heightM * heightM);
    return {
      targetWeightKg: round1(userTargetWeightKg),
      targetBmi: round1(targetBmi),
      weeks: estimateWeeks(currentWeightKg, userTargetWeightKg),
      alreadyNormal: false,
    };
  }

  if (goal === 'maintain') {
    return {
      targetWeightKg: round1(currentWeightKg),
      targetBmi: round1(currentBmi),
      weeks: null,
      alreadyNormal: false,
    };
  }

  if (goal === 'bulk') {
    const target = currentWeightKg * 1.05;
    return {
      targetWeightKg: round1(target),
      targetBmi: round1(target / (heightM * heightM)),
      weeks: estimateWeeks(target, currentWeightKg),
      alreadyNormal: false,
    };
  }

  // cut
  const alreadyNormal = currentBmi <= CN_NORMAL_BMI_MAX;
  if (alreadyNormal) {
    // 已在正常范围 → 温和减脂，不降 BMI 档位
    const target = currentWeightKg * 0.97;
    return {
      targetWeightKg: round1(target),
      targetBmi: round1(target / (heightM * heightM)),
      weeks: estimateWeeks(currentWeightKg, target),
      alreadyNormal: true,
    };
  }

  const targetBmi = Math.min(
    CN_NORMAL_BMI_MAX,
    Math.max(MIN_TARGET_BMI, currentBmi - BMI_STEP_DOWN),
  );
  const target = targetBmi * heightM * heightM;
  return {
    targetWeightKg: round1(target),
    targetBmi: round1(targetBmi),
    weeks: estimateWeeks(currentWeightKg, target),
    alreadyNormal: false,
  };
}

/**
 * 估算达成周数（按每周 0.5% 体重计 —— 保守估计，含平台期）
 *
 * ⚠️ 注意这与 §5.2 的热量赤字上限（1%/周）不是同一个概念：
 *    赤字是**上限**，这里是**保守预期**。UI 上要写清楚，否则用户会以为矛盾。
 */
export function estimateWeeks(currentWeightKg: number, targetWeightKg: number): number | null {
  const diff = currentWeightKg - targetWeightKg;
  if (diff <= 0) return null;
  const weeklyKg = currentWeightKg * WEEKLY_LOSS_RATE;
  if (weeklyKg <= 0) return null;
  return Math.ceil(diff / weeklyKg);
}
