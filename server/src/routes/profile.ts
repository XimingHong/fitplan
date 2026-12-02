import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { ProfileService } from '../service/profileService.js';
import type { WeightService } from '../service/weightService.js';

/**
 * 档案路由
 *
 * ⚠️ ownerId 一律从 request.ownerId 取，路由参数里【没有】userId。
 */

const profileBody = z.object({
  sex: z.enum(['male', 'female']),
  age: z.number().int().min(10).max(100),
  heightCm: z.number().min(100).max(250),
  weightKg: z.number().min(10).max(300),
  targetWeightKg: z.number().min(10).max(300).nullish(),
  activityLevel: z.enum(['sedentary', 'light', 'moderate', 'high', 'athlete']),
  goal: z.enum(['cut', 'maintain', 'bulk']),
  trainingFreq: z.number().int().min(0).max(7),
  equipment: z.enum(['home', 'gym']),
  bmiStandard: z.enum(['cn', 'who']).default('cn'),
  // ⚠️ focus 不在这里 —— 它是【训练计划】的属性（training_plan.focus），
  //    用户在生成训练计划时选，不存在档案表里
});

export async function registerProfileRoutes(
  app: FastifyInstance,
  deps: { profileService: ProfileService; weightService: WeightService },
): Promise<void> {
  const { profileService, weightService } = deps;

  /** 读取档案 + 目标 */
  app.get('/api/profile', async (request) => {
    const ownerId = requireOwnerId(request);
    return ok(profileService.get(ownerId));
  });

  /**
   * 保存档案（会触发重算）
   *
   * ⚠️ 路由层负责编排"建档 / 更新"与"记录体重"：
   *    体重只能由 weightService.record() 写（§10.3.1 规则八），
   *    但 weightService 又依赖 profileService.recompute → service 之间会循环依赖。
   *    由路由层编排是最简单且不产生循环的做法。
   */
  app.put('/api/profile', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = profileBody.parse(request.body);
    const { weightKg, ...rest } = body;
    const fields = { ...rest, targetWeightKg: body.targetWeightKg ?? null };

    if (!profileService.exists(ownerId)) {
      // 首次建档
      profileService.create(ownerId, { ...fields, weightKg });
      weightService.record(ownerId, { weightKg });
    } else {
      // 更新档案（体重单独处理）
      profileService.update(ownerId, fields);
      const current = profileService.get(ownerId);
      if (current.profile.weightKg !== weightKg) {
        weightService.record(ownerId, { weightKg });
      }
    }

    return reply.send(ok(profileService.get(ownerId)));
  });
}
