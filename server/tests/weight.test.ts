import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/connection.js';
import { applySchema } from '../src/db/migrate.js';
import { loadEnv } from '../src/env.js';
import { createApp } from '../src/app.js';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * 体重：唯一真相源 + 档案缓存同步
 *
 * ⚠️ `weight_log` 是唯一真相源，`user_profile.weight_kg` 是它的缓存。
 *    缓存必须始终等于【最新一条】体重记录 —— 补记历史日期时尤其容易搞错。
 */

const dataDir = join(tmpdir(), `fitplan-weight-${Date.now()}`);
const env = loadEnv({ NODE_ENV: 'test', DATA_DIR: dataDir, AUTH_MODE: 'single' });
const db: Db = createDb({ dataDir });
await applySchema(db);
const app = await createApp({ env });

/** 清空体重记录 —— 用例之间必须隔离（否则前一个用例留下的行会影响"最新"的判定） */
function clearWeights(): void {
  db.prepare('DELETE FROM weight_log WHERE user_id = 1').run();
  db.prepare('UPDATE user_profile SET weight_kg = 70 WHERE user_id = 1').run();
}

async function putProfile(): Promise<void> {
  await app.inject({
    method: 'PUT',
    url: '/api/profile',
    payload: {
      sex: 'male',
      age: 30,
      heightCm: 175,
      weightKg: 70,
      targetWeightKg: null,
      activityLevel: 'moderate',
      goal: 'cut',
      trainingFreq: 3,
      equipment: 'gym',
      bmiStandard: 'cn',
    },
  });
}

async function putWeight(date: string, weightKg: number): Promise<number> {
  const r = await app.inject({
    method: 'PUT',
    url: '/api/weight',
    payload: { date, weightKg },
  });
  return r.statusCode;
}

async function profileWeight(): Promise<number> {
  const r = await app.inject({ method: 'GET', url: '/api/profile' });
  const body = JSON.parse(r.body) as { data: { profile: { weightKg: number } } };
  return body.data.profile.weightKg;
}

describe('体重记录', () => {
  /** 今天的日期（本地时区，和服务端 todayString() 一致） */
  const today = (): string => {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  };

  it('记一条 → 档案体重同步', async () => {
    clearWeights();
    await putProfile();
    expect(await putWeight(today(), 70)).toBe(200);
    expect(await profileWeight()).toBe(70);
  });

  it('⚠️ 补记历史日期 → 档案体重仍是【最新】那条，不是刚记的那条', async () => {
    clearWeights();
    await putProfile();
    // 先记今天的（这是"当前体重"）
    await putWeight(today(), 70);
    expect(await profileWeight()).toBe(70);

    // 补记一条比今天更早的 → "当前体重"必须还是今天那条
    await putWeight('2026-01-01', 65);
    expect(await profileWeight()).toBe(70);
  });

  it('⚠️ 补记历史日期 → 目标热量不变（不该被旧体重带偏）', async () => {
    clearWeights();
    await putProfile();
    await putWeight(today(), 70);
    const before = await app.inject({ method: 'GET', url: '/api/plan/targets' });
    const t1 = (JSON.parse(before.body) as { data: { tdee: number } }).data.tdee;

    await putWeight('2026-01-01', 65);
    const after = await app.inject({ method: 'GET', url: '/api/plan/targets' });
    const t2 = (JSON.parse(after.body) as { data: { tdee: number } }).data.tdee;

    expect(t2).toBe(t1);
  });

  it('删除最新一条 → 档案回滚到上一条', async () => {
    clearWeights();
    await putProfile();
    await putWeight(today(), 70);
    await putWeight('2026-01-01', 65);
    expect(await profileWeight()).toBe(70);

    // 删掉今天那条 → 回滚到 2026-01-01 那条
    const del = await app.inject({ method: 'DELETE', url: `/api/weight/${today()}` });
    expect(del.statusCode).toBe(200);
    expect(await profileWeight()).toBe(65);
  });

  it('删除不存在的日期 → 404', async () => {
    clearWeights();
    const r = await app.inject({ method: 'DELETE', url: '/api/weight/2020-01-01' });
    expect(r.statusCode).toBe(404);
  });

  it('非法日期格式 / 非法体重 → 400', async () => {
    clearWeights();
    expect(await putWeight('2026/12/01', 70)).toBe(400);
    expect(await putWeight('2026-12-01', 0)).toBe(400);
    expect(await putWeight('2026-12-01', 900)).toBe(400);
  });

  it('同一天重复记录 → 覆盖而不是新增（UNIQUE(user_id, log_date)）', async () => {
    clearWeights();
    await putProfile();
    await putWeight(today(), 70);
    await putWeight(today(), 71.5);
    expect(await profileWeight()).toBe(71.5);

    const list = await app.inject({ method: 'GET', url: '/api/weight' });
    const body = JSON.parse(list.body) as { data: { items: Array<{ weightKg: number }> } };
    const sameDay = body.data.items.filter((i) => i.weightKg === 71.5);
    expect(sameDay.length).toBe(1);
  });
});

afterAll(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
