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
