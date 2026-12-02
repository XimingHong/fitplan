import type { FoodCategory } from '@fit/shared';

/**
 * CFCT 一级类 → food.category 的映射（§4.3）
 *
 * ⚠️ CFCT 的 15 个一级类是中文名，且**不与英文枚举 1:1 对应**
 *    （CFCT 里根本没有 staple / tuber / soy 这些词）。映射表必须完整，
 *    漏一个类就会掉进 'other' —— 所以 M2 的验收要求 other 组占比 < 3%。
 */

export const CATEGORY_MAP: Readonly<Record<string, FoodCategory>> = {
  谷类及其制品: 'carb',
  薯类淀粉及其制品: 'carb',
  干豆类及其制品: 'protein',
  蛋类及其制品: 'protein',
  畜肉类及其制品: 'protein',
  禽肉类及其制品: 'protein',
  鱼虾蟹贝类: 'protein',
  乳类及其制品: 'protein',
  蔬菜类及其制品: 'vegetable',
  菌藻类: 'vegetable',
  水果类及其制品: 'fruit',
  坚果种子类: 'fat',
  植物油: 'fat',
  动物油脂类: 'fat',
  其他类: 'other',
};

/**
 * CFCT 一级类 → food_subcategory 的细分类
 *
 * 细分类只用于筛选/统计，不参与配餐算法的分组（配餐只看 6 个功能分组）。
 */
export const SUBCATEGORY_MAP: Readonly<Record<string, string>> = {
  谷类及其制品: 'grain',
  薯类淀粉及其制品: 'tuber',
  干豆类及其制品: 'soy',
  蛋类及其制品: 'egg',
  畜肉类及其制品: 'meat',
  禽肉类及其制品: 'poultry',
  鱼虾蟹贝类: 'fish',
  乳类及其制品: 'dairy',
  蔬菜类及其制品: 'veg',
  菌藻类: 'mushroom',
  水果类及其制品: 'fruit',
  坚果种子类: 'nut',
  植物油: 'oil',
  动物油脂类: 'animal_fat',
  其他类: 'other',
};

/** 全部合法的 food.category 值 */
export const FOOD_CATEGORIES: readonly FoodCategory[] = [
  'protein',
  'carb',
  'vegetable',
  'fruit',
  'fat',
  'other',
];

/**
 * 复合菜配方 → category 的映射
 *
 * recipe.category 是 dish / staple / soup，对应到 food.category：
 *   staple（主食类）→ carb
 *   dish（菜类）    → protein（菜里通常有肉；纯蔬菜菜单独标注）
 *   soup（汤类）    → other（汤的热量主要来自汤里的食材，不适合直接配餐）
 */
export const RECIPE_CATEGORY_MAP: Readonly<Record<string, FoodCategory>> = {
  staple: 'carb',
  dish: 'protein',
  soup: 'other',
};

/** 快餐外卖 → category */
export const FASTFOOD_CATEGORY_MAP: Readonly<Record<string, FoodCategory>> = {
  汉堡: 'protein',
  披萨: 'carb',
  炸鸡: 'protein',
  薯条: 'carb',
  中式快餐: 'carb',
  日式: 'carb',
  西式: 'carb',
  饮品: 'other',
};
