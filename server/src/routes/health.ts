import type { FastifyInstance } from 'fastify';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { Env } from '../env.js';
import { hasLlm } from '../env.js';
import type { Repos } from '../db/context.js';

/**
 * 健康检查 / 配置自检
 *
 * 用途：前端"我的"页的"配置自检"按钮 —— 一眼看出哪些外部服务还没配 key。
 * ⚠️ 只回【是否配置】，绝不回 key 本身。
 */
export async function registerHealthRoutes(
  app: FastifyInstance,
  deps: { env: Env; repos: Repos },
): Promise<void> {
  const { env, repos } = deps;

  // ⚠️ auth: false —— 容器 HEALTHCHECK 不带 token
  app.get('/api/health', { config: { auth: false } }, async (request) => {
    const ownerId = requireOwnerId(request);

    const counts = {
      food: (repos.food.listGlobal(1) as unknown[]).length > 0 ? 'ok' : 'empty',
    };
    const exerciseCount = (repos.exercise.search({ limit: 1 }) as unknown[]).length;

    return ok({
      status: 'ok',
      env: env.NODE_ENV,
      services: {
        database: 'ok',
        llm: hasLlm(env) ? 'configured' : 'not_configured',
        adviceSource: env.ADVICE_SOURCE,
        foodLibrary: counts.food,
        exerciseLibrary: exerciseCount > 0 ? 'ok' : 'empty',
      },
      ownerId,
    });
  });
}
