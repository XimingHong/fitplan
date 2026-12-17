import type { Db } from '../db/connection.js';
import type {
  ConditionKey,
  ConditionSeverity,
  ExercisePreference,
  ExperienceLevel,
  IntensityPref,
  Part,
  Pattern,
  PrefType,
  TimePref,
} from '@fit/shared';

/**
 * 锻炼偏好 + 运动损伤 的 repository
 *
 * ⚠️ 两个表都是「用户直接拥有的实体」→ 带 user_id（3NF）
 * ⚠️ `description`（用户自述）是敏感信息 —— 不进日志、不进 LLM
 */

/** 偏好行 */
export interface PrefRow {
  user_id: number;
  preferred_types: string;
  avoid_types: string;
  session_minutes: number;
  intensity: string;
  preferred_time: string;
  experience: string;
  cardio_minutes: number;
  notes: string | null;
  updated_at: string;
}

/** 损伤行 */
export interface ConditionRow {
  id: number;
  user_id: number;
  condition_key: string;
  body_part: string;
  severity: string;
  description: string | null;
  avoid_parts: string;
  avoid_patterns: string;
  created_at: string;
  updated_at: string;
}

/** 解析 JSON 数组字段（脏数据时返回空数组，不抛） */
function parseJsonArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function createPreferenceRepo(db: Db) {
  /** 读偏好（没有则返回 null） */
  const find = (userId: number): PrefRow | undefined =>
    db.prepare('SELECT * FROM user_exercise_pref WHERE user_id = ?').get(userId) as
      PrefRow | undefined;

  /** 读偏好（没有则返回默认值，不写库） */
  const getOrDefault = (userId: number): ExercisePreference => {
    const row = find(userId);
    if (!row) {
      return {
        preferredTypes: [],
        avoidTypes: [],
        sessionMinutes: 45,
        intensity: 'moderate',
        preferredTime: 'any',
        experience: 'auto',
        cardioMinutes: 0,
      };
    }
    return {
      preferredTypes: parseJsonArray(row.preferred_types) as PrefType[],
      avoidTypes: parseJsonArray(row.avoid_types) as PrefType[],
      sessionMinutes: row.session_minutes,
      intensity: row.intensity as IntensityPref,
      preferredTime: row.preferred_time as TimePref,
      experience: (row.experience ?? 'auto') as ExperienceLevel,
      cardioMinutes: row.cardio_minutes,
      ...(row.notes !== null ? { notes: row.notes } : {}),
    };
  };

  /** 写偏好（upsert） */
  const save = (userId: number, pref: ExercisePreference): void => {
    db.prepare(
      `INSERT INTO user_exercise_pref (
         user_id, preferred_types, avoid_types, session_minutes,
         intensity, preferred_time, experience, cardio_minutes, notes, updated_at
       ) VALUES (
         @user_id, @preferred_types, @avoid_types, @session_minutes,
         @intensity, @preferred_time, @experience, @cardio_minutes, @notes,
         datetime('now','localtime')
       )
       ON CONFLICT(user_id) DO UPDATE SET
         preferred_types = excluded.preferred_types,
         avoid_types     = excluded.avoid_types,
         session_minutes = excluded.session_minutes,
         intensity       = excluded.intensity,
         preferred_time  = excluded.preferred_time,
         experience      = excluded.experience,
         cardio_minutes  = excluded.cardio_minutes,
         notes           = excluded.notes,
         updated_at      = datetime('now','localtime')`,
    ).run({
      user_id: userId,
      preferred_types: JSON.stringify(pref.preferredTypes),
      avoid_types: JSON.stringify(pref.avoidTypes),
      session_minutes: pref.sessionMinutes,
      intensity: pref.intensity,
      preferred_time: pref.preferredTime,
      // ⚠️ 这个参数之前漏了 —— SQL 里有 @experience 但参数对象里没有
      //    → better-sqlite3 报 "Missing named parameter" → 保存偏好直接 500
      experience: pref.experience,
      cardio_minutes: pref.cardioMinutes,
      notes: pref.notes ?? null,
    });
  };

  // ===== 运动损伤 =====

  const listConditions = (userId: number): ConditionRow[] =>
    db
      .prepare('SELECT * FROM user_condition WHERE user_id = ? ORDER BY id')
      .all(userId) as ConditionRow[];

  const findCondition = (userId: number, id: number): ConditionRow | undefined =>
    db.prepare('SELECT * FROM user_condition WHERE user_id = ? AND id = ?').get(userId, id) as
      ConditionRow | undefined;

  const addCondition = (
    userId: number,
    input: {
      conditionKey: ConditionKey;
      bodyPart: string;
      severity: ConditionSeverity;
      description?: string | null | undefined;
      avoidParts?: Part[] | undefined;
      avoidPatterns?: Pattern[] | undefined;
    },
  ): number => {
    const info = db
      .prepare(
        `INSERT INTO user_condition (
           user_id, condition_key, body_part, severity, description,
           avoid_parts, avoid_patterns, created_at, updated_at
         ) VALUES (
           @user_id, @condition_key, @body_part, @severity, @description,
           @avoid_parts, @avoid_patterns,
           datetime('now','localtime'), datetime('now','localtime')
         )`,
      )
      .run({
        user_id: userId,
        condition_key: input.conditionKey,
        body_part: input.bodyPart,
        severity: input.severity,
        description: input.description ?? null,
        avoid_parts: JSON.stringify(input.avoidParts ?? []),
        avoid_patterns: JSON.stringify(input.avoidPatterns ?? []),
      });
    return Number(info.lastInsertRowid);
  };

  const updateCondition = (
    userId: number,
    id: number,
    input: {
      conditionKey?: ConditionKey | undefined;
      bodyPart?: string | undefined;
      severity?: ConditionSeverity | undefined;
      description?: string | null | undefined;
      avoidParts?: Part[] | undefined;
      avoidPatterns?: Pattern[] | undefined;
    },
  ): boolean => {
    const before = findCondition(userId, id);
    if (!before) return false;

    db.prepare(
      `UPDATE user_condition SET
         condition_key  = @condition_key,
         body_part      = @body_part,
         severity       = @severity,
         description    = @description,
         avoid_parts    = @avoid_parts,
         avoid_patterns = @avoid_patterns,
         updated_at     = datetime('now','localtime')
       WHERE id = @id AND user_id = @user_id`,
    ).run({
      id,
      user_id: userId,
      // ⚠️ 类型可以改 —— 前端允许重新选择，改了就得真的生效
      //    （之前 update 不接受 conditionKey，用户改了类型却静默不生效）
      condition_key: input.conditionKey ?? before.condition_key,
      body_part: input.bodyPart ?? before.body_part,
      severity: input.severity ?? before.severity,
      description: input.description === undefined ? before.description : input.description,
      avoid_parts: JSON.stringify(input.avoidParts ?? parseJsonArray(before.avoid_parts)),
      avoid_patterns: JSON.stringify(input.avoidPatterns ?? parseJsonArray(before.avoid_patterns)),
    });
    return true;
  };

  const removeCondition = (userId: number, id: number): boolean =>
    db.prepare('DELETE FROM user_condition WHERE id = ? AND user_id = ?').run(id, userId).changes >
    0;

  /** 清空全部损伤（隐私指引里的"删除全部数据"入口） */
  const clearConditions = (userId: number): number =>
    db.prepare('DELETE FROM user_condition WHERE user_id = ?').run(userId).changes;

  return {
    find,
    getOrDefault,
    save,
    listConditions,
    findCondition,
    addCondition,
    updateCondition,
    removeCondition,
    clearConditions,
  };
}

export type PreferenceRepo = ReturnType<typeof createPreferenceRepo>;
