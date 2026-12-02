import type { ActivityLevel, BmiStandard, Equipment, Goal, Sex, UserProfile } from '@fit/shared';
import { computeTargets } from '@fit/shared';
import type { ProfileRepo } from '../repository/profileRepo.js';
import type { WeightRepo } from '../repository/weightRepo.js';
import type { PlanRepo } from '../repository/exerciseRepo.js';
import { AppError } from '../lib/errors.js';

/**
 * 档案服务：保存档案 + 计算目标（§5 / §10.3.1 规则二）
 */

export interface ProfileInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number | null;
  activityLevel: ActivityLevel;
  goal: Goal;
  trainingFreq: number;
  equipment: Equipment;
  bmiStandard: BmiStandard;
}

export interface ProfileServiceDeps {
  profileRepo: ProfileRepo;
  weightRepo: WeightRepo;
  planRepo: PlanRepo;
}

export function createProfileService(deps: ProfileServiceDeps) {
  const { profileRepo, planRepo } = deps;

  /** 把档案行转成计算引擎的输入 */
  const toUserProfile = (row: {
    sex: Sex;
    age: number;
    height_cm: number;
    weight_kg: number;
    target_weight_kg: number | null;
    activity_level: ActivityLevel;
    goal: Goal;
    training_freq: number;
    equipment: Equipment;
    bmi_standard: BmiStandard;
  }): UserProfile => ({
    sex: row.sex,
    age: row.age,
    heightCm: row.height_cm,
    weightKg: row.weight_kg,
    targetWeightKg: row.target_weight_kg,
    activityLevel: row.activity_level,
    goal: row.goal,
    trainingFreq: row.training_freq,
    equipment: row.equipment,
    bmiStandard: row.bmi_standard,
  });

  /** 训练消耗（由当前训练计划推出） */
  const weeklyTrainingExtra = (userId: number, weightKg: number): number => {
    const plan = planRepo.findActive(userId);
    if (!plan) return 0;
    const days = planRepo.listDays(userId, plan.id);
    let total = 0;
    for (const day of days) {
      const exercises = planRepo.listDayExercises(userId, day.id);
      let seconds = 0;
      let maxMet = 3.5;
      for (const ex of exercises) {
        seconds += ex.sets * (45 + ex.rest_sec);
        const met = MET_BY_PATTERN[ex.exercise_pattern ?? ''] ?? 3.5;
        if (met > maxMet) maxMet = met;
      }
      const minutes = (seconds / 60) * 0.8 + 6;
      total += maxMet * weightKg * (minutes / 60);
    }
    return Math.round(total);
  };

  /** 重算并落派生缓存 */
  const recompute = (userId: number): void => {
    const row = profileRepo.find(userId);
    // 档案还没建好时静默跳过（建档流程：先建档 → 再记体重 → 再重算）
    if (!row) return;
    const profile = toUserProfile(row);
    const extra = weeklyTrainingExtra(userId, profile.weightKg);
    const targets = computeTargets({ profile, weeklyTrainingExtraKcal: extra });
    profileRepo.saveDerived(userId, {
      bmi: targets.bmi,
      bmiCategory: targets.bmiCategory,
      bmr: targets.calories.bmr,
      tdee: targets.calories.tdee,
      palTotal: targets.calories.palTotal,
      targetKcal: targets.calories.targetKcal,
      targetProteinG: targets.macros.proteinG,
      targetCarbsG: targets.macros.carbsG,
      targetFatG: targets.macros.fatG,
      goalWeightKg: targets.goalWeight.targetWeightKg,
      clampReason: targets.calories.clampReason,
    });
  };

  /**
   * 建档
   *
   * ⚠️ 这里【不写体重】—— 体重由 weightService.record() 写（规则八）。
   *    建档时的初始体重由路由层在 create 之后调用 weightService 记录。
   */
  const create = (userId: number, input: ProfileInput): void => {
    validateProfile(input);
    profileRepo.create(userId, {
      sex: input.sex,
      age: input.age,
      heightCm: input.heightCm,
      weightKg: input.weightKg,
      targetWeightKg: input.targetWeightKg,
      activityLevel: input.activityLevel,
      goal: input.goal,
      trainingFreq: input.trainingFreq,
      equipment: input.equipment,
      bmiStandard: input.bmiStandard,
    });
  };

  /**
   * 更新档案（【不含体重】）
   *
   * 体重变更走 weightService.record()，路由层负责编排（避免 service 之间的循环依赖）。
   */
  const update = (userId: number, input: Omit<ProfileInput, 'weightKg'>): void => {
    validateProfile({ ...input, weightKg: 50 });
    profileRepo.update(userId, {
      sex: input.sex,
      age: input.age,
      heightCm: input.heightCm,
      targetWeightKg: input.targetWeightKg,
      activityLevel: input.activityLevel,
      goal: input.goal,
      trainingFreq: input.trainingFreq,
      equipment: input.equipment,
      bmiStandard: input.bmiStandard,
    });
    recompute(userId);
  };

  /** 是否已建档 */
  const exists = (userId: number): boolean => profileRepo.find(userId) !== undefined;

  /** 读取档案 + 目标（computed_at 为空时先重算） */
  const get = (userId: number): ReturnType<typeof getView> => {
    const row = profileRepo.find(userId);
    if (!row) throw AppError.notFound('尚未设置档案');
    if (row.computed_at === null) recompute(userId);
    return getView(userId);
  };

  function getView(userId: number) {
    const row = profileRepo.find(userId);
    if (!row) throw AppError.notFound('尚未设置档案');
    return {
      profile: {
        sex: row.sex,
        age: row.age,
        heightCm: row.height_cm,
        weightKg: row.weight_kg,
        targetWeightKg: row.target_weight_kg,
        activityLevel: row.activity_level,
        goal: row.goal,
        trainingFreq: row.training_freq,
        equipment: row.equipment,
        bmiStandard: row.bmi_standard,
      },
      targets: {
        bmi: row.bmi,
        bmiCategory: row.bmi_category,
        bmr: row.bmr,
        tdee: row.tdee,
        palTotal: row.pal_total,
        targetKcal: row.target_kcal,
        targetProteinG: row.target_protein_g,
        targetCarbsG: row.target_carbs_g,
        targetFatG: row.target_fat_g,
        goalWeightKg: row.goal_weight_kg,
        clampReason: row.clamp_reason,
      },
      computedAt: row.computed_at,
    };
  }

  return { create, update, exists, get, recompute, toUserProfile, weeklyTrainingExtra };
}

/** 净额外 MET（与 shared/calc/training.ts 保持一致） */
const MET_BY_PATTERN: Record<string, number> = {
  squat: 5,
  hinge: 5,
  horizontal_push: 5,
  horizontal_pull: 5,
  vertical_push: 3.5,
  vertical_pull: 3.5,
  isolation: 3.5,
  rotation: 3,
  carry: 4,
};

function validateProfile(input: ProfileInput): void {
  if (input.age < 10 || input.age > 100) {
    throw AppError.validation('年龄必须在 10-100 岁之间');
  }
  if (input.heightCm < 100 || input.heightCm > 250) {
    throw AppError.validation('身高必须在 100-250cm 之间');
  }
  if (input.weightKg < 10 || input.weightKg > 300) {
    throw AppError.validation('体重必须在 10-300kg 之间');
  }
  if (input.targetWeightKg !== null && (input.targetWeightKg < 10 || input.targetWeightKg > 300)) {
    throw AppError.validation('目标体重必须在 10-300kg 之间');
  }
  if (input.trainingFreq < 0 || input.trainingFreq > 7) {
    throw AppError.validation('每周训练次数必须在 0-7 之间');
  }
}

/** 本地日期 YYYY-MM-DD */
export function todayString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export type ProfileService = ReturnType<typeof createProfileService>;
