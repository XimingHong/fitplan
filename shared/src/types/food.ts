/**
 * 食物与餐次的类型定义
 *
 * 与 §10.5 的 DDL 保持一致。
 */

import type { FoodCategory } from '../calc/diet.js';

/** 餐次类型 */
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'custom';

/** 食物来源 */
export type FoodSource = 'cfct' | 'recipe' | 'fastfood' | 'custom' | 'llm';

/** 食物（对应 food 表） */
export interface Food {
  id: number;
  /** NULL = 内置全局；用户号 = 该用户的自定义 */
  userId: number | null;
  name: string;
  aliases: string[];
  category: FoodCategory;
  /** 每 100g 的营养 */
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
  sodiumMg: number | null;
  /** 可食部分比例 0~1 */
  edibleRatio: number;
  source: FoodSource;
  /** 1 = 含未测定/计算值 */
  estimated: boolean;
  /** 1 = 通过能量自洽校验 */
  verified: boolean;
}

/** 份量单位（对应 food_unit 表） */
export interface FoodUnit {
  id: number;
  foodId: number;
  /** '个' | '碗' | '杯' | '罐' | '勺' | '份' */
  unitName: string;
  grams: number;
  isDefault: boolean;
}

/** 餐次条目（对应 meal_item 表） */
export interface MealItem {
  id: number;
  mealId: number;
  foodId: number | null;
  /** 快照名 —— 用户改过后仍显示改后的 */
  displayName: string;
  /** 可食部分克数 */
  weightG: number;
  /** 营养快照（保存时的值；food 后续改动不影响历史） */
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** 1 = 数据来自模型估算，非库内权威数据 */
  estimated: boolean;
  /** 识别时名称→库的匹配置信度 0~1 */
  matchScore: number | null;
  /** 模型的 per100g 估计，供用户手动覆盖时参考 */
  llmKcal: number | null;
  llmProteinG: number | null;
  llmCarbsG: number | null;
  llmFatG: number | null;
  /** 视觉模型对该条目的识别置信度 */
  confidence: number | null;
  position: number;
}

/** 餐次（对应 meal 表） */
export interface Meal {
  id: number;
  userId: number;
  mealDate: string;
  slot: MealSlot;
  name: string;
  photoPath: string | null;
  source: 'manual' | 'photo' | 'text' | 'plan';
  note: string | null;
  createdAt: string;
  items: MealItem[];
}

/** 当日汇总 */
export interface DailySummary {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** 各餐次热量 */
  bySlot: Record<string, number>;
  mealCount: number;
}
