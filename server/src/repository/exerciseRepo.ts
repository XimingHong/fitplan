import type { Db } from '../db/connection.js';
import type { ExerciseSeed, Part, Pattern } from '@fit/shared';

/**
 * 动作库 + 训练计划 repository
 *
 * exercise 表是【全局参考数据】（表里【没有】user_id/owner_id 列），没有用户隔离需求；
 * 用户自建的动作（training_day_exercise.is_custom）挂在训练计划里。
 */

export interface ExerciseRow {
  id: number;
  name: string;
  name_en: string | null;
  part: Part;
  sub_part: string | null;
  equipment: string;
  difficulty: string;
  pattern: Pattern;
  sets: number;
  reps: string;
  rest_sec: number;
  tempo: string | null;
  key_points: string;
  mistakes: string;
  unilateral: number;
  alternatives: string;
}

export interface PlanRow {
  id: number;
  user_id: number;
  name: string;
  split_type: string;
  freq_per_week: number;
  equipment: string;
  focus: string;
  is_active: number;
  generated_by: string;
  notes: string | null;
  /** 生成计划时最新的损伤记录时间戳（快照） */
  conditions_snapshot: string | null;
  created_at: string;
  updated_at: string;
}

export interface DayRow {
  id: number;
  plan_id: number;
  day_index: number;
  name: string;
  focus_parts: string;
  position_note: string | null;
  /** 因运动损伤被跳过的动作（生成时快照，JSON 文本） */
  skipped_json: string;
  /** 这一天的说明（如"因运动损伤调整为通用训练"） */
  day_note: string | null;
  /** 非空 = 休息日及原因 */
  rest_reason: string | null;
  created_at: string;
}

export interface DayExerciseRow {
  id: number;
  day_id: number;
  exercise_id: number;
  position: number;
  sets: number;
  reps: string;
  rest_sec: number;
  weight_kg: number | null;
  key_points: string | null;
  is_custom: number;
  exercise_name?: string;
  exercise_part?: Part;
  exercise_pattern?: Pattern;
  exercise_equipment?: string;
  exercise_difficulty?: string;
}

export function createExerciseRepo(db: Db) {
  /** 全部动作（编排算法的候选池） */
  // eslint-disable-next-line fitplan/require-user-id-first-param -- exercise 是全局参考数据（表里没有 user_id 列），所有用户共用
  const listAll = (): ExerciseSeed[] =>
    db
      .prepare(
        `SELECT id, name, name_en, part, sub_part, equipment, difficulty, pattern,
                sets, reps, rest_sec, tempo, key_points, mistakes, unilateral, alternatives
         FROM exercise ORDER BY id`,
      )
      .all()
      .map((r) => {
        const row = r as ExerciseRow;
        return {
          name: row.name,
          nameEn: row.name_en,
          part: row.part,
          subPart: row.sub_part,
          equipment: row.equipment as ExerciseSeed['equipment'],
          difficulty: row.difficulty as ExerciseSeed['difficulty'],
          pattern: row.pattern,
          sets: row.sets,
          reps: row.reps,
          restSec: row.rest_sec,
          tempo: row.tempo,
          keyPoints: JSON.parse(row.key_points) as string[],
          mistakes: JSON.parse(row.mistakes) as string[],
          unilateral: row.unilateral === 1,
          alternatives: JSON.parse(row.alternatives) as string[],
        };
      });

  // eslint-disable-next-line fitplan/require-user-id-first-param -- exercise 是全局参考数据，不做用户隔离
  const findById = (id: number): ExerciseRow | undefined =>
    db.prepare('SELECT * FROM exercise WHERE id = ?').get(id) as ExerciseRow | undefined;

  // eslint-disable-next-line fitplan/require-user-id-first-param -- exercise 是全局参考数据，不做用户隔离
  const findByName = (name: string): ExerciseRow | undefined =>
    db.prepare('SELECT * FROM exercise WHERE name = ?').get(name) as ExerciseRow | undefined;

  /** 按部位/器械筛选（计划编辑器用） */
  // eslint-disable-next-line fitplan/require-user-id-first-param -- exercise 是全局参考数据，不做用户隔离
  const search = (opts: {
    part?: string;
    equipment?: string;
    q?: string;
    limit: number;
  }): ExerciseRow[] => {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.part) {
      where.push('part = ?');
      params.push(opts.part);
    }
    if (opts.equipment) {
      where.push('equipment = ?');
      params.push(opts.equipment);
    }
    if (opts.q) {
      where.push('name LIKE ?');
      params.push(`%${opts.q}%`);
    }
    params.push(opts.limit);
    // ⚠️ where 可能为空 —— 不能拼出 `WHERE  ORDER BY`（语法错误）
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return db
      .prepare(`SELECT * FROM exercise ${whereClause} ORDER BY part, name LIMIT ?`)
      .all(...params) as ExerciseRow[];
  };

  return { listAll, findById, findByName, search };
}

export function createPlanRepo(db: Db) {
  const findActive = (userId: number): PlanRow | undefined =>
    db
      .prepare(
        `SELECT * FROM training_plan WHERE user_id = ? AND is_active = 1
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(userId) as PlanRow | undefined;

  const findById = (userId: number, id: number): PlanRow | undefined =>
    db.prepare('SELECT * FROM training_plan WHERE user_id = ? AND id = ?').get(userId, id) as
      PlanRow | undefined;

  const create = (
    userId: number,
    input: {
      name: string;
      splitType: string;
      freqPerWeek: number;
      equipment: string;
      focus: string;
      generatedBy: string;
      notes: string | null;
      /** 生成计划时最新的损伤记录时间戳（快照，用于判断计划是否过期） */
      conditionsSnapshot?: string | null;
    },
  ): number => {
    // 同一用户只保留一个 active 计划
    db.prepare(
      "UPDATE training_plan SET is_active = 0, updated_at = datetime('now','localtime') WHERE user_id = ? AND is_active = 1",
    ).run(userId);

    const info = db
      .prepare(
        `INSERT INTO training_plan (
           user_id, name, split_type, freq_per_week, equipment, focus,
           is_active, generated_by, notes, conditions_snapshot, created_at, updated_at
         ) VALUES (
           @user_id, @name, @split_type, @freq_per_week, @equipment, @focus,
           1, @generated_by, @notes, @conditions_snapshot,
           datetime('now','localtime'), datetime('now','localtime')
         )`,
      )
      .run({
        user_id: userId,
        name: input.name,
        split_type: input.splitType,
        freq_per_week: input.freqPerWeek,
        equipment: input.equipment,
        focus: input.focus,
        generated_by: input.generatedBy,
        notes: input.notes,
        conditions_snapshot: input.conditionsSnapshot ?? null,
      });
    return Number(info.lastInsertRowid);
  };

  /**
   * 训练日列表
   *
   * ⚠️ training_day 是【子表】，没有 user_id 列 —— 归属通过 plan_id → training_plan 推导。
   */
  const listDays = (userId: number, planId: number): DayRow[] =>
    db
      .prepare(
        `SELECT td.* FROM training_day td
         JOIN training_plan tp ON tp.id = td.plan_id
         WHERE tp.user_id = ? AND td.plan_id = ? ORDER BY td.day_index`,
      )
      .all(userId, planId) as DayRow[];

  /** 建训练日（子表无 user_id，归属由 plan_id 推导） */
  // eslint-disable-next-line fitplan/require-user-id-first-param -- 子表写入：归属由父行 training_plan 决定
  const createDay = (
    planId: number,
    input: {
      dayIndex: number;
      name: string;
      focusParts: string;
      positionNote: string | null;
      /** 因运动损伤被跳过的动作（生成时快照） */
      skipped?: Array<{ name: string; reason: string; role: string }>;
      /** 这一天的说明 */
      dayNote?: string | null;
      /** 休息日原因 */
      restReason?: string | null;
    },
  ): number => {
    const info = db
      .prepare(
        `INSERT INTO training_day (
           plan_id, day_index, name, focus_parts, position_note,
           skipped_json, day_note, rest_reason, created_at
         ) VALUES (
           @plan_id, @day_index, @name, @focus_parts, @position_note,
           @skipped_json, @day_note, @rest_reason,
           datetime('now','localtime')
         )`,
      )
      .run({
        plan_id: planId,
        day_index: input.dayIndex,
        name: input.name,
        focus_parts: input.focusParts,
        position_note: input.positionNote,
        skipped_json: JSON.stringify(input.skipped ?? []),
        day_note: input.dayNote ?? null,
        rest_reason: input.restReason ?? null,
      });
    return Number(info.lastInsertRowid);
  };

  const listDayExercises = (userId: number, dayId: number): DayExerciseRow[] =>
    db
      .prepare(
        `SELECT tde.*, e.name AS exercise_name, e.part AS exercise_part,
                e.pattern AS exercise_pattern, e.equipment AS exercise_equipment,
                e.difficulty AS exercise_difficulty
         FROM training_day_exercise tde
         JOIN training_day td ON td.id = tde.day_id
         JOIN training_plan tp ON tp.id = td.plan_id
         JOIN exercise e ON e.id = tde.exercise_id
         WHERE tp.user_id = ? AND tde.day_id = ?
         ORDER BY tde.position`,
      )
      .all(userId, dayId) as DayExerciseRow[];

  // eslint-disable-next-line fitplan/require-user-id-first-param -- 子表写入：归属由父行 training_day 决定
  const addDayExercise = (
    dayId: number,
    input: {
      exerciseId: number;
      position: number;
      sets: number;
      reps: string;
      restSec: number;
      weightKg: number | null;
      keyPoints: string | null;
      isCustom: boolean;
    },
  ): void => {
    db.prepare(
      `INSERT INTO training_day_exercise (
         day_id, exercise_id, position, sets, reps, rest_sec,
         weight_kg, key_points, is_custom
       ) VALUES (
         @day_id, @exercise_id, @position, @sets, @reps, @rest_sec,
         @weight_kg, @key_points, @is_custom
       )`,
    ).run({
      day_id: dayId,
      exercise_id: input.exerciseId,
      position: input.position,
      sets: input.sets,
      reps: input.reps,
      rest_sec: input.restSec,
      weight_kg: input.weightKg,
      key_points: input.keyPoints,
      is_custom: input.isCustom ? 1 : 0,
    });
  };

  /**
   * 改某一天里的某个动作（用户手动编辑训练计划）
   *
   * ⚠️ 归属校验走 JOIN 父表链（training_day → training_plan），不能只按 day_id 改 ——
   *    否则改到别人的计划上。
   *
   * @param exerciseId 要换成的动作 id（换动作时传；不传表示只改组数/次数/重量）
   */
  const updateDayExercise = (
    userId: number,
    dayId: number,
    exerciseId: number,
    patch: {
      exerciseId?: number;
      sets?: number;
      reps?: string;
      restSec?: number;
      weightKg?: number | null;
    },
  ): boolean => {
    // 先确认这个动作确实属于【这个用户的】这一天
    const exists = db
      .prepare(
        `SELECT tde.id FROM training_day_exercise tde
         JOIN training_day td ON td.id = tde.day_id
         JOIN training_plan tp ON tp.id = td.plan_id
         WHERE tp.user_id = ? AND td.id = ? AND tde.id = ?`,
      )
      .get(userId, dayId, exerciseId) as { id: number } | undefined;
    if (!exists) return false;

    const fields: string[] = [];
    const params: Record<string, unknown> = { id: exerciseId };
    if (patch.exerciseId !== undefined) {
      fields.push('exercise_id = @exercise_id');
      params['exercise_id'] = patch.exerciseId;
    }
    if (patch.sets !== undefined) {
      fields.push('sets = @sets');
      params['sets'] = patch.sets;
    }
    if (patch.reps !== undefined) {
      fields.push('reps = @reps');
      params['reps'] = patch.reps;
    }
    if (patch.restSec !== undefined) {
      fields.push('rest_sec = @rest_sec');
      params['rest_sec'] = patch.restSec;
    }
    if (patch.weightKg !== undefined) {
      fields.push('weight_kg = @weight_kg');
      params['weight_kg'] = patch.weightKg;
    }
    if (fields.length === 0) return false;

    db.prepare(`UPDATE training_day_exercise SET ${fields.join(', ')} WHERE id = @id`).run(params);
    return true;
  };

  /** 从某一天里删掉一个动作，并把后面的 position 往前挪（保持连续） */
  const removeDayExercise = (userId: number, dayId: number, exerciseId: number): boolean => {
    const exists = db
      .prepare(
        `SELECT tde.id, tde.position FROM training_day_exercise tde
         JOIN training_day td ON td.id = tde.day_id
         JOIN training_plan tp ON tp.id = td.plan_id
         WHERE tp.user_id = ? AND td.id = ? AND tde.id = ?`,
      )
      .get(userId, dayId, exerciseId) as { id: number; position: number } | undefined;
    if (!exists) return false;

    const run = db.transaction(() => {
      db.prepare('DELETE FROM training_day_exercise WHERE id = ?').run(exerciseId);
      // ⚠️ position 要重排 —— 有洞的话后续"按 position 取下一个"会错
      const rest = db
        .prepare(
          'SELECT id FROM training_day_exercise WHERE day_id = ? AND position > ? ORDER BY position',
        )
        .all(dayId, exists.position) as Array<{ id: number }>;
      const upd = db.prepare('UPDATE training_day_exercise SET position = ? WHERE id = ?');
      let pos = exists.position;
      for (const row of rest) {
        upd.run(pos, row.id);
        pos += 1;
      }
    });
    run();
    return true;
  };

  /** 逐组记录（workout_set） */
  // eslint-disable-next-line fitplan/require-user-id-first-param -- 子表写入：归属由父行 workout_log 决定
  const addWorkoutSet = (
    workoutLogId: number,
    input: {
      exerciseId: number;
      setIndex: number;
      repsDone: number;
      weightKg: number;
      isCompleted: boolean;
    },
  ): void => {
    db.prepare(
      `INSERT INTO workout_set (workout_log_id, exercise_id, set_index, reps_done, weight_kg, is_completed)
       VALUES (@workout_log_id, @exercise_id, @set_index, @reps_done, @weight_kg, @is_completed)
       ON CONFLICT(workout_log_id, exercise_id, set_index)
       DO UPDATE SET reps_done = excluded.reps_done, weight_kg = excluded.weight_kg,
                     is_completed = excluded.is_completed`,
    ).run({
      workout_log_id: workoutLogId,
      exercise_id: input.exerciseId,
      set_index: input.setIndex,
      reps_done: input.repsDone,
      weight_kg: input.weightKg,
      is_completed: input.isCompleted ? 1 : 0,
    });
  };

  /** 某动作的历史逐组数据（渐进超负荷用） */
  const listSetHistory = (
    userId: number,
    exerciseId: number,
    limit = 30,
  ): Array<{
    exercise_id: number;
    log_date: string;
    reps_done: number;
    weight_kg: number;
    is_completed: number;
  }> =>
    db
      .prepare(
        `SELECT ws.exercise_id, wl.log_date, ws.reps_done, ws.weight_kg, ws.is_completed
         FROM workout_set ws JOIN workout_log wl ON wl.id = ws.workout_log_id
         WHERE wl.user_id = ? AND ws.exercise_id = ?
         ORDER BY wl.log_date DESC LIMIT ?`,
      )
      .all(userId, exerciseId, limit) as Array<{
      exercise_id: number;
      log_date: string;
      reps_done: number;
      weight_kg: number;
      is_completed: number;
    }>;

  return {
    findActive,
    findById,
    create,
    listDays,
    createDay,
    listDayExercises,
    addDayExercise,
    updateDayExercise,
    removeDayExercise,
    addWorkoutSet,
    listSetHistory,
  };
}

export type ExerciseRepo = ReturnType<typeof createExerciseRepo>;
export type PlanRepo = ReturnType<typeof createPlanRepo>;
