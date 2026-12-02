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
  dayIndex: number;
  name: string;
  focusParts: string[];
  positionNote: string | null;
  exercises: PlannedExercise[];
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

/** 识别结果（拍照与手动共用） */
export interface RecognizedItem {
  name: string;
  grams: number;
  confidence: number;
  matchScore: number;
  estimated: boolean;
  foodId: number | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  llmPer100g: { kcal: number; proteinG: number; carbsG: number; fatG: number } | null;
  candidates: Array<{ foodId: number; name: string; kcal: number }>;
}

export interface RecognizePhotoResult {
  items: RecognizedItem[];
  photoPath: string;
  originalBytes: number;
  processedBytes: number;
  width: number;
  height: number;
  latencyMs: number;
  model: string;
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

  recognize: {
    photo: (filePath: string) => uploadPhoto(filePath),
    text: (text: string) =>
      http.post<{ items: RecognizedItem[]; model: string }>('/api/recognize/text', { text }),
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
};

/**
 * 上传图片（multipart）
 *
 * ⚠️ H5 端必须传 File 对象 —— 只给 Blob URL 的话，
 *    后端拿到的文件名没有扩展名，无法判断 MIME。
 */
async function uploadPhoto(filePath: string): Promise<RecognizePhotoResult> {
  const { uploadImage } = await import('@/utils/upload');
  return uploadImage<RecognizePhotoResult>(filePath);
}
