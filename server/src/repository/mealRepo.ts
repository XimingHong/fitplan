import type { Db } from '../db/connection.js';

/**
 * 餐次 repository
 *
 * ⚠️ 子表（meal_item）不存 user_id —— 归属靠 JOIN 父表（§10.2 规则）。
 */

export interface MealRow {
  id: number;
  user_id: number;
  meal_date: string;
  slot: string;
  name: string;
  photo_path: string | null;
  source: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface MealItemRow {
  id: number;
  meal_id: number;
  food_id: number | null;
  display_name: string;
  weight_g: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  estimated: number;
  match_score: number | null;
  llm_kcal: number | null;
  llm_protein_g: number | null;
  llm_carbs_g: number | null;
  llm_fat_g: number | null;
  confidence: number | null;
  position: number;
  created_at: string;
}

/** 当日汇总 */
export interface DailySumRow {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

export function createMealRepo(db: Db) {
  const listByDate = (userId: number, mealDate: string): MealRow[] =>
    db
      .prepare(
        `SELECT * FROM meal WHERE user_id = ? AND meal_date = ?
         ORDER BY CASE slot
           WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2
           WHEN 'dinner' THEN 3 ELSE 4 END, id ASC`,
      )
      .all(userId, mealDate) as MealRow[];

  const findById = (userId: number, id: number): MealRow | undefined =>
    db.prepare('SELECT * FROM meal WHERE user_id = ? AND id = ?').get(userId, id) as
      MealRow | undefined;

  /** ⚠️ 子表查询必须 JOIN 父表拿归属（§10.3.1 规则三） */
  const listItems = (userId: number, mealId: number): MealItemRow[] =>
    db
      .prepare(
        `SELECT mi.* FROM meal_item mi
         JOIN meal m ON m.id = mi.meal_id
         WHERE m.user_id = ? AND mi.meal_id = ?
         ORDER BY mi.position ASC`,
      )
      .all(userId, mealId) as MealItemRow[];

  /** 当日汇总（一次 JOIN 完成，不用 N+1） */
  const sumByDate = (userId: number, mealDate: string): DailySumRow =>
    db
      .prepare(
        `SELECT SUM(mi.kcal) AS kcal,
                SUM(mi.protein_g) AS protein_g,
                SUM(mi.carbs_g) AS carbs_g,
                SUM(mi.fat_g) AS fat_g
         FROM meal_item mi JOIN meal m ON m.id = mi.meal_id
         WHERE m.user_id = ? AND m.meal_date = ?`,
      )
      .get(userId, mealDate) as DailySumRow;

  /** 各餐次热量（用于首页的餐次分布） */
  const sumBySlot = (userId: number, mealDate: string): Array<{ slot: string; kcal: number }> =>
    db
      .prepare(
        `SELECT m.slot AS slot, SUM(mi.kcal) AS kcal
         FROM meal m JOIN meal_item mi ON mi.meal_id = m.id
         WHERE m.user_id = ? AND m.meal_date = ?
         GROUP BY m.slot`,
      )
      .all(userId, mealDate) as Array<{ slot: string; kcal: number }>;

  const create = (
    userId: number,
    input: {
      mealDate: string;
      slot: string;
      name: string;
      photoPath: string | null;
      source: string;
      note: string | null;
    },
  ): number => {
    const info = db
      .prepare(
        `INSERT INTO meal (user_id, meal_date, slot, name, photo_path, source, note, created_at, updated_at)
         VALUES (@user_id, @meal_date, @slot, @name, @photo_path, @source, @note,
                 datetime('now','localtime'), datetime('now','localtime'))`,
      )
      .run({
        user_id: userId,
        meal_date: input.mealDate,
        slot: input.slot,
        name: input.name,
        photo_path: input.photoPath,
        source: input.source,
        note: input.note,
      });
    return Number(info.lastInsertRowid);
  };

  // eslint-disable-next-line fitplan/require-user-id-first-param -- 子表写入：归属由父行 meal 决定（meal_id 已被 owner 过滤过）
  const addItem = (
    mealId: number,
    item: {
      foodId: number | null;
      displayName: string;
      weightG: number;
      kcal: number;
      proteinG: number;
      carbsG: number;
      fatG: number;
      estimated: boolean;
      matchScore: number | null;
      llmKcal: number | null;
      llmProteinG: number | null;
      llmCarbsG: number | null;
      llmFatG: number | null;
      confidence: number | null;
      position: number;
    },
  ): void => {
    db.prepare(
      `INSERT INTO meal_item (
         meal_id, food_id, display_name, weight_g, kcal, protein_g, carbs_g, fat_g,
         estimated, match_score, llm_kcal, llm_protein_g, llm_carbs_g, llm_fat_g,
         confidence, position, created_at
       ) VALUES (
         @meal_id, @food_id, @display_name, @weight_g, @kcal, @protein_g, @carbs_g, @fat_g,
         @estimated, @match_score, @llm_kcal, @llm_protein_g, @llm_carbs_g, @llm_fat_g,
         @confidence, @position, datetime('now','localtime')
       )`,
    ).run({
      meal_id: mealId,
      food_id: item.foodId,
      display_name: item.displayName,
      weight_g: item.weightG,
      kcal: item.kcal,
      protein_g: item.proteinG,
      carbs_g: item.carbsG,
      fat_g: item.fatG,
      estimated: item.estimated ? 1 : 0,
      match_score: item.matchScore,
      llm_kcal: item.llmKcal,
      llm_protein_g: item.llmProteinG,
      llm_carbs_g: item.llmCarbsG,
      llm_fat_g: item.llmFatG,
      confidence: item.confidence,
      position: item.position,
    });
  };

  const updateItem = (
    userId: number,
    itemId: number,
    patch: Partial<{
      displayName: string;
      weightG: number;
      kcal: number;
      proteinG: number;
      carbsG: number;
      fatG: number;
      foodId: number | null;
    }>,
  ): void => {
    // ⚠️ 仍然要带 owner_id 过滤 —— 不能只按 item id 改，否则能改别人的条目
    db.prepare(
      `UPDATE meal_item SET
         display_name = COALESCE(@display_name, display_name),
         weight_g    = COALESCE(@weight_g, weight_g),
         kcal        = COALESCE(@kcal, kcal),
         protein_g   = COALESCE(@protein_g, protein_g),
         carbs_g     = COALESCE(@carbs_g, carbs_g),
         fat_g       = COALESCE(@fat_g, fat_g),
         food_id     = COALESCE(@food_id, food_id)
       WHERE id = @id AND meal_id IN (SELECT id FROM meal WHERE user_id = @user_id)`,
    ).run({
      id: itemId,
      user_id: userId,
      display_name: patch.displayName ?? null,
      weight_g: patch.weightG ?? null,
      kcal: patch.kcal ?? null,
      protein_g: patch.proteinG ?? null,
      carbs_g: patch.carbsG ?? null,
      fat_g: patch.fatG ?? null,
      food_id: patch.foodId ?? null,
    });
  };

  const removeItem = (userId: number, itemId: number): number =>
    db
      .prepare(
        `DELETE FROM meal_item
         WHERE id = ? AND meal_id IN (SELECT id FROM meal WHERE user_id = ?)`,
      )
      .run(itemId, userId).changes;

  const removeMeal = (userId: number, mealId: number): number =>
    db.prepare('DELETE FROM meal WHERE user_id = ? AND id = ?').run(userId, mealId).changes;

  return {
    listByDate,
    findById,
    listItems,
    sumByDate,
    sumBySlot,
    create,
    addItem,
    updateItem,
    removeItem,
    removeMeal,
  };
}

export type MealRepo = ReturnType<typeof createMealRepo>;
