import type { Db } from '../db/connection.js';

/**
 * 体重日志 repository
 *
 * ⚠️ 体重是【唯一真相源】（§10.3.1 规则二）。只有 weightService 能写。
 */

export interface WeightRow {
  id: number;
  user_id: number;
  log_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  note: string | null;
  created_at: string;
}

export function createWeightRepo(db: Db) {
  /** 写/更新某天的体重 */
  const upsert = (
    userId: number,
    logDate: string,
    weightKg: number,
    bodyFatPct: number | null,
    note: string | null,
  ): void => {
    db.prepare(
      `INSERT INTO weight_log (user_id, log_date, weight_kg, body_fat_pct, note, created_at)
       VALUES (@user_id, @log_date, @weight_kg, @body_fat_pct, @note, datetime('now','localtime'))
       ON CONFLICT(user_id, log_date) DO UPDATE SET
         weight_kg = excluded.weight_kg,
         body_fat_pct = excluded.body_fat_pct,
         note = excluded.note`,
    ).run({
      user_id: userId,
      log_date: logDate,
      weight_kg: weightKg,
      body_fat_pct: bodyFatPct,
      note,
    });
  };

  /** 某天 */
  const findByDate = (userId: number, logDate: string): WeightRow | undefined =>
    db
      .prepare('SELECT * FROM weight_log WHERE user_id = ? AND log_date = ?')
      .get(userId, logDate) as WeightRow | undefined;

  /** 最新一条 */
  const findLatest = (userId: number): WeightRow | undefined =>
    db
      .prepare('SELECT * FROM weight_log WHERE user_id = ? ORDER BY log_date DESC LIMIT 1')
      .get(userId) as WeightRow | undefined;

  /** 区间 */
  const listRange = (userId: number, from: string, to: string): WeightRow[] =>
    db
      .prepare(
        `SELECT * FROM weight_log
         WHERE user_id = ? AND log_date BETWEEN ? AND ?
         ORDER BY log_date ASC`,
      )
      .all(userId, from, to) as WeightRow[];

  /** 删除某天 */
  const remove = (userId: number, logDate: string): number =>
    db.prepare('DELETE FROM weight_log WHERE user_id = ? AND log_date = ?').run(userId, logDate)
      .changes;

  /** 最早一条（用来推导"练了多久" → 难度上限） */
  const findEarliest = (userId: number): WeightRow | undefined =>
    db
      .prepare('SELECT * FROM weight_log WHERE user_id = ? ORDER BY log_date ASC LIMIT 1')
      .get(userId) as WeightRow | undefined;

  return { upsert, findByDate, findLatest, listRange, remove, findEarliest };
}

export type WeightRepo = ReturnType<typeof createWeightRepo>;
