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
