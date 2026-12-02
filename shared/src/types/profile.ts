/**
 * 用户档案与计算目标的类型定义
 *
 * 这些类型是 shared（计算引擎）与 server（API）之间的契约。
 * 字段名必须与 §10.5 的 DDL 保持一致。
 */

/** 生理性别 */
export type Sex = 'male' | 'female';

/** 活动水平（只表示日常活动，训练消耗单独计算，见 §5.1） */
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'high' | 'athlete';

/** 训练目标 */
export type Goal = 'cut' | 'maintain' | 'bulk';

/** BMI 分级标准 */
export type BmiStandard = 'cn' | 'who';

/** BMI 分级（英文 key，中文由前端映射） */
export type BmiCategory = 'underweight' | 'normal' | 'overweight' | 'obese' | 'severe_obese';

/** 训练器械条件 */
export type Equipment = 'home' | 'gym';

/** 训练重点 */
export type Focus = 'general' | 'strength' | 'hypertrophy' | 'fatloss';

/** 用户档案（计算引擎的输入） */
export interface UserProfile {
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

/** 钳制原因 */
export type ClampReason =
  'bmr_floor' | 'absolute_floor' | 'max_deficit' | 'max_surplus' | 'pal_cap';

/** 目标热量 */
export interface CalorieTarget {
  bmr: number;
  tdee: number;
  palTotal: number;
  rawTarget: number;
  targetKcal: number;
  clamped: boolean;
  clampReason: ClampReason | null;
}

/** 宏量营养素目标 */
export interface MacroTarget {
  targetKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** 配平校验用：4P + 4C + 9F 的实际值 */
  computedKcal: number;
  /** 配平误差（kcal），断言 ≤ 5 */
  errorKcal: number;
}

/** 目标体重 */
export interface GoalWeight {
  targetWeightKg: number;
  targetBmi: number;
  /** 估算达成周数（按每周 0.5% 体重计） */
  weeks: number | null;
  /** 若当前 BMI 已在正常范围，提示"温和减脂"而非降 BMI 档位 */
  alreadyNormal: boolean;
}

/** 完整的计算结果 */
export interface ComputedTargets {
  bmi: number;
  bmiCategory: BmiCategory;
  calories: CalorieTarget;
  macros: MacroTarget;
  goalWeight: GoalWeight;
}
