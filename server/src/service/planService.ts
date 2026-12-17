import {
  buildPlan,
  deriveMaxDifficulty,
  type AvoidConstraint,
  type PlanContext,
  type TrainingPlan,
} from '@fit/shared';
import type { ExerciseRepo, PlanRepo } from '../repository/exerciseRepo.js';
import type { Db } from '../db/connection.js';
import { partsToFavor, partsToReduce, type ExercisePreference } from '@fit/shared';
import { AppError } from '../lib/errors.js';

/**
 * 计划服务：训练计划 + 饮食计划（§6 / §7）
 *
 * ⚠️ 计划是【按需生成并落库】的 —— 生成一次存进 training_plan / diet_plan，
 *    用户之后可以手动改（改动作、改组数），下次重新生成时不会覆盖用户的改动
 *    （除非显式请求"重新生成"）。
 */

export interface PlanServiceDeps {
  exerciseRepo: ExerciseRepo;
  planRepo: PlanRepo;
  /** 用于把"落库整段"包进事务 */
  db: Db;
  /**
   * 取用户的锻炼偏好（生成计划时用它调整难度/组数/部位配额）
   */
  getPreference?: (userId: number) => ExercisePreference;
  /**
   * 取当前最新的损伤记录时间戳（生成计划时记进快照，用于判断计划是否过期）
   *
   * ⚠️ 不用"创建时间先后"比 —— 秒级时间戳分不清同一秒内的两个事件，
   *    那样会出现"明明刚按新损伤生成的计划却被标记为过期"。
   */
  getLatestConditionAt?: (userId: number) => string | null;
  /**
   * 取当前用户的运动损伤避让约束
   *
   * ⚠️ 用回调注入而不是直接依赖 PreferenceService —— 避免 repository 层的循环依赖，
   *    也让 planService 在没有偏好模块时仍能工作（返回空约束）。
   */
  getConstraints?: (userId: number) => AvoidConstraint[];
}

export interface GenerateTrainingInput {
  userId: number;
  trainingFreq: number;
  equipment: 'home' | 'gym';
  focus: 'general' | 'strength' | 'hypertrophy' | 'fatloss';
  /** 训练开始至今的天数（用于推导难度上限）；null = 未知 → 按新手处理 */
  trainingDays: number | null;
  weightKg: number;
}

export function createPlanService(deps: PlanServiceDeps) {
  const { exerciseRepo, planRepo, db } = deps;

  /** 生成训练计划并落库 */
  const generateTraining = (input: GenerateTrainingInput): TrainingPlan => {
    const pool = exerciseRepo.listAll();
    if (pool.length === 0) {
      throw AppError.validation('动作库为空，请先执行 npm run db:seed');
    }

    // ⚠️ buildPlan 返回的是【动作名】，落库需要 exercise_id —— 建名字→id 映射
    const idByName = new Map<string, number>();
    for (const name of pool.map((p) => p.name)) {
      const row = exerciseRepo.findByName(name);
      if (row) idByName.set(name, row.id);
    }

    const maxDifficulty = deriveMaxDifficulty(input.trainingFreq, input.trainingDays);

    // ⚠️ 运动损伤避让：约束比用户偏好更严 —— 编排器内部会取更严的那个
    const constraints = deps.getConstraints?.(input.userId) ?? [];

    // ⚠️ 锻炼偏好必须真的传进去 —— 之前只是存下来，计划生成完全不看
    const pref = deps.getPreference?.(input.userId);

    const ctx: PlanContext = {
      trainingFreq: input.trainingFreq,
      equipment: input.equipment,
      focus: input.focus,
      maxDifficulty,
      ...(constraints.length > 0 ? { constraints } : {}),
      ...(pref
        ? {
            preference: {
              experience: pref.experience,
              intensity: pref.intensity,
              preferredTime: pref.preferredTime,
              sessionMinutes: pref.sessionMinutes,
              favoredParts: partsToFavor(pref),
              reducedParts: partsToReduce(pref),
            },
          }
        : {}),
    };

    const plan = buildPlan(pool, ctx);

    // ⚠️ 落库整段必须在一个事务里 —— 中途失败（比如训练日 INSERT 报错）会留下
    //    「有计划但一条训练日都没有」的半截数据，用户看到的是空计划，
    //    而且原计划已经被置为 inactive —— 计划直接消失。
    db.transaction(() => {
      const planId = planRepo.create(input.userId, {
        name: `${plan.splitType} · ${plan.freqPerWeek}次/周`,
        splitType: plan.splitType,
        freqPerWeek: plan.freqPerWeek,
        equipment: input.equipment,
        focus: input.focus,
        generatedBy: 'template',
        conditionsSnapshot: deps.getLatestConditionAt?.(input.userId) ?? null,
        notes:
          constraints.length > 0
            ? `难度上限：${maxDifficulty}；已避开：${constraints.map((c) => c.label).join('、')}`
            : `难度上限：${maxDifficulty}`,
      });

      plan.days.forEach((day, dayIndex) => {
        const dayId = planRepo.createDay(planId, {
          dayIndex,
          name: day.name,
          focusParts: JSON.stringify(day.focusParts),
          positionNote: weekdayLabel(dayIndex, input.trainingFreq),
          skipped: day.skipped,
          dayNote: day.note ?? null,
          restReason: day.restReason,
        });
        day.exercises.forEach((ex) => {
          const exerciseId = idByName.get(ex.name);
          if (exerciseId === undefined) return; // 库里没有这个动作 → 跳过（不写脏数据）
          const exercise = pool.find((p) => p.name === ex.name);
          planRepo.addDayExercise(dayId, {
            exerciseId,
            position: ex.position,
            sets: ex.sets,
            reps: ex.reps,
            restSec: ex.restSec,
            weightKg: null,
            keyPoints: exercise?.keyPoints.join('；') ?? null,
            isCustom: false,
          });
        });
      });
    })();

    return plan;
  };

  return { generateTraining };
}

/** 星期标签（§6.6 周排布） */
export function weekdayLabel(dayIndex: number, freqPerWeek: number): string {
  // 3 次/周 → 一三五；4 次/周 → 一二四五；2 次/周 → 二五
  const patterns: Record<number, string[]> = {
    2: ['周二', '周五'],
    3: ['周一', '周三', '周五'],
    4: ['周一', '周二', '周四', '周五'],
    5: ['周一', '周二', '周三', '周四', '周五'],
    6: ['周一', '周二', '周三', '周四', '周五', '周六'],
  };
  return patterns[freqPerWeek]?.[dayIndex] ?? `第${dayIndex + 1}天`;
}

export type PlanService = ReturnType<typeof createPlanService>;
