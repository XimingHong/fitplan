import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from './connection.js';

/**
 * 数据库迁移：执行 schema.sql
 *
 * 幂等 —— 全部用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`，
 * 重复执行安全。迁移版本记在 schema_migration 表。
 */

const here = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(here, 'schema.sql');

/**
 * 把 schema.sql 应用到一个已打开的连接上
 *
 * 幂等 —— 全部 `CREATE ... IF NOT EXISTS`，重复执行安全。
 */
export async function applySchema(db: Db): Promise<void> {
  const sql = await readFile(SCHEMA_PATH, 'utf-8');
  db.exec(sql);
  db.prepare(
    `INSERT OR IGNORE INTO schema_migration (version, applied_at)
     VALUES (1, datetime('now','localtime'))`,
  ).run();
}

/** 迁移：建库 + 应用 schema */
export async function migrate(dataDir: string): Promise<void> {
  const db = createDb({ dataDir });
  try {
    await applySchema(db);

    const tables = db
      .prepare(
        `SELECT COUNT(*) AS n FROM sqlite_master
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
      )
      .get() as { n: number };

    process.stdout.write(`✅ 数据库迁移完成（${tables.n} 张表）\n`);
  } finally {
    db.close();
  }
}

// 允许 `npm run db:migrate` 直接执行
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const dataDir = process.env['DATA_DIR'] ?? './data';
  await migrate(dataDir);
}
