import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';

/**
 * SQLite 连接（单例）
 *
 * ⚠️ `PRAGMA foreign_keys = ON` 是【连接级】的 —— SQLite 默认关闭外键约束，
 *    不显式打开的话所有 ON DELETE CASCADE / RESTRICT 都不会生效，
 *    越权数据与孤儿行会悄悄出现。
 */

export interface DbOptions {
  /** 数据目录（SQLite 文件所在处） */
  dataDir: string;
  /** 数据库文件名 */
  filename?: string;
  /** 只读模式（测试用） */
  readonly?: boolean;
}

export type Db = Database.Database;

let instance: Db | null = null;

export function createDb(options: DbOptions): Db {
  const filename = options.filename ?? 'fitplan.db';
  const path = resolve(options.dataDir, filename);

  mkdirSync(dirname(path), { recursive: true });

  const db = new Database(path, {
    readonly: options.readonly ?? false,
    fileMustExist: false,
  });

  // ⚠️ foreign_keys 是连接级的，每次 new Database 都要设
  db.pragma('foreign_keys = ON');
  // WAL：读写并发更友好（单用户场景主要是避免读写互斥）
  db.pragma('journal_mode = WAL');
  // 5 秒内拿不到锁就报错，不要无限等
  db.pragma('busy_timeout = 5000');
  // 关掉 NORMAL 之外的同步级别，WAL 下 NORMAL 已足够安全
  db.pragma('synchronous = NORMAL');

  return db;
}

/** 进程级单例 */
export function getDb(options: DbOptions): Db {
  instance ??= createDb(options);
  return instance;
}

/** 关闭连接（测试用） */
export function closeDb(): void {
  instance?.close();
  instance = null;
}
