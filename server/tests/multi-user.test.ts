import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/connection.js';
import { createAuthService } from '../src/service/authService.js';
import { applySchema } from '../src/db/migrate.js';
import { loadEnv } from '../src/env.js';
import { createApp } from '../src/app.js';
import { rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * 多用户隔离 + 微信小程序登录流程
 *
 * 覆盖：
 *   - 两个用户的数据互不可见（所有读写接口）
 *   - 微信 code → openid → 用户 → token 的完整流程（含幂等）
 *   - AUTH_MODE=multi 下没有 token 一律 401
 *   - 失效 token 报错而不是静默降级
 */

const dataDir = join(tmpdir(), `fitplan-auth-test-${Date.now()}`);
const env = loadEnv({
  NODE_ENV: 'test',
  DATA_DIR: dataDir,
  AUTH_MODE: 'multi',
  // 打开 dev: 后门，测试不联网也能跑通完整微信登录流程
  WECHAT_DEV_MOCK: 'true',
});

const db: Db = createDb({ dataDir });
await applySchema(db);

/**
 * 灌入动作库 —— 否则「生成训练计划」会报"动作库为空"，
 * 测不到真正的隔离逻辑（错误发生在数据缺失，而不是越权）。
 */
{
  const raw = await readFile(
    new URL('../src/db/seed/data/exercises.json', import.meta.url),
    'utf-8',
  );
  const exercises = JSON.parse(raw) as Array<Record<string, unknown>>;
  const ins = db.prepare(
    `INSERT INTO exercise (
       name, name_en, part, sub_part, equipment, difficulty, pattern,
       sets, reps, rest_sec, tempo, key_points, mistakes, unilateral, alternatives
     ) VALUES (
       @name, @name_en, @part, @sub_part, @equipment, @difficulty, @pattern,
       @sets, @reps, @rest_sec, @tempo, @key_points, @mistakes, @unilateral, @alternatives
     )`,
  );
  const run = db.transaction(() => {
    for (const e of exercises) {
      ins.run({
        name: e['name'],
        name_en: e['nameEn'],
        part: e['part'],
        sub_part: e['subPart'],
        equipment: e['equipment'],
        difficulty: e['difficulty'],
        pattern: e['pattern'],
        sets: e['sets'],
        reps: e['reps'],
        rest_sec: e['restSec'],
        tempo: e['tempo'],
        key_points: JSON.stringify(e['keyPoints']),
        mistakes: JSON.stringify(e['mistakes']),
        unilateral: e['unilateral'] ? 1 : 0,
        alternatives: JSON.stringify(e['alternatives']),
      });
    }
  });
  run();
}

const authService = createAuthService({ db, env });

/** 建一个用户并给他建档案 */
function makeUser(name: string, weightKg = 70): { userId: number; token: string } {
  const created = authService.createUser(name);
  const login = authService.devLogin(created);
  // 建档案（体重可不同，用来验证目标互不污染）
  db.prepare(
    `INSERT INTO user_profile (
       user_id, sex, age, height_cm, weight_kg, target_weight_kg,
       activity_level, goal, training_freq, equipment, bmi_standard, updated_at
     ) VALUES (?, 'male', 30, 175, ?, NULL, 'moderate', 'cut', 3, 'gym', 'cn', datetime('now','localtime'))`,
  ).run(created, weightKg);
  return { userId: created, token: login.token };
}

describe('微信登录流程', () => {
  it('dev:<openid> 能换到用户并发出 token', async () => {
    const r = await authService.loginWithWechat('dev:openid-alice');
    expect(r.userId).toBeGreaterThan(0);
    expect(r.token).toHaveLength(64);
    expect(r.isNewUser).toBe(true);
    expect(r.displayName).toContain('微信用户');
  });

  it('同一 openid 重复登录 → 同一个 user（幂等），只是换 token', async () => {
    const first = await authService.loginWithWechat('dev:openid-bob');
    const second = await authService.loginWithWechat('dev:openid-bob');
    expect(second.userId).toBe(first.userId);
    expect(second.isNewUser).toBe(false);
    expect(second.token).not.toBe(first.token);
  });

  it('不同 openid → 不同用户', async () => {
    const a = await authService.loginWithWechat('dev:openid-u1');
    const b = await authService.loginWithWechat('dev:openid-u2');
    expect(a.userId).not.toBe(b.userId);
  });

  it('token 能解析回 userId；登出后失效', async () => {
    const { token, userId } = await (async () => {
      const r = await authService.loginWithWechat('dev:openid-logout');
      return { token: r.token, userId: r.userId };
    })();

    expect(authService.resolveToken(token)).toBe(userId);
    expect(authService.logout(token)).toBe(true);
    expect(authService.resolveToken(token)).toBeNull();
  });

  it('登录身份记在 user_identity 里', async () => {
    const r = await authService.loginWithWechat('dev:openid-identity');
    const identities = authService.listIdentities(r.userId);
    expect(identities).toHaveLength(1);
    expect(identities[0]?.provider).toBe('wechat');
    expect(identities[0]?.providerUserId).toBe('openid-identity');
  });
});

describe('多用户隔离（AUTH_MODE=multi）', async () => {
  const app = await createApp({ env });

  const asUser = async <T>(
    token: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
    return { status: res.statusCode, body: JSON.parse(res.body) as T };
  };

  it('没有 token → 401（绝不静默落到默认用户）', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/meals?date=2026-12-09' });
    expect(res.statusCode).toBe(401);
  });

  it('失效 token → 401', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/meals?date=2026-12-09',
      headers: { authorization: 'Bearer deadbeef' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('A 建的餐次，B 看不到', async () => {
    const a = makeUser('用户A');
    const b = makeUser('用户B');

    // A 记一餐
    const created = await asUser<{ data: { id: number } }>(a.token, 'POST', '/api/meals', {
      date: '2026-12-09',
      slot: 'lunch',
      name: '',
      source: 'manual',
      note: null,
      items: [
        {
          foodId: null,
          displayName: 'A的鸡胸肉',
          weightG: 150,
          kcal: 200,
          proteinG: 45,
          carbsG: 0,
          fatG: 5,
          estimated: false,
        },
      ],
    });
    expect(created.status).toBe(201);
    const mealId = created.body.data.id;

    // B 读不到
    const listB = await asUser<{ data: { meals: unknown[] } }>(
      b.token,
      'GET',
      '/api/meals?date=2026-12-09',
    );
    expect(listB.body.data.meals).toHaveLength(0);

    // B 按 id 直读也读不到（越权被 SQL 层的 owner_id 过滤挡住）
    const directB = await asUser<unknown>(b.token, 'GET', `/api/meals/${mealId}`);
    expect(directB.status).toBe(404);

    // A 自己能读到
    const listA = await asUser<{ data: { meals: unknown[] } }>(
      a.token,
      'GET',
      '/api/meals?date=2026-12-09',
    );
    expect(listA.body.data.meals).toHaveLength(1);

    // 汇总也隔离
    const sumB = await asUser<{ data: { kcal: number } }>(
      b.token,
      'GET',
      '/api/meals/summary?date=2026-12-09',
    );
    expect(sumB.body.data.kcal).toBe(0);
  });

  it('A 的体重不会污染 B 的目标', async () => {
    const a = makeUser('体重A', 90);
    const b = makeUser('体重B', 55);

    await asUser(a.token, 'PUT', '/api/weight', { weightKg: 90, date: '2026-12-09' });
    await asUser(b.token, 'PUT', '/api/weight', { weightKg: 55, date: '2026-12-09' });

    // ⚠️ /api/plan/targets 返回的是 targets 本身（不嵌套在 data.targets 里）
    const ta = await asUser<{ data: { tdee: number } }>(a.token, 'GET', '/api/plan/targets');
    const tb = await asUser<{ data: { tdee: number } }>(b.token, 'GET', '/api/plan/targets');

    expect(ta.body.data.tdee).toBeGreaterThan(tb.body.data.tdee);
  });

  it('A 的训练计划 B 读不到', async () => {
    const a = makeUser('计划A');
    const b = makeUser('计划B');

    const gen = await asUser<{ data: unknown }>(a.token, 'POST', '/api/plan/training', {
      trainingFreq: 3,
      equipment: 'gym',
      focus: 'general',
      regenerate: true,
    });
    expect(gen.status).toBe(200);

    const planA = await asUser<{ data: unknown }>(a.token, 'GET', '/api/plan/training');
    const planB = await asUser<{ data: unknown }>(b.token, 'GET', '/api/plan/training');
    expect(planA.body.data).not.toBeNull();
    expect(planB.body.data).toBeNull();
  });

  it('A 的建议缓存 B 读不到', async () => {
    const a = makeUser('建议A', 90);
    const b = makeUser('建议B', 55);

    const advA = await asUser<{ data: { gaps: { kcal: number } } }>(
      a.token,
      'GET',
      '/api/advice/today',
    );
    const advB = await asUser<{ data: { gaps: { kcal: number } } }>(
      b.token,
      'GET',
      '/api/advice/today',
    );
    // A 已建档案（目标 2056），B 目标不同 → 缺口不同
    expect(advA.body.data.gaps.kcal).not.toBe(advB.body.data.gaps.kcal);
  });

  // ⚠️ 不能在 describe 回调里 await app.close() ——
  //    describe 回调在【测试收集阶段】就执行，那时 close 会把 app 关掉，
  //    后面所有 it() 都会报 "Fastify has already been closed"
  afterAll(async () => {
    await app.close();
  });
});

// 清理
afterAll(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
