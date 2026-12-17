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
import { registerAdviceRoutes } from './advice.js';
import { registerWorkoutRoutes } from './workouts.js';
import { registerAuthRoutes } from './auth.js';
import { registerPreferenceRoutes } from './preferences.js';
import { createWorkoutService } from '../service/workoutService.js';
import { createPreferenceService } from '../service/preferenceService.js';
import { createLlmProvider } from '../providers/llm.js';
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

  // ⚠️ 必须在 planService 之前 —— 后者要通过闭包读用户的避让约束
  const preferenceService = createPreferenceService({ repo: repos.preference });

  const planService = createPlanService({
    db: app.getDecorator('db'),
    exerciseRepo: repos.exercise,
    // ⚠️ 运动损伤避让：生成计划时读当前用户的约束
    getConstraints: (userId: number) => preferenceService.getConstraints(userId),
    // 生成时记下损伤快照（用于判断计划是否过期）
    getLatestConditionAt: (userId: number) => preferenceService.latestConditionAt(userId),
    // 锻炼偏好 → 计划生成时真的生效（难度/组数/部位配额/热身）
    getPreference: (userId: number) => preferenceService.getPreference(userId),
    planRepo: repos.plan,
  });

  // 文本 provider（未配置 key 也能启动，只是调用时会报错）
  const llmProvider = createLlmProvider(env);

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

  await registerAuthRoutes(app, { authService: app.getDecorator('authService') });
  await registerPreferenceRoutes(app, { preferenceService });
  await registerProfileRoutes(app, { profileService, weightService });
  await registerAdviceRoutes(app, { adviceService });
  await registerPlanRoutes(app, { planService, repos, profileService, preferenceService });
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
