import type { PlanRepo } from '../repository/exerciseRepo.js';
import type { Db } from '../db/connection.js';
import { applyProgression, type SetHistory } from '@fit/shared';
import { AppError } from '../lib/errors.js';

/**
 * 训练打卡服务（§6.5 渐进超负荷的数据来源）
 */

export interface WorkoutServiceDeps {
  db: Db;
  planRepo: PlanRepo;
}

export interface LogWorkoutInput {
  userId: number;
  logDate: string;
  planId?: number | null;
  dayIndex?: number | null;
  completed: boolean;
  durationMin?: number | null;
  feel?: string | null;
  notes?: string | null;
  sets: Array<{
    exerciseId: number;
    setIndex: number;
    repsDone: number;
    weightKg: number;
    isCompleted: boolean;
  }>;
}

export function createWorkoutService(deps: WorkoutServiceDeps) {
  const { db, planRepo } = deps;

  /** 记录一次训练 */
  const log = (input: LogWorkoutInput): number => {
    if (input.sets.length === 0) {
      throw AppError.validation('没有记录任何组');
    }

    const run = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO workout_log (
             user_id, plan_id, day_index, log_date, completed,
             duration_min, feel, notes, created_at
           ) VALUES (
             @user_id, @plan_id, @day_index, @log_date, @completed,
             @duration_min, @feel, @notes, datetime('now','localtime')
           )`,
        )
        .run({
          user_id: input.userId,
          plan_id: input.planId ?? null,
          day_index: input.dayIndex ?? null,
          log_date: input.logDate,
          completed: input.completed ? 1 : 0,
          duration_min: input.durationMin ?? null,
          feel: input.feel ?? null,
          notes: input.notes ?? null,
        });
      const logId = Number(info.lastInsertRowid);

      for (const s of input.sets) {
        planRepo.addWorkoutSet(logId, {
          exerciseId: s.exerciseId,
          setIndex: s.setIndex,
          repsDone: s.repsDone,
          weightKg: s.weightKg,
          isCompleted: s.isCompleted,
        });
      }
      return logId;
    });

    return run();
  };

  /** 某动作的历史逐组数据 */
  const history = (userId: number, exerciseId: number, limit = 30): SetHistory[] =>
    planRepo.listSetHistory(userId, exerciseId, limit).map((r) => ({
      exerciseId: r.exercise_id,
      logDate: r.log_date,
      repsDone: r.reps_done,
      weightKg: r.weight_kg,
      isCompleted: r.is_completed === 1,
    }));

  /** 某动作的进阶建议 */
  const progression = (
    userId: number,
    exerciseId: number,
    target: {
      part: Parameters<typeof applyProgression>[1]['part'];
      targetRepsMax: number;
      targetRepsMin: number;
      currentSets: number;
    },
  ) => {
    const hist = history(userId, exerciseId);
    return applyProgression(hist, target);
  };

  return { log, history, progression };
}

export type WorkoutService = ReturnType<typeof createWorkoutService>;
