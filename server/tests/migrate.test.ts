import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/connection.js';
import { applySchema } from '../src/db/migrate.js';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * 数据库迁移
 *
 * ⚠️ 核心回归点：**SQLite 的 `CREATE TABLE IF NOT EXISTS` 不会给已存在的表加列。**
 *    踩过的坑：加了 `training_day.skipped_json` 之后，老库的表结构没变 →
 *    INSERT 报 `no such column: skipped_json` → 训练日一条都没写进去 →
 *    「有计划但没有训练日」，而且原计划已被置为 inactive，计划直接消失。
 *
 *    所以 schema.sql 加列之后，必须在 migrate.ts 的 COLUMN_MIGRATIONS 里登记。
 */
const dataDir = join(tmpdir(), `fitplan-migrate-test-${Date.now()}`);
const db: Db = createDb({ dataDir });

describe('schema 迁移', () => {
  it('首次应用 → 建出所有表', async () => {
    await applySchema(db);
    const tables = (
      db
        .prepare(
          `SELECT COUNT(*) n FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
        )
        .get() as { n: number }
    ).n;
    expect(tables).toBeGreaterThan(20);
  });

  it('幂等：再应用一次不报错、表数量不变', async () => {
    const before = (
      db
        .prepare(
          `SELECT COUNT(*) n FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
        )
        .get() as { n: number }
    ).n;
    await applySchema(db);
    const after = (
      db
        .prepare(
          `SELECT COUNT(*) n FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
        )
        .get() as { n: number }
    ).n;
    expect(after).toBe(before);
  });

  it('⚠️ 老库缺列时会被补上（CREATE TABLE IF NOT EXISTS 不会做这件事）', async () => {
    // 模拟"老库"：把 training_day 的新列删掉
    db.exec('ALTER TABLE training_day DROP COLUMN skipped_json');
    db.exec('ALTER TABLE training_day DROP COLUMN day_note');
    db.exec('ALTER TABLE training_day DROP COLUMN rest_reason');

    const cols = () =>
      (
        db.prepare('PRAGMA table_info(training_day)').all() as Array<{ name: string }>
      ).map((c) => c.name);

    expect(cols()).not.toContain('skipped_json');

    // 再跑一次迁移 → 列应该被补回来
    // ⚠️ applySchema 是 async（要读 schema.sql 文件）
    await applySchema(db);

    expect(cols()).toContain('skipped_json');
    expect(cols()).toContain('day_note');
    expect(cols()).toContain('rest_reason');
  });

  it('⚠️ 补列后能正常写入（不再 no such column）', () => {
    const info = db
      .prepare(
        `INSERT INTO training_plan (user_id, name, split_type, freq_per_week, equipment, focus, created_at, updated_at)
         VALUES (1, 't', 'full_body_ab', 3, 'gym', 'general', datetime('now','localtime'), datetime('now','localtime'))`,
      )
      .run();
    const planId = Number(info.lastInsertRowid);

    // 带新列的 INSERT 必须成功
    const day = db
      .prepare(
        `INSERT INTO training_day (
           plan_id, day_index, name, focus_parts, position_note,
           skipped_json, day_note, rest_reason, created_at
         ) VALUES (
           @plan_id, 0, '推', '[]', '周一',
           @skipped_json, @day_note, @rest_reason, datetime('now','localtime')
         )`,
      )
      .run({
        plan_id: planId,
        skipped_json: JSON.stringify([{ name: '杠铃深蹲', reason: '膝关节', role: 'main' }]),
        day_note: '因运动损伤调整',
        rest_reason: null,
      });
    expect(day.changes).toBe(1);

    const row = db
      .prepare('SELECT skipped_json, day_note FROM training_day WHERE id = ?')
      .get(Number(day.lastInsertRowid)) as { skipped_json: string; day_note: string };
    expect(JSON.parse(row.skipped_json)).toHaveLength(1);
    expect(row.day_note).toBe('因运动损伤调整');
  });

  it('新表能建出来（user_exercise_pref / user_condition）', () => {
    const names = (
      db
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .all() as Array<{ name: string }>
    ).map((t) => t.name);
    expect(names).toContain('user_exercise_pref');
    expect(names).toContain('user_condition');
  });
});

afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
