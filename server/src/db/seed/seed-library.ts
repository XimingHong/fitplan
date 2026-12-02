import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../connection.js';
import { FASTFOOD_CATEGORY_MAP, RECIPE_CATEGORY_MAP } from './categories.js';

/**
 * 种子数据：复合菜配方 / 快餐外卖 / 别名 / 烹饪方式词表
 *
 * 数据文件在 server/src/db/seed/data/ 下，来源见 §4.2。
 */

const here = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(here, 'data');

/** 补充常量（CFCT 缺失的牛肉类与调味品类） */
export interface SupplementSeed {
  name: string;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  category: string;
  source: string;
  verified: number;
}

export interface SeedReport {
  supplements: number;
  recipes: number;
  fastfood: number;
  aliases: number;
  cookingMethods: number;
  foodRowsCreated: number;
  deadLinks: string[];
}

/** 复合菜配方（49 道） */
interface RecipeSeed {
  name: string;
  aliases: string[];
  category: 'dish' | 'staple' | 'soup';
  yieldRatio: number;
  ingredients: Array<{ name: string; grams: number }>;
  oilGrams: number;
  seasonings: Array<{ name: string; grams: number }>;
  note?: string;
  computed: { kcal: number; protein: number; carbs: number; fat: number };
}

/** 快餐外卖（30 道） */
interface FastFoodSeed {
  name: string;
  aliases: string[];
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  gramsPerServing: number;
  source: string;
  note?: string;
}

/** 动作库（100 个） */
export interface ExerciseSeedRow {
  name: string;
  nameEn: string | null;
  part: string;
  subPart: string | null;
  equipment: string;
  difficulty: string;
  pattern: string;
  sets: number;
  reps: string;
  restSec: number;
  tempo: string | null;
  keyPoints: string[];
  mistakes: string[];
  unilateral: boolean;
  alternatives: string[];
}

async function readJson<T>(file: string): Promise<T> {
  const text = await readFile(join(DATA_DIR, file), 'utf-8');
  return JSON.parse(text) as T;
}

/** 导入种子数据 */
export async function seedLibrary(db: Db): Promise<SeedReport> {
  const [recipes, fastfood, aliases, cooking, exercises, supplements] = await Promise.all([
    readJson<RecipeSeed[]>('recipes.json'),
    readJson<FastFoodSeed[]>('fastfood.json'),
    readJson<string[][]>('aliases.json'),
    readJson<Array<{ zh: string; key: string; strip: boolean }>>('cooking-methods.json'),
    readJson<ExerciseSeedRow[]>('exercises.json'),
    readJson<SupplementSeed[]>('supplements.json'),
  ]);

  const report: SeedReport = {
    supplements: 0,
    recipes: 0,
    fastfood: 0,
    aliases: 0,
    cookingMethods: cooking.length,
    foodRowsCreated: 0,
    deadLinks: [],
  };

  const upsertFood = db.prepare(`
    INSERT INTO food (
      user_id, name, category, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg,
      edible_ratio, source, estimated, verified, created_at, updated_at
    ) VALUES (
      NULL, @name, @category, @kcal, @protein_g, @carbs_g, @fat_g, NULL, NULL,
      1.0, @source, 0, 1, datetime('now','localtime'), datetime('now','localtime')
    )
    ON CONFLICT(name) WHERE user_id IS NULL
    DO UPDATE SET
      category = excluded.category,
      kcal = excluded.kcal,
      protein_g = excluded.protein_g,
      carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g,
      source = excluded.source,
      updated_at = datetime('now','localtime')
  `);

  const findFoodId = db.prepare('SELECT id FROM food WHERE user_id IS NULL AND name = ?');

  const insertRecipe = db.prepare(`
    INSERT INTO recipe (name, category, yield_ratio, oil_grams, note)
    VALUES (@name, @category, @yield_ratio, @oil_grams, @note)
    ON CONFLICT(name) DO UPDATE SET
      category = excluded.category,
      yield_ratio = excluded.yield_ratio,
      oil_grams = excluded.oil_grams,
      note = excluded.note
  `);

  const findRecipeId = db.prepare('SELECT id FROM recipe WHERE name = ?');

  const insertIngredient = db.prepare(`
    INSERT INTO recipe_ingredient (recipe_id, food_id, grams, role)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(recipe_id, food_id, role) DO UPDATE SET grams = excluded.grams
  `);

  // ⚠️ 补充常量用 DO NOTHING —— CFCT 里已有的同名条目数据更准，不能被覆盖
  //    （例如"淀粉（小麦）"两边都有，CFCT 的实测值优先）
  const insertSupplement = db.prepare(`
    INSERT INTO food (
      user_id, name, category, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg,
      edible_ratio, source, estimated, verified, created_at, updated_at
    ) VALUES (
      NULL, @name, @category, @kcal, @protein_g, @carbs_g, @fat_g, NULL, NULL,
      1.0, 'cfct', 1, @verified, datetime('now','localtime'), datetime('now','localtime')
    )
    ON CONFLICT(name) WHERE user_id IS NULL DO NOTHING
  `);

  const insertAlias = db.prepare(`
    INSERT INTO food_alias (food_id, alias, source, status)
    VALUES (?, ?, ?, 'active')
    ON CONFLICT(food_id, alias) DO UPDATE SET source = excluded.source
  `);

  const insertExercise = db.prepare(`
    INSERT INTO exercise (
      name, name_en, part, sub_part, equipment, difficulty, pattern,
      sets, reps, rest_sec, tempo, key_points, mistakes, unilateral, alternatives
    ) VALUES (
      @name, @name_en, @part, @sub_part, @equipment, @difficulty, @pattern,
      @sets, @reps, @rest_sec, @tempo, @key_points, @mistakes, @unilateral, @alternatives
    )
    ON CONFLICT(name) DO UPDATE SET
      name_en = excluded.name_en,
      part = excluded.part,
      sub_part = excluded.sub_part,
      equipment = excluded.equipment,
      difficulty = excluded.difficulty,
      pattern = excluded.pattern,
      sets = excluded.sets,
      reps = excluded.reps,
      rest_sec = excluded.rest_sec,
      tempo = excluded.tempo,
      key_points = excluded.key_points,
      mistakes = excluded.mistakes,
      unilateral = excluded.unilateral,
      alternatives = excluded.alternatives
  `);

  const run = db.transaction(() => {
    // ===== 补充常量（牛肉类 + 调味品类，CFCT 里缺失）=====
    for (const sp of supplements) {
      insertSupplement.run({
        name: sp.name,
        category: sp.category,
        kcal: sp.kcal,
        protein_g: sp.proteinG,
        carbs_g: sp.carbsG,
        fat_g: sp.fatG,
        verified: sp.verified,
      });
      report.supplements++;
    }

    // ===== 复合菜配方 =====
    for (const r of recipes) {
      const category = RECIPE_CATEGORY_MAP[r.category] ?? 'other';
      upsertFood.run({
        name: r.name,
        category,
        kcal: r.computed.kcal,
        protein_g: r.computed.protein,
        carbs_g: r.computed.carbs,
        fat_g: r.computed.fat,
        source: 'recipe',
      });
      report.foodRowsCreated++;

      insertRecipe.run({
        name: r.name,
        category: r.category,
        yield_ratio: r.yieldRatio,
        oil_grams: r.oilGrams,
        note: r.note ?? null,
      });
      const recipeId = (findRecipeId.get(r.name) as { id: number } | undefined)?.id;
      if (recipeId === undefined) continue;

      for (const ing of [...r.ingredients, ...r.seasonings]) {
        // ⚠️ grams<=0 的原料没有意义，跳过（否则触发 CHECK 约束失败，整批导入中断）
        if (!(ing.grams > 0)) continue;
        const foodId = (findFoodId.get(ing.name) as { id: number } | undefined)?.id;
        if (foodId === undefined) {
          // 原料在 CFCT 里找不到 → 记为死链（不阻断导入）
          report.deadLinks.push(`${r.name} → ${ing.name}`);
          continue;
        }
        const isSeasoning = r.seasonings.some((s) => s.name === ing.name && s.grams === ing.grams);
        insertIngredient.run(recipeId, foodId, ing.grams, isSeasoning ? 'seasoning' : 'ingredient');
      }

      // 配方自身的别名
      const foodId = (findFoodId.get(r.name) as { id: number } | undefined)?.id;
      if (foodId !== undefined) {
        for (const alias of r.aliases) insertAlias.run(foodId, alias, 'builtin');
      }
      report.recipes++;
    }

    // ===== 快餐外卖 =====
    for (const f of fastfood) {
      // 分类：按名称关键字粗分（快餐表本身没有 category 字段）
      const category = guessFastFoodCategory(f.name);
      upsertFood.run({
        name: f.name,
        category,
        kcal: f.kcal,
        protein_g: f.protein,
        carbs_g: f.carbs,
        fat_g: f.fat,
        source: 'fastfood',
      });
      report.foodRowsCreated++;

      const foodId = (findFoodId.get(f.name) as { id: number } | undefined)?.id;
      if (foodId !== undefined) {
        for (const alias of f.aliases) insertAlias.run(foodId, alias, 'builtin');
      }
      report.fastfood++;
    }

    // ===== 别名映射（338 条：别名 → 规范名）=====
    for (const pair of aliases) {
      const alias = pair[0];
      const canonical = pair[1];
      if (!alias || !canonical) continue;
      const foodId = (findFoodId.get(canonical) as { id: number } | undefined)?.id;
      if (foodId === undefined) {
        report.deadLinks.push(`别名 ${alias} → ${canonical}`);
        continue;
      }
      insertAlias.run(foodId, alias, 'builtin');
      report.aliases++;
    }

    // ===== 动作库 =====
    for (const e of exercises) {
      insertExercise.run({
        name: e.name,
        name_en: e.nameEn,
        part: e.part,
        sub_part: e.subPart,
        equipment: e.equipment,
        difficulty: e.difficulty,
        pattern: e.pattern,
        sets: e.sets,
        reps: e.reps,
        rest_sec: e.restSec,
        tempo: e.tempo,
        key_points: JSON.stringify(e.keyPoints),
        mistakes: JSON.stringify(e.mistakes),
        unilateral: e.unilateral ? 1 : 0,
        alternatives: JSON.stringify(e.alternatives),
      });
    }
  });

  run();

  return report;
}

/** 按名称猜快餐的分类 */
function guessFastFoodCategory(name: string): string {
  if (/汉堡|巨无霸|吉吉/.test(name)) return 'protein';
  if (/披萨/.test(name)) return 'carb';
  if (/炸鸡|鸡米花|鸡翅|天妇罗/.test(name)) return 'protein';
  if (/薯条/.test(name)) return 'carb';
  if (/奶茶|可乐|咖啡|豆浆|美式|拿铁/.test(name)) return 'other';
  if (/意面/.test(name)) return 'carb';
  return 'carb';
}

export { FASTFOOD_CATEGORY_MAP };
