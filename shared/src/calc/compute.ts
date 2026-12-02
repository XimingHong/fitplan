import type { ComputedTargets, UserProfile } from '../types/profile.js';
import { calcBmi, classifyBmi } from './bmi.js';
import { calcBmr, calcTdee } from './bmr.js';
import { calcCalorieTarget, allocateMacros } from './macros.js';
import { calcGoalWeight } from './goal-weight.js';
import { estimateTrainingKcal } from './training.js';

/**
 * 计算引擎的顶层入口：一次算出所有目标值
 *
 * 这是本 App 的**唯一数字来源**。LLM 只负责写文案，不参与任何计算。
 */

/** 计算需要的额外输入 */
export interface ComputeTargetsInput {
  profile: UserProfile;
  /**
   * 每周训练额外消耗（kcal/周）。
   * 由训练计划的编排时长推出（§6.7）。没有训练计划时传 0。
   */
  weeklyTrainingExtraKcal?: number;
}

export function computeTargets(input: ComputeTargetsInput): ComputedTargets {
  const { profile, weeklyTrainingExtraKcal = 0 } = input;

  const bmi = calcBmi(profile.weightKg, profile.heightCm);
  const bmiCategory = classifyBmi(bmi, profile.bmiStandard);

  const bmr = calcBmr({
    sex: profile.sex,
    weightKg: profile.weightKg,
    heightCm: profile.heightCm,
    age: profile.age,
  });

  const tdeeResult = calcTdee({
    bmr,
    activityLevel: profile.activityLevel,
    weeklyTrainingExtraKcal,
  });

  // 目标体重要先算 —— cut 时蛋白基数依赖它
  const goalWeight = calcGoalWeight({
    currentWeightKg: profile.weightKg,
    heightCm: profile.heightCm,
    currentBmi: bmi,
    goal: profile.goal,
    userTargetWeightKg: profile.targetWeightKg,
  });

  const calories = calcCalorieTarget({
    sex: profile.sex,
    weightKg: profile.weightKg,
    bmr,
    tdee: tdeeResult.tdee,
    goal: profile.goal,
    goalWeightKg: goalWeight.targetWeightKg,
  });
  calories.palTotal = tdeeResult.palTotal;

  // TDEE 被 PAL 上限钳制时，把钳制原因一并带出来
  if (tdeeResult.clampReason === 'pal_cap' && calories.clampReason === null) {
    calories.clamped = true;
    calories.clampReason = 'pal_cap';
  }

  const macros = allocateMacros({
    targetKcal: calories.targetKcal,
    weightKg: profile.weightKg,
    goal: profile.goal,
    goalWeightKg: goalWeight.targetWeightKg,
  });

  return {
    bmi,
    bmiCategory,
    calories,
    macros,
    goalWeight,
  };
}

/**
 * 从训练计划反推每周训练额外消耗
 *
 * 训练时长 → 净额外 MET → kcal。详见 §6.7。
 */
export function weeklyTrainingExtraFromPlan(
  days: Array<{ exercises: Array<{ pattern: string; sets: number; restSec: number }> }>,
  weightKg: number,
): number {
  let total = 0;
  for (const day of days) {
    total += estimateTrainingKcal(day, weightKg);
  }
  return Math.round(total);
}
