import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, AppError } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { Repos } from '../db/context.js';
import { dateSchema, mealSlotSchema } from './schemas.js';

/**
 * 餐次路由（读 + 写）
 */

const itemSchema = z.object({
  foodId: z.number().int().positive().nullish(),
  displayName: z.string().min(1).max(60),
  weightG: z.number().positive().max(3000),
  kcal: z.number().min(0).max(3000),
  proteinG: z.number().min(0).max(300),
  carbsG: z.number().min(0).max(500),
  fatG: z.number().min(0).max(300),
  estimated: z.boolean().default(false),
  matchScore: z.number().min(0).max(1).nullish(),
  llmKcal: z.number().min(0).max(3000).nullish(),
  llmProteinG: z.number().min(0).max(300).nullish(),
  llmCarbsG: z.number().min(0).max(500).nullish(),
  llmFatG: z.number().min(0).max(300).nullish(),
  confidence: z.number().min(0).max(1).nullish(),
});

const createMealBody = z.object({
  date: dateSchema,
  slot: mealSlotSchema,
  name: z.string().max(40).default(''),
  photoPath: z.string().max(300).nullish(),
  source: z.enum(['manual', 'photo', 'text', 'plan']).default('manual'),
  note: z.string().max(500).nullish(),
  items: z.array(itemSchema).min(1).max(50),
});

export async function registerMealRoutes(
  app: FastifyInstance,
  deps: { repos: Repos },
): Promise<void> {
  const { repos } = deps;

  /** 某天的餐次列表（含条目） */
  app.get('/api/meals', async (request) => {
    const ownerId = requireOwnerId(request);
    const q = request.query as { date?: string };
    const date = q.date ?? new Date().toISOString().slice(0, 10);
    dateSchema.parse(date);

    const meals = repos.meal.listByDate(ownerId, date).map((m) => ({
      id: m.id,
      date: m.meal_date,
      slot: m.slot,
      name: m.name,
      photoPath: m.photo_path,
      source: m.source,
      note: m.note,
      items: repos.meal.listItems(ownerId, m.id).map((i) => ({
        id: i.id,
        foodId: i.food_id,
        displayName: i.display_name,
        weightG: i.weight_g,
        kcal: i.kcal,
        proteinG: i.protein_g,
        carbsG: i.carbs_g,
        fatG: i.fat_g,
        estimated: i.estimated === 1,
        matchScore: i.match_score,
        confidence: i.confidence,
        position: i.position,
      })),
    }));

    return ok({ date, meals });
  });

  /** 某天的汇总 */
  app.get('/api/meals/summary', async (request) => {
    const ownerId = requireOwnerId(request);
    const q = request.query as { date?: string };
    const date = q.date ?? new Date().toISOString().slice(0, 10);
    dateSchema.parse(date);

    const sum = repos.meal.sumByDate(ownerId, date);
    const bySlot = repos.meal.sumBySlot(ownerId, date);
    const meals = repos.meal.listByDate(ownerId, date);

    return ok({
      date,
      kcal: Math.round(sum.kcal ?? 0),
      proteinG: Math.round((sum.protein_g ?? 0) * 10) / 10,
      carbsG: Math.round((sum.carbs_g ?? 0) * 10) / 10,
      fatG: Math.round((sum.fat_g ?? 0) * 10) / 10,
      bySlot: Object.fromEntries(bySlot.map((s) => [s.slot, Math.round(s.kcal)])),
      mealCount: meals.length,
    });
  });

  /** 单餐详情 */
  app.get('/api/meals/:id', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const meal = repos.meal.findById(ownerId, params.id);
    if (!meal) throw AppError.notFound('餐次不存在');
    return ok({
      id: meal.id,
      date: meal.meal_date,
      slot: meal.slot,
      name: meal.name,
      photoPath: meal.photo_path,
      source: meal.source,
      note: meal.note,
      items: repos.meal.listItems(ownerId, meal.id),
    });
  });

  /** 新增餐次 */
  app.post('/api/meals', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = createMealBody.parse(request.body);

    const mealId = repos.meal.create(ownerId, {
      mealDate: body.date,
      slot: body.slot,
      name: body.name,
      photoPath: body.photoPath ?? null,
      source: body.source,
      note: body.note ?? null,
    });

    body.items.forEach((item, index) => {
      repos.meal.addItem(mealId, {
        foodId: item.foodId ?? null,
        displayName: item.displayName,
        weightG: item.weightG,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbsG: item.carbsG,
        fatG: item.fatG,
        estimated: item.estimated,
        matchScore: item.matchScore ?? null,
        llmKcal: item.llmKcal ?? null,
        llmProteinG: item.llmProteinG ?? null,
        llmCarbsG: item.llmCarbsG ?? null,
        llmFatG: item.llmFatG ?? null,
        confidence: item.confidence ?? null,
        position: index,
      });
    });

    return reply.status(201).send(ok({ id: mealId }));
  });

  /**
   * 修改餐次内的某一条目（改克数/改菜名）
   *
   * ⚠️ 之前前端只能"删掉整餐再重建"来改克数 —— 后端明明有 updateItem 却没暴露路由。
   *    重建会丢 photo_path 和 created_at，不该这么绕。
   */
  app.patch('/api/meals/:mealId/items/:itemId', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({
        mealId: z.coerce.number().int().positive(),
        itemId: z.coerce.number().int().positive(),
      })
      .parse(request.params);
    const body = z
      .object({
        displayName: z.string().min(1).max(60).optional(),
        weightG: z.number().positive().max(3000).optional(),
        foodId: z.number().int().positive().nullish(),
      })
      .parse(request.body);

    // 先确认餐次归属（越权直接 404）
    const meal = repos.meal.findById(ownerId, params.mealId);
    if (!meal) throw AppError.notFound('餐次不存在');

    const before = repos.meal.listItems(ownerId, params.mealId).find((i) => i.id === params.itemId);
    if (!before) throw AppError.notFound('条目不存在');

    // 克数变了 → 营养四元组按比例重算（营养值 = 每100g × 克数）
    let patch: Parameters<typeof repos.meal.updateItem>[2] = {
      ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
      ...(body.foodId !== undefined ? { foodId: body.foodId } : {}),
    };
    if (body.weightG !== undefined && body.weightG !== before.weight_g) {
      const ratio = body.weightG / before.weight_g;
      patch = {
        ...patch,
        weightG: body.weightG,
        kcal: Math.round(before.kcal * ratio),
        proteinG: round1(before.protein_g * ratio),
        carbsG: round1(before.carbs_g * ratio),
        fatG: round1(before.fat_g * ratio),
      };
    }

    repos.meal.updateItem(ownerId, params.itemId, patch);
    const after = repos.meal.listItems(ownerId, params.mealId).find((i) => i.id === params.itemId);
    return ok(after ?? null);
  });

  /** 删除餐次 */
  app.delete('/api/meals/:id', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const changed = repos.meal.removeMeal(ownerId, params.id);
    if (changed === 0) throw AppError.notFound('餐次不存在');
    return ok({ deleted: true });
  });
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
