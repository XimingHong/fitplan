import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, AppError } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import { INJURY_DISCLAIMER } from '@fit/shared';
import type { PreferenceService } from '../service/preferenceService.js';
import type { Repos } from '../db/context.js';
import type { PlanService } from '../service/planService.js';
import type { ProfileService } from '../service/profileService.js';

/**
 * 计划路由：训练计划 / 饮食计划 / 目标
 */

const generateBody = z.object({
  trainingFreq: z.number().int().min(2).max(6),
  equipment: z.enum(['home', 'gym']),
  focus: z.enum(['general', 'strength', 'hypertrophy', 'fatloss']),
  /** 重新生成会替换当前计划 */
  regenerate: z.boolean().default(true),
});

export async function registerPlanRoutes(
  app: FastifyInstance,
  deps: {
    planService: PlanService;
    repos: Repos;
    profileService: ProfileService;
    /** 用于按当前损伤实时重算安全提示 */
    preferenceService?: PreferenceService;
  },
): Promise<void> {
  const { planService, repos, profileService, preferenceService } = deps;

  /** 目标（BMI/BMR/TDEE/热量/宏量） */
  app.get('/api/plan/targets', async (request) => {
    const ownerId = requireOwnerId(request);
    const view = profileService.get(ownerId);
    return ok(view.targets);
  });

  /** 训练计划（读当前 active 计划） */
  app.get('/api/plan/training', async (request) => {
    const ownerId = requireOwnerId(request);
    const plan = repos.plan.findActive(ownerId);
    if (!plan) return ok(null);

    const days = repos.plan.listDays(ownerId, plan.id).map((day) => ({
      // ⚠️ 带上 dayId —— 前端改/删/加动作时要拿它定位"那一天"
      dayId: day.id,
      dayIndex: day.day_index,
      name: day.name,
      focusParts: JSON.parse(day.focus_parts) as string[],
      positionNote: day.position_note,
      // ⚠️ 因运动损伤被跳过的动作（生成时快照）
      skipped: parseJsonArray(day.skipped_json) as Array<{
        name: string;
        reason: string;
        role: string;
      }>,
      // 这一天的说明（如"因运动损伤调整为通用训练"）
      dayNote: day.day_note,
      // 非空 = 休息日及原因
      restReason: day.rest_reason,
      exercises: repos.plan.listDayExercises(ownerId, day.id).map((e) => ({
        id: e.id,
        exerciseId: e.exercise_id,
        name: e.exercise_name ?? '',
        part: e.exercise_part,
        pattern: e.exercise_pattern,
        equipment: e.exercise_equipment,
        difficulty: e.exercise_difficulty,
        position: e.position,
        sets: e.sets,
        reps: e.reps,
        restSec: e.rest_sec,
        weightKg: e.weight_kg,
        keyPoints: e.key_points,
        isCustom: e.is_custom === 1,
      })),
    }));

    // ⚠️ 安全提示按【当前】的损伤实时重算 ——
    //    用户后来加了伤，提示要立刻跟着变（不用等重新生成计划）
    const constraints = preferenceService?.getConstraints(ownerId) ?? [];
    const safetyNotes = constraints.map((c) => {
      // ⚠️ 跨天去重 —— 同一个动作可能在多个训练日被跳过（例：full_body 的两天都有腿日），
      //    直接累加会把"避开 1 个动作"报成"避开 2 个"
      const names = new Set<string>();
      for (const d of days) {
        for (const sk of d.skipped) {
          if (sk.reason === c.label) names.add(sk.name);
        }
      }
      const skippedCount = names.size;
      return {
        key: c.key,
        label: c.label,
        guidance: c.guidance,
        alternatives: c.alternatives,
        skippedCount,
      };
    });

    // ⚠️ 计划是不是在用户【添加损伤之前】生成的？
    //    那样的话 days 里还留着不安全的动作 —— 只提示"避开 N 个动作"不够，
    //    必须让用户知道该重新生成。
    //
    //    ⚠️ 用【生成时的快照】比对，而不是比"创建时间先后"——
    //    秒级时间戳分不清同一秒内的两个事件，会把刚按新损伤生成的计划误判为过期。
    const latestConditionAt = preferenceService?.latestConditionAt(ownerId) ?? null;
    const snapshot = plan.conditions_snapshot ?? null;
    const stale = latestConditionAt !== null && latestConditionAt !== snapshot;

    return ok({
      id: plan.id,
      name: plan.name,
      splitType: plan.split_type,
      freqPerWeek: plan.freq_per_week,
      equipment: plan.equipment,
      focus: plan.focus,
      notes: plan.notes,
      days,
      safetyNotes,
      stale,
      staleMessage: stale
        ? '这份计划是在你填写运动损伤之前生成的，里面可能还有不适合你的动作，建议重新生成。'
        : null,
      disclaimer: INJURY_DISCLAIMER,
    });
  });

  /** 生成训练计划 */
  app.post('/api/plan/training', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = generateBody.parse(request.body);

    const profile = profileService.get(ownerId);
    // 训练天数：从最早的体重记录推算（没有记录 = 新手）
    const earliest = repos.weight.findEarliest(ownerId);
    const trainingDays = earliest
      ? Math.floor((Date.now() - new Date(`${earliest.log_date}T00:00:00`).getTime()) / 86_400_000)
      : null;

    const plan = planService.generateTraining({
      userId: ownerId,
      trainingFreq: body.trainingFreq,
      equipment: body.equipment,
      focus: body.focus,
      trainingDays,
      weightKg: profile.profile.weightKg,
    });

    // 训练计划变了 → 训练消耗变了 → 目标要重算
    profileService.recompute(ownerId);

    return reply.send(ok(plan));
  });

  /** 饮食计划（读当日已生成的；没有就现场算） */
  // ===== 用户手动编辑训练计划 =====

  /**
   * 改某一天里的某个动作
   *
   * ⚠️ 支持换动作（传 exerciseId）—— 换的动作必须真实存在。
   *    改完不动 TDEE —— 组数/次数变了，热身时长和训练消耗会变，
   *    但用户手动改的意图优先，节奏不该被算法改回去。
   */
  app.patch('/api/plan/training/:dayId/exercises/:exerciseId', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({
        dayId: z.coerce.number().int().positive(),
        exerciseId: z.coerce.number().int().positive(),
      })
      .parse(request.params);
    const body = z
      .object({
        /** 换动作：目标动作 id */
        exerciseId: z.number().int().positive().optional(),
        sets: z.number().int().min(1).max(10).optional(),
        reps: z.string().min(1).max(20).optional(),
        restSec: z.number().int().min(0).max(600).optional(),
        weightKg: z.number().min(0).max(500).nullish(),
      })
      .parse(request.body);

    // 换动作时先确认新动作存在
    if (body.exerciseId !== undefined) {
      if (!repos.exercise.findById(body.exerciseId)) {
        throw AppError.validation('要换成的动作不存在');
      }
    }

    // ⚠️ 局部变量不能叫 ok —— 会遮蔽导入的 ok() 响应包装函数
    const updated = repos.plan.updateDayExercise(ownerId, params.dayId, params.exerciseId, {
      ...(body.exerciseId !== undefined ? { exerciseId: body.exerciseId } : {}),
      ...(body.sets !== undefined ? { sets: body.sets } : {}),
      ...(body.reps !== undefined ? { reps: body.reps } : {}),
      ...(body.restSec !== undefined ? { restSec: body.restSec } : {}),
      ...(body.weightKg !== undefined ? { weightKg: body.weightKg } : {}),
    });
    if (!updated) throw AppError.notFound('这个动作不在你当前的训练计划里');

    return ok({ updated: true });
  });

  /** 从某一天里删掉一个动作 */
  app.delete('/api/plan/training/:dayId/exercises/:exerciseId', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({
        dayId: z.coerce.number().int().positive(),
        exerciseId: z.coerce.number().int().positive(),
      })
      .parse(request.params);
    const removed = repos.plan.removeDayExercise(ownerId, params.dayId, params.exerciseId);
    if (!removed) throw AppError.notFound('这个动作不在你当前的训练计划里');
    return ok({ removed: true });
  });

  /** 给某一天添加一个动作 */
  app.post('/api/plan/training/:dayId/exercises', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ dayId: z.coerce.number().int().positive() }).parse(request.params);
    const body = z
      .object({
        exerciseId: z.number().int().positive(),
        position: z.number().int().min(0).optional(),
        sets: z.number().int().min(1).max(10).default(3),
        reps: z.string().min(1).max(20).default('8-12'),
        restSec: z.number().int().min(0).max(600).default(90),
      })
      .parse(request.body);

    // 确认这天属于当前用户（子表的归属靠父表链推导）
    const plan = repos.plan.findActive(ownerId);
    if (!plan) throw AppError.notFound('还没有训练计划');
    const days = repos.plan.listDays(ownerId, plan.id);
    if (!days.some((d) => d.id === params.dayId)) {
      throw AppError.notFound('训练日不存在');
    }

    const ex = repos.exercise.findById(body.exerciseId);
    if (!ex) throw AppError.validation('动作不存在');

    const current = repos.plan.listDayExercises(ownerId, params.dayId);
    const position = body.position ?? current.length;

    repos.plan.addDayExercise(params.dayId, {
      exerciseId: body.exerciseId,
      position,
      sets: body.sets,
      reps: body.reps,
      restSec: body.restSec,
      weightKg: null,
      keyPoints: parseKeyPoints(ex.key_points),
      isCustom: true, // 用户自己加的 → 标成 custom，重新生成计划时会被覆盖
    });

    return reply.status(201).send(ok({ added: true }));
  });

  /** 换动作的候选：同部位 + 同 pattern 的其他动作 */
  app.get('/api/plan/training/:dayId/exercises/:exerciseId/alternatives', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z
      .object({
        dayId: z.coerce.number().int().positive(),
        exerciseId: z.coerce.number().int().positive(),
      })
      .parse(request.params);

    const current = repos.plan
      .listDayExercises(ownerId, params.dayId)
      .find((e) => e.id === params.exerciseId);
    if (!current) throw AppError.notFound('这个动作不在你当前的训练计划里');

    // ⚠️ 同部位 + 同模式优先（换动作不能改变训练日的重点）
    //    器械允许的候选也带上（家里没杠铃的可以换哑铃版）
    const part = current.exercise_part;
    const items = repos.exercise
      .search(part ? { part, limit: 60 } : { limit: 60 })
      .filter((e) => e.id !== current.exercise_id)
      .map((e) => ({
        id: e.id,
        name: e.name,
        part: e.part,
        pattern: e.pattern,
        equipment: e.equipment,
        difficulty: e.difficulty,
        // 同部位同模式 = 最合适的替换
        best: e.pattern === current.exercise_pattern,
      }))
      .sort((a, b) => Number(b.best) - Number(a.best) || a.name.localeCompare(b.name));

    return ok({ items });
  });

  app.get('/api/plan/diet', async (request) => {
    const ownerId = requireOwnerId(request);
    const view = profileService.get(ownerId);
    const targets = view.targets;
    if (!targets.targetKcal || !targets.targetProteinG) {
      throw AppError.validation('尚未生成目标，无法计算饮食计划');
    }
    return ok({
      targetKcal: targets.targetKcal,
      targetProteinG: targets.targetProteinG,
      targetCarbsG: targets.targetCarbsG,
      targetFatG: targets.targetFatG,
    });
  });

  /** 动作库查询（计划编辑器用） */
  app.get('/api/exercises', async (request) => {
    const q = request.query as { part?: string; equipment?: string; q?: string; limit?: string };
    const limit = Math.min(200, Number.parseInt(q.limit ?? '50', 10) || 50);
    const items = repos.exercise.search({
      ...(q.part ? { part: q.part } : {}),
      ...(q.equipment ? { equipment: q.equipment } : {}),
      ...(q.q ? { q: q.q } : {}),
      limit,
    });
    return ok({
      items: items.map((e) => ({
        id: e.id,
        name: e.name,
        nameEn: e.name_en,
        part: e.part,
        subPart: e.sub_part,
        equipment: e.equipment,
        difficulty: e.difficulty,
        pattern: e.pattern,
        sets: e.sets,
        reps: e.reps,
        restSec: e.rest_sec,
        keyPoints: JSON.parse(e.key_points) as string[],
        mistakes: JSON.parse(e.mistakes) as string[],
        unilateral: e.unilateral === 1,
        alternatives: JSON.parse(e.alternatives) as string[],
      })),
    });
  });
}

/** 解析 JSON 数组字段（脏数据时返回空数组） */
function parseJsonArray(raw: string | null): unknown[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 动作要领（DB 里是 JSON 文本） */
function parseKeyPoints(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const items = parsed.filter((x): x is string => typeof x === 'string');
      return items.length > 0 ? items.join('；') : null;
    }
  } catch {
    // 脏数据就当没有
  }
  return null;
}
