import { setDefaultResultOrder } from 'node:dns';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../connection.js';
import { CATEGORY_MAP, SUBCATEGORY_MAP } from './categories.js';
import { parseCFCT, SKIP_NO_KCAL, type CfctRow } from './parse-cfct.js';

/**
 * 导入《中国食物成分表》第 6 版（CFCT）到 food 表（§4.3）
 *
 * 特点：
 *   - 幂等：upsert，保留 food.id（历史 meal_item.food_id 不失效）
 *   - 缓存：下载的原始 JSON 存到 data/cfct-cache/，重复导入不重复下载
 *   - 可跳过：16 条 kcal 未测定的条目跳过并记日志
 */

/**
 * ⚠️ 强制 IPv4 优先
 *
 * raw.githubusercontent.com 在部分网络下 IPv6 路由不通（ConnectTimeout），
 * Node 的 fetch 不会像 curl 那样自动回退 IPv4 → 全部下载失败。
 */
setDefaultResultOrder('ipv4first');

const CFCT_BASE =
  'https://raw.githubusercontent.com/Sanotsu/china-food-composition-data/main' +
  '/json_data_v3_20260825_qwen38max_kimi_k3_fixed';

const GITHUB_API =
  'https://api.github.com/repos/Sanotsu/china-food-composition-data/contents' +
  '/json_data_v3_20260825_qwen38max_kimi_k3_fixed';

/**
 * 动态获取分类文件列表
 *
 * ⚠️ 不要硬编码文件名清单 —— 上游随时可能新增/重命名分类，
 *    硬编码会静默漏掉新分类（表现为"某些食物搜不到"）。
 */
async function listCategoryFiles(): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(GITHUB_API, {
      signal: controller.signal,
      headers: { 'User-Agent': 'fitplan-seed' },
    });
    if (!res.ok) throw new Error(`获取分类列表失败：HTTP ${res.status}`);
    const items = (await res.json()) as Array<{ name: string; type: string }>;
    return items
      .filter(
        (it) => it.type === 'file' && it.name.startsWith('merged_') && it.name.endsWith('.json'),
      )
      .map((it) => it.name.replace(/^merged_/, '').replace(/\.json$/, ''));
  } finally {
    clearTimeout(timer);
  }
}

/** 膳食纤维的能量系数（kcal/g）—— CFCT 的口径，实测确认 */
const FIBER_KCAL_PER_G = 2;

export interface ImportReport {
  downloaded: number;
  failedDownloads: Array<{ cat: string; message: string }>;
  inserted: number;
  updated: number;
  skipped: string[];
  categoryCounts: Record<string, number>;
  otherCount: number;
}

/** 从 GitHub 下载一个分类文件（带重试） */
async function downloadWithRetry(url: string, retries = 6): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  throw new Error(`下载失败：${url}（重试 ${retries} 次）`, { cause: lastError });
}

/** 下载全部分类并缓存 */
async function fetchAllCategories(cacheDir: string): Promise<{
  rows: CfctRow[];
  failed: Array<{ cat: string; message: string }>;
}> {
  await mkdir(cacheDir, { recursive: true });

  // ⚠️ 优先用随包发布的合并文件（cfct-all.json）
  //    —— 这样容器里种子完全离线可用，不用联网下载
  const bundled = join(cacheDir, 'cfct-all.json');
  if (existsSync(bundled)) {
    const rows = JSON.parse(await readFile(bundled, 'utf-8')) as CfctRow[];
    return { rows, failed: [] };
  }

  const all: CfctRow[] = [];
  const failed: Array<{ cat: string; message: string }> = [];
  const categoryFiles = await listCategoryFiles();

  for (const cat of categoryFiles) {
    const cached = join(cacheDir, `${cat}.json`);
    let text: string;

    if (existsSync(cached)) {
      text = await readFile(cached, 'utf-8');
    } else {
      const url = `${CFCT_BASE}/merged_${encodeURIComponent(cat)}.json`;
      try {
        text = await downloadWithRetry(url);
        await writeFile(cached, text, 'utf-8');
      } catch (err) {
        // ⚠️ 单个分类下载失败不应中断整批导入 —— 记下来继续
        failed.push({ cat, message: err instanceof Error ? err.message : String(err) });
        continue;
      }
    }

    try {
      const rows = JSON.parse(text) as CfctRow[];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          all.push({ ...row, _category: cat });
        }
      }
    } catch {
      // 空文件 / 损坏文件跳过（牛肉类是已知的空文件）
      continue;
    }
  }

  return { rows: all, failed };
}

/**
 * 从 CFCT 文件名反推一级类
 *
 * 文件名形如 `merged_乳类及其制品-液态乳.json` → 一级类是 `乳类及其制品`
 */
function primaryCategoryOf(fileCategory: string): string {
  const parts = fileCategory.split('-');
  // 一级类本身可能含 '-'？不会。取第一段
  return parts[0] ?? fileCategory;
}

/** 导入 CFCT */
export async function importCfct(db: Db, cacheDir: string): Promise<ImportReport> {
  const { rows, failed } = await fetchAllCategories(cacheDir);

  const report: ImportReport = {
    downloaded: rows.length,
    failedDownloads: failed,
    inserted: 0,
    updated: 0,
    skipped: [],
    categoryCounts: {},
    otherCount: 0,
  };

  const upsertFood = db.prepare(`
    INSERT INTO food (
      user_id, name, category, kcal, protein_g, carbs_g, fat_g, fiber_g, sodium_mg,
      edible_ratio, source, estimated, verified, created_at, updated_at
    ) VALUES (
      NULL, @name, @category, @kcal, @protein_g, @carbs_g, @fat_g, @fiber_g, @sodium_mg,
      @edible_ratio, 'cfct', @estimated, @verified, datetime('now','localtime'), datetime('now','localtime')
    )
    ON CONFLICT(name) WHERE user_id IS NULL
    DO UPDATE SET
      category = excluded.category,
      kcal = excluded.kcal,
      protein_g = excluded.protein_g,
      carbs_g = excluded.carbs_g,
      fat_g = excluded.fat_g,
      fiber_g = excluded.fiber_g,
      edible_ratio = excluded.edible_ratio,
      estimated = excluded.estimated,
      verified = excluded.verified,
      updated_at = datetime('now','localtime')
  `);

  const upsertSubcategory = db.prepare(`
    INSERT INTO food_subcategory (food_id, subcategory)
    VALUES (?, ?)
    ON CONFLICT(food_id, subcategory) DO NOTHING
  `);

  const findFoodId = db.prepare('SELECT id FROM food WHERE user_id IS NULL AND name = ?');
  const findExisting = db.prepare('SELECT id FROM food WHERE user_id IS NULL AND name = ?');

  const insertAll = db.transaction(() => {
    for (const row of rows) {
      const name = String(row.foodName ?? '').trim();
      if (!name) continue;

      const kcal = parseCFCT(row.energyKCal);
      // kcal 无法解析 → 跳过（显式白名单，避免变成 0 kcal 的食物）
      if (kcal.value === 0 && SKIP_NO_KCAL.has(name)) {
        report.skipped.push(name);
        continue;
      }

      const protein = parseCFCT(row.protein);
      const fat = parseCFCT(row.fat);
      const carb = parseCFCT(row.CHO);
      const fiber = parseCFCT(row.dietaryFiber);
      const edible = parseCFCT(row.edible);

      const fileCategory = typeof row._category === 'string' ? row._category : '';
      const primary = primaryCategoryOf(fileCategory);
      const category = CATEGORY_MAP[primary] ?? 'other';
      const subcategory = SUBCATEGORY_MAP[primary] ?? 'other';

      if (category === 'other') report.otherCount++;
      report.categoryCounts[category] = (report.categoryCounts[category] ?? 0) + 1;

      const estimated = kcal.estimated || protein.estimated || fat.estimated || carb.estimated;

      // 能量自洽校验（容差 max(3kcal, 6%)）
      //
      // ⚠️ CFCT 的能量口径（实测确认）：
      //     可消化碳水 4 kcal/g + 膳食纤维 2 kcal/g + 脂肪 9 kcal/g
      //   用"纤维 0 kcal"算只能过 82%，用 2 kcal/g 能过 95%。
      //   例：红果（干）4×4.3 + 4×(78.4−49.7) + 2×49.7 + 9×2.2 = 251.2 ≈ kcal 251 ✓
      const carbsNoFiber = Math.max(0, carb.value - fiber.value);
      const computed =
        protein.value * 4 + carbsNoFiber * 4 + fiber.value * FIBER_KCAL_PER_G + fat.value * 9;
      const tolerance = Math.max(3, kcal.value * 0.06);
      const verified = kcal.value > 0 && Math.abs(computed - kcal.value) <= tolerance ? 1 : 0;

      const existed = findExisting.get(name) as { id: number } | undefined;

      upsertFood.run({
        name,
        category,
        kcal: kcal.value,
        protein_g: protein.value,
        carbs_g: carb.value,
        fat_g: fat.value,
        fiber_g: fiber.value > 0 ? fiber.value : null,
        sodium_mg: null,
        // edible 未测定 → 1.0（保守假设全可食）；明确为 0 → 存 0（完全不可食）
        edible_ratio: edible.estimated ? 1.0 : Math.min(1, Math.max(0, edible.value / 100)),
        estimated: estimated ? 1 : 0,
        verified,
      });

      if (existed) {
        report.updated++;
      } else {
        report.inserted++;
      }

      const foodId = (findFoodId.get(name) as { id: number } | undefined)?.id;
      if (foodId !== undefined) upsertSubcategory.run(foodId, subcategory);
    }
  });

  insertAll();

  return report;
}
