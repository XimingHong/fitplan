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
  {
    table: 'user_exercise_pref',
    column: 'experience',
    ddl: "ALTER TABLE user_exercise_pref ADD COLUMN experience TEXT NOT NULL DEFAULT 'newcomer'",
  },
];

/** 表里是否已有某列 */
function hasColumn(db: Db, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === column);
}

/**
 * 表重建迁移
 *
 * ⚠️ **SQLite 改 CHECK 约束只能重建表** —— 没有 ALTER TABLE DROP CONSTRAINT，
 *    而 CREATE TABLE IF NOT EXISTS 对已存在的表【什么都不做】。
 *    所以约束改了以后，老库会继续用旧约束：
 *    往 preferred_time 存 'noon' → CHECK constraint failed → 接口 500。
 *
 *    流程（必须在事务里，且临时关掉外键检查）：
 *    建新表 → 拷数据 → 删旧表 → 改名
 */
interface TableRebuild {
  table: string;
  /** 新表 DDL（列必须与老表一致 + 新增的列） */
  create: string;
  /** 要拷贝的列 */
  columns: string[];
}

const TABLE_REBUILDS: readonly TableRebuild[] = [
  {
    table: 'user_exercise_pref',
    create: `CREATE TABLE user_exercise_pref_new (
      user_id          INTEGER PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
      preferred_types  TEXT    NOT NULL DEFAULT '[]',
      avoid_types      TEXT    NOT NULL DEFAULT '[]',
      session_minutes  INTEGER NOT NULL DEFAULT 45 CHECK (session_minutes BETWEEN 10 AND 180),
      intensity        TEXT    NOT NULL DEFAULT 'moderate'
                        CHECK (intensity IN ('light','moderate','challenging')),
      preferred_time   TEXT    NOT NULL DEFAULT 'any'
                        CHECK (preferred_time IN ('any','morning','noon','afternoon','evening')),
      experience       TEXT    NOT NULL DEFAULT 'newcomer'
                        CHECK (experience IN ('auto','newcomer','few_months','year_plus')),
      cardio_minutes   INTEGER NOT NULL DEFAULT 0 CHECK (cardio_minutes BETWEEN 0 AND 60),
      notes            TEXT,
      updated_at       TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
    )`,
    columns: [
      'user_id',
      'preferred_types',
      'avoid_types',
      'session_minutes',
      'intensity',
      'preferred_time',
      'experience',
      'cardio_minutes',
      'notes',
      'updated_at',
    ],
  },
];

/** 抽出 DDL 里所有 IN (...) 的字面量 */
function collectInLiterals(sql: string): Set<string> {
  const out = new Set<string>();
  const re = /IN\s*\(([^)]*)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql)) !== null) {
    for (const part of (m[1] ?? '').split(',')) {
      const lit = part.trim().replace(/^'|'$/g, '');
      if (lit.length > 0) out.add(lit);
    }
  }
  return out;
}

/**
 * 判断表的 CHECK 约束是否落后于新 DDL
 *
 * ⚠️ 判据："新表 DDL 的 IN 枚举里，老表的 CHECK 缺少任何一个" → 需要重建。
 *    不写死版本号 —— 改了约束就自动生效。
 */
function checkNeedsRebuild(oldSql: string, rebuild: TableRebuild): boolean {
  const newLiterals = collectInLiterals(rebuild.create);
  const oldLiterals = collectInLiterals(oldSql);
  if (newLiterals.size === 0) return false;
  for (const lit of newLiterals) {
    if (!oldLiterals.has(lit)) return true;
  }
  return false;
}

/** 执行表重建迁移（幂等） */
function applyTableRebuilds(db: Db): string[] {
  const done: string[] = [];

  for (const r of TABLE_REBUILDS) {
    const tableRow = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name = ?`)
      .get(r.table) as { sql: string } | undefined;
    // 表还不存在 → 由 CREATE TABLE 建出来，自带新约束
    if (!tableRow?.sql) continue;
    if (!checkNeedsRebuild(tableRow.sql, r)) continue;

    const cols = r.columns.join(', ');
    // ⚠️ experience 列可能还没加（老库）→ 先补列再重建，否则拷贝时找不到列
    if (!hasColumn(db, r.table, 'experience')) {
      db.exec("ALTER TABLE user_exercise_pref ADD COLUMN experience TEXT NOT NULL DEFAULT 'auto'");
    }
    const run = db.transaction(() => {
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec(r.create);
      db.exec(`INSERT INTO ${r.table}_new (${cols}) SELECT ${cols} FROM ${r.table}`);
      db.exec(`DROP TABLE ${r.table}`);
      db.exec(`ALTER TABLE ${r.table}_new RENAME TO ${r.table}`);
      db.exec('PRAGMA foreign_keys = ON');
    });
    run();
    done.push(r.table);
  }

  return done;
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

  // ⚠️ CHECK 约束改了要重建表（SQLite 不支持 DROP CONSTRAINT）
  const rebuilt = applyTableRebuilds(db);
  if (rebuilt.length > 0) {
    process.stdout.write(`   数据库重建表（CHECK 约束变更）：${rebuilt.join('、')}\n`);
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
