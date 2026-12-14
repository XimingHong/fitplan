import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, type Db } from './connection.js';

/**
 * 数据库迁移
 *
 * ⚠️ schema.sql 不在 tsup 的产物里（它不是 .ts），所以运行时要用候选路径找它。
 *    Docker 镜像里会把 schema.sql 复制到 server/dist/db/。
 */

const here = dirname(fileURLToPath(import.meta.url));

/** schema.sql 的候选路径（按顺序找第一个存在的） */
const SCHEMA_CANDIDATES = [
  join(here, 'schema.sql'), // dev (tsx 直接跑 src/db/migrate.ts)
  join(here, 'db', 'schema.sql'), // 打包后：server/dist/db/schema.sql（Docker 里 COPY 过去的）
  join(process.cwd(), 'server', 'src', 'db', 'schema.sql'), // 从仓库根跑
];

/** 找到 schema.sql */
function findSchemaPath(): string | null {
  for (const p of SCHEMA_CANDIDATES) {
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * 加列迁移
 *
 * ⚠️ **这是必须的**：SQLite 的 `CREATE TABLE IF NOT EXISTS` 遇到已存在的表
 *    **什么都不做** —— 它不会给老库补上新增的列。
 *    结果就是：新代码 INSERT 一个新列 → `no such column` → 写入失败，
 *    而表还在、结构还是老的（静默损坏）。
 *
 *    所以每次 schema.sql 加了列，都必须在这里登记一条。
 */
interface ColumnMigration {
  table: string;
  column: string;
  /** ALTER TABLE 语句 */
  ddl: string;
}

/** 列迁移清单 */
const COLUMN_MIGRATIONS: readonly ColumnMigration[] = [
  // 2026-12：运动损伤避让
  {
    table: 'training_day',
    column: 'skipped_json',
    ddl: "ALTER TABLE training_day ADD COLUMN skipped_json TEXT NOT NULL DEFAULT '[]'",
  },
  {
    table: 'training_day',
    column: 'day_note',
    ddl: 'ALTER TABLE training_day ADD COLUMN day_note TEXT',
  },
  {
    table: 'training_day',
    column: 'rest_reason',
    ddl: 'ALTER TABLE training_day ADD COLUMN rest_reason TEXT',
  },
  {
    table: 'training_plan',
    column: 'conditions_snapshot',
    ddl: 'ALTER TABLE training_plan ADD COLUMN conditions_snapshot TEXT',
  },
];

/** 表里是否已有某列 */
function hasColumn(db: Db, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

/** 执行加列迁移（幂等） */
function applyColumnMigrations(db: Db): string[] {
  const applied: string[] = [];
  for (const m of COLUMN_MIGRATIONS) {
    const tableExists = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name = ?`)
      .get(m.table) as { name: string } | undefined;
    // 表都不存在 → 由 CREATE TABLE 建出来时就会带上这些列
    if (!tableExists) continue;
    if (hasColumn(db, m.table, m.column)) continue;

    db.exec(m.ddl);
    applied.push(`${m.table}.${m.column}`);
  }
  return applied;
}

/** 把 schema.sql 应用到一个已打开的连接上（幂等 —— 全部 CREATE IF NOT EXISTS） */
export async function applySchema(db: Db): Promise<void> {
  const path = findSchemaPath();
  if (!path) {
    throw new Error(
      `找不到 schema.sql。已尝试：\n  ${SCHEMA_CANDIDATES.join('\n  ')}\n` +
        '（本地开发请确认 server/src/db/schema.sql 存在）',
    );
  }
  const sql = await readFile(path, 'utf-8');
  db.exec(sql);

  // ⚠️ 建表之后必须补列 —— CREATE TABLE IF NOT EXISTS 不会改已存在的表
  const added = applyColumnMigrations(db);
  if (added.length > 0) {
    process.stdout.write(`   数据库补列：${added.join('、')}\n`);
  }

  db.prepare(
    `INSERT OR IGNORE INTO schema_migration (version, applied_at)
     VALUES (1, datetime('now','localtime'))`,
  ).run();
}

/** 表是否已存在 */
function tableExists(db: Db, name: string): boolean {
  const row = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name) as { name: string } | undefined;
  return row !== undefined;
}

/**
 * 确保 schema 已应用（启动时调用）
 *
 * Docker 里没有 tsx 跑独立迁移脚本，服务必须能自举。
 */
export async function ensureSchema(db: Db): Promise<boolean> {
  if (tableExists(db, 'food') && tableExists(db, 'user_profile')) return false;
  await applySchema(db);
  return true;
}

/** 命令行入口：npm run db:migrate */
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
