/**
 * @fit/shared —— 前后端共享的纯 TS 计算引擎与类型定义
 *
 * 约束（§3.5 ESLint 规则 3 / 6）：
 *   - 零运行时依赖：不 import 任何 node: 模块
 *   - 不 import server/：依赖方向永远是 web/server → shared
 *   - 全部是纯函数：同样的输入必须得到完全一样的输出（可复现）
 *
 * 这是整个 App 的**唯一数字来源**。LLM 只负责写文案，不参与任何计算。
 */

// ===== 类型 =====
export type {
  Sex,
  ActivityLevel,
  Goal,
  BmiStandard,
  BmiCategory,
  Equipment,
  Focus,
  UserProfile,
  ClampReason,
  CalorieTarget,
  MacroTarget,
  GoalWeight,
  ComputedTargets,
} from './types/profile.js';

export type {
  MealSlot,
  FoodSource,
  Food,
  FoodUnit,
  MealItem,
  Meal,
  DailySummary,
} from './types/food.js';

export type {
  AdviceSource,
  AdviceType,
  AdviceSuggestion,
  AdviceCandidate,
  AdviceResult,
  AdviceFacts,
} from './types/advice.js';

// ===== 计算引擎 =====
export { calcBmi, classifyBmi, round1 } from './calc/bmi.js';
export {
  calcBmr,
  calcTdee,
  suggestActivityLevel,
  BASE_PAL,
  PAL_MIN,
  PAL_MAX,
  round2,
  type TdeeInput,
  type TdeeResult,
} from './calc/bmr.js';
export {
  calcCalorieTarget,
  allocateMacros,
  macroCalories,
  PROTEIN_PER_KG,
  FAT_CALORIE_RATIO,
  MAX_PROTEIN_CALORIE_RATIO,
  MIN_FAT_CALORIE_RATIO,
  ABSOLUTE_FLOOR_KCAL,
  type CalorieTargetInput,
  type MacroInput,
} from './calc/macros.js';
export { calcGoalWeight, estimateWeeks, type GoalWeightInput } from './calc/goal-weight.js';
export {
  computeTargets,
  weeklyTrainingExtraFromPlan,
  type ComputeTargetsInput,
} from './calc/compute.js';

// ===== 训练计划 =====
export type { SkippedExercise, SafetyNote } from './calc/training.js';

export {
  buildPlan,
  buildDay,
  filterByEquipment,
  resolveAlternatives,
  pickExercise,
  deriveMaxDifficulty,
  estimateDurationMin,
  estimateTrainingKcal,
  applyProgression,
  suggestDeload,
  SPLIT_TEMPLATES,
  EQUIPMENT_ALLOWED,
  PART_QUOTA,
  DIFFICULTY_RANK,
  NET_EXTRA_MET,
  SETS_REPS_REST,
  type Part,
  type EquipmentType,
  type Difficulty,
  type Pattern,
  type ExerciseSeed,
  type SlotRole,
  type TrainingSlot,
  type DayTemplate,
  type SplitTemplate,
  type PlannedExercise,
  type PlannedDay,
  type TrainingPlan,
  type PlanContext,
  type SetHistory,
  type ProgressionAdvice,
} from './calc/training.js';

// ===== 饮食计划 =====
export {
  buildDietPlan,
  buildSlotPlan,
  allocateSlotKcal,
  SLOT_RATIO,
  type FoodCategory,
  type DietFood,
  type DietItem,
  type DietSlotPlan,
  type DietPlan,
  type DietPlanInput,
} from './calc/diet.js';

// ===== 名称匹配 =====
export {
  matchFood,
  searchFoods,
  normalizeFoodName,
  levenshtein,
  similarity,
  tierOf,
  COOKING_METHODS,
  type MatchableFood,
  type MatchResult,
  type MatchTier,
  type SearchResult,
} from './matching/food-match.js';

// ===== 运动损伤避让（隐私敏感 —— 产出绝不进 LLM）=====
export {
  CONDITION_RULES,
  SEVERITY_EFFECT,
  SEVERITY_LABEL,
  INJURY_DISCLAIMER,
  buildConstraints,
  isExcluded,
  findViolatingConstraint,
  difficultyLimit,
  guessConditionKey,
  type ConditionKey,
  type ConditionSeverity,
  type ConditionRule,
  type SeverityEffect,
  type UserConditionInput,
  type AvoidConstraint,
} from './calc/conditions.js';

// ===== 锻炼偏好 =====
export {
  DEFAULT_PREFERENCE,
  INTENSITY_TO_DIFFICULTY,
  INTENSITY_LABEL,
  TIME_LABEL,
  PREF_TYPE_LABEL,
  PREF_TYPE_PARTS,
  PREF_TYPE_FOCUS,
  PREFERENCE_PRIVACY_NOTE,
  difficultyFromPreference,
  difficultyFromIntensity,
  difficultyFromExperience,
  EXPERIENCE_LABEL,
  difficultyAdjustByTime,
  warmupAdjustByTime,
  resolveDifficultyLimit,
  setsFromSessionMinutes,
  partsToReduce,
  partsToFavor,
  type PrefType,
  type ExperienceLevel,
  type IntensityPref,
  type TimePref,
  type ExercisePreference,
} from './calc/preferences.js';

export type { PlanPreference } from './calc/training.js';
