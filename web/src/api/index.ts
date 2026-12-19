import { http } from './request';
import type { ActivityLevel, BmiStandard, Equipment, Focus, Goal, Sex } from '@fit/shared';

/**
 * 后端 API 的类型化封装
 */

/** 档案 */
export interface Profile {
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

/** 目标 */
export interface Targets {
  bmi: number;
  bmiCategory: string;
  bmr: number;
  tdee: number;
  palTotal: number;
  targetKcal: number;
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
  goalWeightKg: number;
  clampReason: string | null;
}

export interface ProfileView {
  profile: Profile;
  targets: Targets;
  computedAt: string | null;
}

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

/** 训练计划 */
export interface PlannedExercise {
  id: number;
  exerciseId: number;
  name: string;
  part: string;
  pattern: string;
  equipment: string;
  difficulty: string;
  position: number;
  sets: number;
  reps: string;
  restSec: number;
  weightKg: number | null;
  keyPoints: string | null;
  isCustom: boolean;
}

export interface PlannedDay {
  /** 训练日主键（training_day.id）—— 改/删/加动作都要用它定位"那一天" */
  dayId: number;
  dayIndex: number;
  name: string;
  focusParts: string[];
  positionNote: string | null;
  exercises: PlannedExercise[];
  /** 因运动损伤被跳过的动作（生成时快照） */
  skipped: Array<{ name: string; reason: string; role: string }>;
  /** 这一天的说明（如"因运动损伤调整为通用训练"） */
  dayNote: string | null;
  /** 非空 = 休息日及原因 */
  restReason: string | null;
}

export interface PlannedExercise {
  id: number;
  exerciseId: number;
  name: string;
  part: string;
  pattern: string;
  equipment: string;
  difficulty: string;
  position: number;
  sets: number;
  reps: string;
  restSec: number;
  weightKg: number | null;
  keyPoints: string | null;
  isCustom: boolean;
}

/** 针对某条运动损伤的训练提示 */
export interface SafetyNote {
  key: string;
  label: string;
  guidance: string;
  alternatives: string[];
  skippedCount: number;
}

export interface TrainingPlanView {
  id: number;
  name: string;
  splitType: string;
  freqPerWeek: number;
  equipment: Equipment;
  focus: Focus;
  notes: string | null;
  days: PlannedDay[];
  /** 按当前损伤实时重算的安全提示 */
  safetyNotes: SafetyNote[];
  /** true = 计划生成于用户添加损伤之前，建议重新生成 */
  stale: boolean;
  staleMessage: string | null;
  /** 免责声明 */
  disclaimer: string;
}

/** 食物 */
export interface FoodItem {
  id: number;
  name: string;
  category: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  edibleRatio: number;
  source: string;
  estimated: boolean;
  aliases: string[];
  isUserDefined: boolean;
}

export interface FoodSearchResult {
  items: FoodItem[];
  hasMore: boolean;
}

export interface FoodUnit {
  unitName: string;
  grams: number;
  isDefault: boolean;
}

/** 餐次 */
export interface MealItemView {
  id: number;
  foodId: number | null;
  displayName: string;
  weightG: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  estimated: boolean;
  matchScore: number | null;
  confidence: number | null;
  position: number;
}

export interface MealView {
  id: number;
  date: string;
  slot: string;
  name: string;
  photoPath: string | null;
  source: string;
  note: string | null;
  items: MealItemView[];
}

export interface MealListResult {
  date: string;
  meals: MealView[];
}

export interface DailySummary {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  bySlot: Record<string, number>;
  mealCount: number;
}

/** 建议 */
export interface AdviceSuggestion {
  type: 'add' | 'reduce' | 'swap';
  content: string;
  foodName: string;
  grams: number;
  kcalImpact: number;
  proteinImpact: number;
}

export interface AdviceResult {
  headline: string;
  suggestions: AdviceSuggestion[];
  summary: string;
  source: 'llm' | 'local_rule' | 'cached';
  gaps: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  remainingProteinGapG?: number;
}

/** 锻炼偏好 */
export type PrefType = 'strength' | 'cardio' | 'mobility' | 'core' | 'hiit' | 'stretching';
export type IntensityPref = 'light' | 'moderate' | 'challenging';
export type TimePref = 'any' | 'morning' | 'noon' | 'afternoon' | 'evening';
export type ExperienceLevel = 'auto' | 'newcomer' | 'few_months' | 'year_plus';

export interface ExercisePreference {
  preferredTypes: PrefType[];
  avoidTypes: PrefType[];
  sessionMinutes: number;
  intensity: IntensityPref;
  preferredTime: TimePref;
  experience: ExperienceLevel;
  cardioMinutes: number;
  notes?: string | null;
}

/** 运动损伤（敏感个人信息 —— 只存本地，不进 LLM）*/
export type ConditionKey =
  | 'knee'
  | 'ankle'
  | 'hip'
  | 'lower_back'
  | 'neck'
  | 'shoulder'
  | 'elbow'
  | 'wrist'
  | 'core'
  | 'cardio'
  | 'recovery'
  | 'custom';

export type ConditionSeverity = 'mild' | 'moderate' | 'severe';

export interface ConditionView {
  id: number;
  key: ConditionKey;
  label: string;
  bodyPart: string;
  severity: ConditionSeverity;
  severityLabel: string;
  description: string | null;
  guidance: string;
  alternatives: string[];
  avoidParts: string[];
  avoidPatterns: string[];
  createdAt: string;
}

export interface ConditionOption {
  key: ConditionKey;
  label: string;
  bodyPart: string;
  loadSummary: string;
  alternatives: string[];
  severityOptions: Array<{ value: ConditionSeverity; label: string }>;
}

/** 体重 */
export interface WeightPoint {
  date: string;
  weightKg: number;
  bodyFatPct: number | null;
  note: string | null;
}

/** 健康检查 */
export interface HealthInfo {
  status: string;
  env: string;
  services: Record<string, string>;
  ownerId: number;
}

// ===== 接口 =====

export const api = {
  profile: {
    get: () => http.get<ProfileView>('/api/profile'),
    save: (body: ProfileInput) => http.put<ProfileView>('/api/profile', body),
  },

  plan: {
    targets: () => http.get<Targets>('/api/plan/targets'),
    training: () => http.get<TrainingPlanView | null>('/api/plan/training'),
    generate: (body: {
      trainingFreq: number;
      equipment: Equipment;
      focus: Focus;
      regenerate: boolean;
    }) => http.post<TrainingPlanView>('/api/plan/training', body),
    diet: () =>
      http.get<{
        targetKcal: number;
        targetProteinG: number;
        targetCarbsG: number;
        targetFatG: number;
      }>('/api/plan/diet'),
    /** 改某个动作（换动作/改组数/次数/休息/重量） */
    editExercise: (
      dayId: number,
      exerciseId: number,
      body: {
        exerciseId?: number;
        sets?: number;
        reps?: string;
        restSec?: number;
        weightKg?: number | null;
      },
    ) =>
      http.patch<{ updated: boolean }>(`/api/plan/training/${dayId}/exercises/${exerciseId}`, body),
    /** 删掉某个动作 */
    removeExercise: (dayId: number, exerciseId: number) =>
      http.delete<{ removed: boolean }>(`/api/plan/training/${dayId}/exercises/${exerciseId}`),
    /** 给某一天加动作 */
    addExercise: (
      dayId: number,
      body: {
        exerciseId: number;
        position?: number;
        sets?: number;
        reps?: string;
        restSec?: number;
      },
    ) => http.post<{ added: boolean }>(`/api/plan/training/${dayId}/exercises`, body),
    /** 换动作的候选（同部位优先） */
    exerciseAlternatives: (dayId: number, exerciseId: number) =>
      http.get<{
        items: Array<{
          id: number;
          name: string;
          part: string;
          pattern: string;
          equipment: string;
          difficulty: string;
          best: boolean;
        }>;
      }>(`/api/plan/training/${dayId}/exercises/${exerciseId}/alternatives`),
    exercises: (params: { part?: string; equipment?: string; q?: string; limit?: number }) => {
      const qs = Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
        .join('&');
      return http.get<{ items: unknown[] }>(`/api/exercises${qs ? `?${qs}` : ''}`);
    },
  },

  foods: {
    search: (q: string, limit = 30) =>
      http.get<FoodSearchResult>(`/api/foods?q=${encodeURIComponent(q)}&limit=${limit}`),
    detail: (id: number) => http.get<FoodItem & { units: FoodUnit[] }>(`/api/foods/${id}`),
    recent: (limit = 20) =>
      http.get<{ items: Array<{ id: number; name: string; lastDate: string; times: number }> }>(
        `/api/foods/recent?limit=${limit}`,
      ),
  },

  meals: {
    list: (date: string) => http.get<MealListResult>(`/api/meals?date=${date}`),
    summary: (date: string) => http.get<DailySummary>(`/api/meals/summary?date=${date}`),
    detail: (id: number) => http.get<MealView>(`/api/meals/${id}`),
    create: (body: {
      date: string;
      slot: string;
      name: string;
      source: string;
      note: string | null;
      items: Array<{
        foodId: number | null;
        displayName: string;
        weightG: number;
        kcal: number;
        proteinG: number;
        carbsG: number;
        fatG: number;
        estimated: boolean;
      }>;
    }) => http.post<{ id: number }>('/api/meals', body),
    remove: (id: number) => http.delete<{ deleted: boolean }>(`/api/meals/${id}`),
    /** 改某一条目（克数/菜名）—— 营养四元组后端按比例重算 */
    updateItem: (
      mealId: number,
      itemId: number,
      body: { displayName?: string; weightG?: number; foodId?: number | null },
    ) => http.patch<MealItemView | null>(`/api/meals/${mealId}/items/${itemId}`, body),
  },

  advice: {
    today: (isTrainingDay = false) =>
      http.get<AdviceResult>(`/api/advice/today?isTrainingDay=${isTrainingDay}`),
    refresh: (isTrainingDay = false) =>
      http.post<AdviceResult>('/api/advice/refresh', { isTrainingDay }),
  },

  weight: {
    list: (from?: string, to?: string) => {
      const qs = [from ? `from=${from}` : '', to ? `to=${to}` : ''].filter(Boolean).join('&');
      return http.get<{ items: WeightPoint[] }>(`/api/weight${qs ? `?${qs}` : ''}`);
    },
    record: (body: { date?: string; weightKg: number; note?: string | null }) =>
      http.put<Targets>('/api/weight', body),
    remove: (date: string) => http.delete<{ deleted: boolean }>(`/api/weight/${date}`),
  },

  health: () => http.get<HealthInfo>('/api/health'),

  /** 锻炼偏好 */
  preferences: {
    get: () =>
      http.get<{ preference: ExercisePreference; privacyNote: string }>(
        '/api/preferences/exercise',
      ),
    save: (body: ExercisePreference) =>
      http.put<{ preference: ExercisePreference }>('/api/preferences/exercise', body),
  },

  /** 运动损伤 */
  conditions: {
    list: () =>
      http.get<{ conditions: ConditionView[]; disclaimer: string; privacyNote: string }>(
        '/api/conditions',
      ),
    options: () => http.get<{ options: ConditionOption[] }>('/api/conditions/options'),
    add: (body: {
      conditionKey?: ConditionKey | null;
      description?: string | null;
      bodyPart?: string | null;
      severity: ConditionSeverity;
      avoidParts: string[];
      avoidPatterns: string[];
    }) => http.post<ConditionView>('/api/conditions', body),
    update: (
      id: number,
      body: {
        conditionKey?: ConditionKey;
        severity?: ConditionSeverity;
        description?: string | null;
        avoidParts?: string[];
        avoidPatterns?: string[];
      },
    ) => http.patch<ConditionView>(`/api/conditions/${id}`, body),
    remove: (id: number) => http.delete<{ removed: boolean }>(`/api/conditions/${id}`),
    clearAll: () => http.delete<{ deleted: number }>('/api/conditions'),
  },
};
