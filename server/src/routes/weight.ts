import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { Repos } from '../db/context.js';
import type { WeightService } from '../service/weightService.js';
import type { ProfileService } from '../service/profileService.js';
import { dateSchema } from './schemas.js';

/**
 * 体重路由
 *
 * ⚠️ 写入只有 PUT /api/weight 一条路（体重的唯一写入口，§10.3.1 规则二）
 */

const recordBody = z.object({
  date: dateSchema.optional(),
  weightKg: z.number().positive().max(500),
  bodyFatPct: z.number().min(1).max(70).nullish(),
  note: z.string().max(200).nullish(),
});

export async function registerWeightRoutes(
  app: FastifyInstance,
  deps: {
    repos: Repos;
    weightService: WeightService;
    profileService: ProfileService;
  },
): Promise<void> {
  const { repos, weightService, profileService } = deps;

  /** 体重趋势 */
  app.get('/api/weight', async (request) => {
    const ownerId = requireOwnerId(request);
    const q = request.query as { from?: string; to?: string };
    const from = q.from ?? '1970-01-01';
    const to = q.to ?? '2999-12-31';
    dateSchema.parse(from);
    dateSchema.parse(to);

    const rows = repos.weight.listRange(ownerId, from, to);
    return ok({
      items: rows.map((r) => ({
        date: r.log_date,
        weightKg: r.weight_kg,
        bodyFatPct: r.body_fat_pct,
        note: r.note,
      })),
    });
  });

  /** 记录体重（唯一写入口） */
  app.put('/api/weight', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = recordBody.parse(request.body);
    weightService.record(ownerId, {
      ...(body.date ? { date: body.date } : {}),
      weightKg: body.weightKg,
      bodyFatPct: body.bodyFatPct ?? null,
      note: body.note ?? null,
    });
    return reply.send(ok(profileService.get(ownerId).targets));
  });

  /** 删除某天的体重 */
  app.delete('/api/weight/:date', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ date: dateSchema }).parse(request.params);
    weightService.remove(ownerId, params.date);
    return ok({ deleted: true });
  });
}
