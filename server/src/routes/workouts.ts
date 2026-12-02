import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, AppError } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { WorkoutService } from '../service/workoutService.js';
import type { ExerciseRepo, PlanRepo } from '../repository/exerciseRepo.js';
import { dateSchema } from './schemas.js';

/**
 * 训练打卡路由（§6.5）
 */

const setSchema = z.object({
  exerciseId: z.number().int().positive(),
  setIndex: z.number().int().min(0).max(20),
  repsDone: z.number().int().min(0).max(500),
  weightKg: z.number().min(0).max(1000),
  isCompleted: z.boolean().default(true),
});

export async function registerWorkoutRoutes(
  app: FastifyInstance,
  deps: { workoutService: WorkoutService; planRepo: PlanRepo; exerciseRepo: ExerciseRepo },
): Promise<void> {
  const { workoutService, exerciseRepo } = deps;

  /** 记录一次训练 */
  app.post('/api/workouts', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = z
      .object({
        date: dateSchema.optional(),
        planId: z.number().int().positive().nullish(),
        dayIndex: z.number().int().min(0).nullish(),
        completed: z.boolean().default(true),
        durationMin: z.number().int().min(0).max(600).nullish(),
        feel: z.string().max(50).nullish(),
        notes: z.string().max(500).nullish(),
        sets: z.array(setSchema).min(1).max(200),
      })
      .parse(request.body);

    const logId = workoutService.log({
      userId: ownerId,
      logDate: body.date ?? new Date().toISOString().slice(0, 10),
      planId: body.planId ?? null,
      dayIndex: body.dayIndex ?? null,
      completed: body.completed,
      durationMin: body.durationMin ?? null,
      feel: body.feel ?? null,
      notes: body.notes ?? null,
      sets: body.sets,
    });

    return reply.status(201).send(ok({ id: logId }));
  });

  /** 某动作的历史逐组数据 */
  app.get('/api/workouts/:exerciseId/sets', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({ exerciseId: z.coerce.number().int().positive() })
      .parse(request.params);
    const q = request.query as { limit?: string };
    const limit = Math.min(100, Number.parseInt(q.limit ?? '30', 10) || 30);
    const items = workoutService.history(ownerId, params.exerciseId, limit);
    return ok({ items });
  });

  /** 某动作的进阶建议 */
  app.get('/api/progression/:exerciseId', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({ exerciseId: z.coerce.number().int().positive() })
      .parse(request.params);
    const q = request.query as { repsMax?: string; repsMin?: string; sets?: string };

    // 部位从动作库取 —— 加重量幅度（上肢/下肢）取决于它
    const exercise = exerciseRepo.findById(params.exerciseId);
    if (!exercise) throw AppError.notFound('动作不存在');

    // 目标次数范围：没传就用动作库里的默认值
    const repsMax = Number.parseInt(q.repsMax ?? '12', 10) || 12;
    const repsMin = Number.parseInt(q.repsMin ?? '8', 10) || 8;
    const sets = Number.parseInt(q.sets ?? '3', 10) || 3;

    const advice = workoutService.progression(ownerId, params.exerciseId, {
      part: exercise.part,
      targetRepsMax: repsMax,
      targetRepsMin: repsMin,
      currentSets: sets,
    });

    return ok(advice);
  });
}
