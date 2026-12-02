import type { Db } from '../db/connection.js';
import type { AdviceResult } from '@fit/shared';

/**
 * 建议缓存 repository
 *
 * ⚠️ UNIQUE(user_id, advice_date, input_hash) —— 同一天可以存多条历史版本，
 *    input_hash 是真正的版本键（§9.6）。
 */
export interface AdviceCacheRow {
  id: number;
  user_id: number;
  advice_date: string;
  source: string;
  payload_json: string;
  input_hash: string;
  model: string | null;
  error_note: string | null;
  created_at: string;
}

export function createAdviceRepo(db: Db) {
  /** 按 (user, date, hash) 精确查 */
  const find = (
    userId: number,
    adviceDate: string,
    inputHash: string,
  ): AdviceCacheRow | undefined =>
    db
      .prepare(
        `SELECT * FROM advice_cache
         WHERE user_id = ? AND advice_date = ? AND input_hash = ?`,
      )
      .get(userId, adviceDate, inputHash) as AdviceCacheRow | undefined;

  /** 写入：先清掉当天其他版本，再插入 */
  const replace = (
    userId: number,
    adviceDate: string,
    inputHash: string,
    result: AdviceResult,
    model: string | null,
  ): void => {
    const run = db.transaction(() => {
      db.prepare(
        `DELETE FROM advice_cache
         WHERE user_id = ? AND advice_date = ? AND input_hash <> ?`,
      ).run(userId, adviceDate, inputHash);

      db.prepare(
        `INSERT INTO advice_cache
           (user_id, advice_date, source, payload_json, input_hash, model, error_note, created_at)
         VALUES (@user_id, @advice_date, @source, @payload_json, @input_hash, @model, NULL,
                 datetime('now','localtime'))`,
      ).run({
        user_id: userId,
        advice_date: adviceDate,
        source: result.source === 'cached' ? 'llm' : result.source,
        payload_json: JSON.stringify(result),
        input_hash: inputHash,
        model,
      });
    });
    run();
  };

  /** 清理某天的旧缓存（摄入变化后由 replace 处理） */
  const clearDay = (userId: number, adviceDate: string): number =>
    db
      .prepare('DELETE FROM advice_cache WHERE user_id = ? AND advice_date = ?')
      .run(userId, adviceDate).changes;

  return { find, replace, clearDay };
}

export type AdviceRepo = ReturnType<typeof createAdviceRepo>;
