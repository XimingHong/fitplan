import type { Db } from '../db/connection.js';
import type { FoodCategory } from '@fit/shared';

/**
 * 食物库 repository
 *
 * ⚠️ 规则七（§10.3.1）：所有查询方法第一个参数必须是 userId。
 *    这不是形式主义 —— 用户自定义的食物要能被查到，但别人的不能。
 */

export interface FoodRow {
  id: number;
  user_id: number | null;
  name: string;
  category: FoodCategory;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sodium_mg: number | null;
  edible_ratio: number;
  source: string;
  estimated: number;
  verified: number;
}

/** 搜索结果（附带别名） */
export interface FoodSearchRow extends FoodRow {
  aliases: string;
  /** 是否用户自定义 */
  is_user_defined: number;
}

/** 带别名的食物行（原始 SQL 结果） */
interface AliasRow {
  id: number;
  name: string;
  alias_str: string;
  is_user_defined: number;
}

export function createFoodRepo(db: Db) {
  const findById = (userId: number, id: number): FoodRow | undefined =>
    db
      .prepare(
        `SELECT * FROM food
         WHERE id = ? AND (user_id IS NULL OR user_id = ?)`,
      )
      .get(id, userId) as FoodRow | undefined;

  /** 按名称精确查（内置 + 该用户的） */
  const findByName = (userId: number, name: string): FoodRow | undefined =>
    db
      .prepare(
        `SELECT * FROM food
         WHERE name = ? AND (user_id IS NULL OR user_id = ?)`,
      )
      .get(name, userId) as FoodRow | undefined;

  /** 别名 → 食物 */
  const findByAlias = (userId: number, alias: string): FoodRow | undefined =>
    db
      .prepare(
        `SELECT f.* FROM food_alias fa
         JOIN food f ON f.id = fa.food_id
         WHERE fa.alias = ? AND (f.user_id IS NULL OR f.user_id = ?)
         ORDER BY f.user_id IS NULL ASC, f.id ASC
         LIMIT 1`,
      )
      .get(alias, userId) as FoodRow | undefined;

  /**
   * 检索：按名称/别名模糊匹配
   *
   * ⚠️ 排序键：用户自定义优先 → 名称长度升序 → id 升序
   *    id 是 tiebreaker —— 排序键不唯一时分页会重复或漏行。
   */
  const search = (userId: number, query: string, limit: number): FoodSearchRow[] =>
    db
      .prepare(
        `SELECT f.*, (
                  SELECT json_group_array(a.alias) FROM food_alias a WHERE a.food_id = f.id
                ) AS aliases,
                CASE WHEN f.user_id = ? THEN 1 ELSE 0 END AS is_user_defined
         FROM food f
         WHERE (f.user_id IS NULL OR f.user_id = ?)
           AND (
             f.name LIKE '%' || ? || '%'
             OR EXISTS (
               SELECT 1 FROM food_alias a
               WHERE a.food_id = f.id AND a.alias LIKE '%' || ? || '%'
             )
           )
         ORDER BY is_user_defined DESC, length(f.name) ASC, f.id ASC
         LIMIT ?`,
      )
      .all(userId, userId, query, query, limit) as FoodSearchRow[];

  /** 按分类取候选池（配餐算法用） */
  const listByCategories = (
    userId: number,
    categories: readonly FoodCategory[],
    limit = 2000,
  ): FoodRow[] =>
    db
      .prepare(
        `SELECT * FROM food
         WHERE (user_id IS NULL OR user_id = ?)
           AND category IN (${categories.map(() => '?').join(',')})
           AND kcal > 0
         ORDER BY user_id IS NULL ASC, id ASC
         LIMIT ?`,
      )
      .all(userId, ...categories, limit) as FoodRow[];

  /** 取全部内置食物（别名表用） */
  // eslint-disable-next-line fitplan/require-user-id-first-param -- 只取内置条目（user_id IS NULL），本身就是全局的
  const listGlobal = (limit = 5000): FoodRow[] =>
    db.prepare('SELECT * FROM food WHERE user_id IS NULL LIMIT ?').all(limit) as FoodRow[];

  /** 份量单位 */
  const listUnits = (
    userId: number,
    foodId: number,
  ): Array<{ id: number; unit_name: string; grams: number; is_default: number }> =>
    db
      .prepare(
        `SELECT u.id, u.unit_name, u.grams, u.is_default
         FROM food_unit u JOIN food f ON f.id = u.food_id
         WHERE u.food_id = ? AND (f.user_id IS NULL OR f.user_id = ?)`,
      )
      .all(foodId, userId) as Array<{
      id: number;
      unit_name: string;
      grams: number;
      is_default: number;
    }>;

  /**
   * 最近吃过的食物（手动录入的快捷区）
   *
   * ⚠️ 必须 JOIN meal 拿归属 —— 不能只按 food 查，否则会列出别人的食物。
   */
  const recentFoods = (
    userId: number,
    limit: number,
  ): Array<{ id: number; name: string; lastDate: string; times: number }> =>
    db
      .prepare(
        `SELECT f.id AS id, f.name AS name,
                MAX(m.meal_date) AS lastDate, COUNT(*) AS times
         FROM meal_item mi
         JOIN meal m ON m.id = mi.meal_id
         JOIN food f ON f.id = mi.food_id
         WHERE m.user_id = ?
         GROUP BY f.id, f.name
         ORDER BY lastDate DESC, times DESC
         LIMIT ?`,
      )
      .all(userId, limit) as Array<{
      id: number;
      name: string;
      lastDate: string;
      times: number;
    }>;

  /**
   * 全部可见食物（含别名）—— 名称匹配算法需要别名
   *
   * ⚠️ 别名用 GROUP_CONCAT 一次取回，避免 N+1 查询。
   */
  const listVisibleWithAliases = (
    userId: number,
    limit = 5000,
  ): Array<{ id: number; name: string; aliases: string[]; isUserDefined: boolean }> => {
    const rows = db
      .prepare(
        `SELECT f.id AS id, f.name AS name,
                COALESCE(GROUP_CONCAT(a.alias, '␟'), '') AS alias_str,
                CASE WHEN f.user_id = ? THEN 1 ELSE 0 END AS is_user_defined
         FROM food f
         LEFT JOIN food_alias a ON a.food_id = f.id
         WHERE (f.user_id IS NULL OR f.user_id = ?)
         GROUP BY f.id, f.name
         LIMIT ?`,
      )
      .all(userId, userId, limit) as AliasRow[];

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      aliases: r.alias_str.length > 0 ? r.alias_str.split('␟') : [],
      isUserDefined: r.is_user_defined === 1,
    }));
  };

  return {
    findById,
    findByName,
    findByAlias,
    search,
    listByCategories,
    listGlobal,
    listUnits,
    recentFoods,
    listVisibleWithAliases,
  };
}

export type FoodRepo = ReturnType<typeof createFoodRepo>;
