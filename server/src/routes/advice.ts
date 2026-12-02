import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { AdviceService } from '../service/adviceService.js';

/**
 * 建议路由（§9）
 */

export async function registerAdviceRoutes(
  app: FastifyInstance,
  deps: { adviceService: AdviceService },
): Promise<void> {
  const { adviceService } = deps;

  /** 今日饮食建议 */
  app.get('/api/advice/today', async (request) => {
    const ownerId = requireOwnerId(request);
    const q = request.query as { isTrainingDay?: string };
    const isTrainingDay = q.isTrainingDay === 'true';

    const result = await adviceService.getToday(ownerId, isTrainingDay);
    return ok(result);
  });

  /** 手动触发重算（用户点了"换一批"） */
  app.post('/api/advice/refresh', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = z.object({ isTrainingDay: z.boolean().default(false) }).parse(request.body ?? {});
    const result = await adviceService.getToday(ownerId, body.isTrainingDay);
    return reply.send(ok(result));
  });
}
