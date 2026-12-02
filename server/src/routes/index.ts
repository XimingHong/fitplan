import type { FastifyInstance } from 'fastify';
import type { Env } from '../env.js';
import { AppError } from '../lib/errors.js';
import type { Repos } from '../db/context.js';
import { createProfileService } from '../service/profileService.js';
import { createWeightService } from '../service/weightService.js';
import { createPlanService } from '../service/planService.js';
import { registerProfileRoutes } from './profile.js';
import { registerPlanRoutes } from './plan.js';
import { registerFoodRoutes } from './foods.js';
import { registerMealRoutes } from './meals.js';
import { registerWeightRoutes } from './weight.js';
import { registerHealthRoutes } from './health.js';
import { registerRecognizeRoutes } from './recognize.js';
import { registerAdviceRoutes } from './advice.js';
import { registerWorkoutRoutes } from './workouts.js';
import { createWorkoutService } from '../service/workoutService.js';
import { createLlmProvider } from '../providers/llm.js';
import { createVisionProvider } from '../providers/vision.js';
import { createRecognizeService } from '../service/recognizeService.js';
import { createAdviceService } from '../service/adviceService.js';
import { createAdviceRepo } from '../repository/adviceRepo.js';

/**
 * 业务路由注册
 *
 * ⚠️ 所有路由的 ownerId 来自 request.ownerId（§10.3.1 规则一），
 *    路由签名里【不接受】 ownerId 参数。
 */
export async function routes(app: FastifyInstance): Promise<void> {
  const env = app.getDecorator<Env>('env');
  const repos = app.getDecorator<Repos>('repos');

  const profileService = createProfileService({
    profileRepo: repos.profile,
    weightRepo: repos.weight,
    planRepo: repos.plan,
  });

  const weightService = createWeightService({
    weightRepo: repos.weight,
    profileRepo: repos.profile,
    recompute: (userId: number) => profileService.recompute(userId),
  });

  const planService = createPlanService({
    exerciseRepo: repos.exercise,
    planRepo: repos.plan,
  });

  // 模型 provider（未配置 key 也能启动，只是调用时会报错）
  const llmProvider = createLlmProvider(env);
  const visionProvider = createVisionProvider(env);

  const recognizeService = createRecognizeService({
    foodRepo: repos.food,
    visionProvider,
    llmProvider,
  });

  const adviceService = createAdviceService({
    mealRepo: repos.meal,
    foodRepo: repos.food,
    adviceRepo: createAdviceRepo(app.getDecorator('db')),
    llmProvider,
    source: env.ADVICE_SOURCE,
    today: () => new Date().toISOString().slice(0, 10),
    getTargets: (userId: number) => {
      const view = profileService.get(userId);
      const t = view.targets;
      if (!t.targetKcal || !t.targetProteinG) {
        throw AppError.validation('尚未生成目标，无法给出建议');
      }
      return {
        goal: view.profile.goal,
        profile: {
          sex: view.profile.sex,
          age: view.profile.age,
          heightCm: view.profile.heightCm,
          weightKg: view.profile.weightKg,
          targetWeightKg: view.profile.targetWeightKg ?? view.profile.weightKg,
        },
        targetKcal: t.targetKcal,
        targetProteinG: t.targetProteinG,
        targetCarbsG: t.targetCarbsG ?? 0,
        targetFatG: t.targetFatG ?? 0,
      };
    },
  });

  await registerProfileRoutes(app, { profileService, weightService });
  await registerRecognizeRoutes(app, { recognizeService, env });
  await registerAdviceRoutes(app, { adviceService });
  await registerPlanRoutes(app, { planService, repos, profileService });
  await registerFoodRoutes(app, { repos });
  await registerMealRoutes(app, { repos });
  const workoutService = createWorkoutService({
    db: app.getDecorator('db'),
    planRepo: repos.plan,
  });

  await registerWeightRoutes(app, { repos, weightService, profileService });
  await registerWorkoutRoutes(app, {
    workoutService,
    planRepo: repos.plan,
    exerciseRepo: repos.exercise,
  });
  await registerHealthRoutes(app, { env, repos });
}

export { dateSchema, mealSlotSchema } from './schemas.js';
