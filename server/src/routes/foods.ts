import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { Repos } from '../db/context.js';

/**
 * 食物库路由（手动录入路径用）
 */

export async function registerFoodRoutes(
  app: FastifyInstance,
  deps: { repos: Repos },
): Promise<void> {
  const { repos } = deps;

  /** 搜索食物 */
  app.get('/api/foods', async (request) => {
    const ownerId = requireOwnerId(request);
    const q = request.query as { q?: string; limit?: string };
    const query = (q.q ?? '').trim();
    if (query.length === 0) return ok({ items: [], hasMore: false });

    const limit = Math.min(100, Number.parseInt(q.limit ?? '30', 10) || 30);
    const rows = repos.food.search(ownerId, query, limit);

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        kcal: r.kcal,
        proteinG: r.protein_g,
        carbsG: r.carbs_g,
        fatG: r.fat_g,
        edibleRatio: r.edible_ratio,
        source: r.source,
        estimated: r.estimated === 1,
        aliases: JSON.parse(r.aliases ?? '[]') as string[],
        isUserDefined: r.is_user_defined === 1,
      })),
      hasMore: rows.length >= limit,
    });
  });

  /** 单个食物 */
  app.get('/api/foods/:id', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const food = repos.food.findById(ownerId, params.id);
    if (!food) return ok(null);
    return ok({
      id: food.id,
      name: food.name,
      category: food.category,
      kcal: food.kcal,
      proteinG: food.protein_g,
      carbsG: food.carbs_g,
      fatG: food.fat_g,
      edibleRatio: food.edible_ratio,
      source: food.source,
      units: repos.food.listUnits(ownerId, food.id).map((u) => ({
        unitName: u.unit_name,
        grams: u.grams,
        isDefault: u.is_default === 1,
      })),
    });
  });

  /** 最近吃过（手动录入的快捷区） */
  app.get('/api/foods/recent', async (request) => {
    const ownerId = requireOwnerId(request);
    const limit = Math.min(
      50,
      Number.parseInt((request.query as { limit?: string }).limit ?? '20', 10) || 20,
    );
    const items = repos.food.recentFoods(ownerId, limit);
    return ok({ items });
  });
}
