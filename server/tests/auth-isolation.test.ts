import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/connection.js';
import { applySchema } from '../src/db/migrate.js';
import { loadEnv } from '../src/env.js';
import { createApp } from '../src/app.js';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InjectOptions } from 'light-my-request';

/**
 * 认证与隔离（安全关键）
 *
 * ⚠️ 核心回归点：**多人共用时 `x-user-id` 头必须完全无效**。
 *    曾经的漏洞：豁免条件只有 `NODE_ENV !== 'production'`，
 *    但"多人共用"是 AUTH_MODE=multi 决定的 ——
 *    个人 VPS 上 NODE_ENV=development + AUTH_MODE=multi 的组合很常见，
 *    那样任何人加个 `x-user-id: 2` 就能读写别人的数据。
 */

const dataDir = join(tmpdir(), `fitplan-auth-iso-${Date.now()}`);
const env = loadEnv({
  NODE_ENV: 'test',
  DATA_DIR: dataDir,
  AUTH_MODE: 'multi',
  // ⚠️ 即使显式打开，在 multi 模式下也必须无效
  ALLOW_DEV_USER_HEADER: 'true',
});

const db: Db = createDb({ dataDir });
await applySchema(db);
const app = await createApp({ env });

async function call(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  // ⚠️ 显式定型 —— payload 是 unknown，而 InjectOptions.payload 只接受
  //    string | Buffer | Readable；不定型的话 TS 匹配不到重载，res 会退化成 any。
  //    （不能用 Parameters<typeof app.inject>[0]：那是最后一个重载 inject() 的参数。）
  const res = await app.inject({
    method,
    url,
    headers,
    ...(payload !== undefined ? { payload } : {}),
  } as InjectOptions);
  return { status: res.statusCode, body: res.body };
}

/** 从登录响应里取 token（JSON.parse 返回 any，用泛型 helper 收敛） */
function readToken(body: string): string {
  const parsed = JSON.parse(body) as { data?: { token?: string } };
  return parsed.data?.token ?? '';
}

describe('多人模式下的认证', () => {
  it('⚠️ AUTH_MODE=multi 时 x-user-id 头【完全无效】', async () => {
    // 造一个真实用户（通过 dev 登录），拿到他的 token
    const login = await call('POST', '/api/auth/dev-login', { userId: 1 });
    expect(login.status).toBe(200);
    const token = readToken(login.body);

    // 带 token → 能读
    const withToken = await call('GET', '/api/meals?date=2026-12-15', undefined, {
      authorization: `Bearer ${token}`,
    });
    expect(withToken.status).toBe(200);

    // 带 x-user-id 头（没有 token）→ 必须 401，不能因为这个头就放行
    const withHeader = await call('GET', '/api/meals?date=2026-12-15', undefined, {
      'x-user-id': '1',
    });
    expect(withHeader.status).toBe(401);
  });

  it('无 token → 401（绝不静默落到默认用户）', async () => {
    for (const path of [
      '/api/meals?date=2026-12-15',
      '/api/profile',
      '/api/conditions',
      '/api/preferences/exercise',
      '/api/advice/today',
      '/api/weight',
    ]) {
      const r = await call('GET', path);
      expect(`${path} → ${r.status}`).toBe(`${path} → 401`);
    }
  });

  it('登录接口本身是公开的（不然谁也登不进来）', async () => {
    const r = await call('POST', '/api/auth/wechat', { code: 'dev:test-openid' });
    // 未配 appid/secret → 503（不是 401）
    expect(r.status).toBe(503);
  });

  it('健康检查是公开的（容器 HEALTHCHECK 不带 token）', async () => {
    const r = await call('GET', '/api/health');
    expect(r.status).toBe(200);
  });

  it('无效 token → 401（不静默降级到默认用户）', async () => {
    const r = await call('GET', '/api/profile', undefined, { authorization: 'Bearer nope' });
    expect(r.status).toBe(401);
  });

  it('登出后 token 立即失效', async () => {
    const login = await call('POST', '/api/auth/dev-login', { userId: 1 });
    const token = readToken(login.body);

    // ⚠️ 用 /api/auth/me 而不是 /api/profile —— 新建的测试库里用户还没有档案，
    //    GET /api/profile 会返回 404（"尚未设置档案"），跟 token 无关
    const before = await call('GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });
    expect(before.status).toBe(200);

    const out = await call('POST', '/api/auth/logout', undefined, {
      authorization: `Bearer ${token}`,
    });
    expect(out.status).toBe(200);

    const after = await call('GET', '/api/auth/me', undefined, {
      authorization: `Bearer ${token}`,
    });
    expect(after.status).toBe(401);
  });
});

describe('单用户模式的开发便利', () => {
  it('AUTH_MODE=single + 显式开关 → x-user-id 头生效', async () => {
    const singleDir = join(tmpdir(), `fitplan-single-${Date.now()}`);
    const singleEnv = loadEnv({
      NODE_ENV: 'test',
      DATA_DIR: singleDir,
      AUTH_MODE: 'single',
      ALLOW_DEV_USER_HEADER: 'true',
    });
    const singleDb = createDb({ dataDir: singleDir });
    await applySchema(singleDb);
    const singleApp = await createApp({ env: singleEnv });

    const res = await singleApp.inject({
      method: 'GET',
      url: '/api/meals?date=2026-12-15',
      headers: { 'x-user-id': '1' },
    });
    expect(res.statusCode).toBe(200);

    await singleApp.close();
    singleDb.close();
    rmSync(singleDir, { recursive: true, force: true });
  });
});

afterAll(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
