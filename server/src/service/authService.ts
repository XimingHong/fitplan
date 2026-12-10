import { randomBytes } from 'node:crypto';
import type { Db } from '../db/connection.js';
import { AppError, ERROR_CODES } from '../lib/errors.js';
import type { Env } from '../env.js';

/**
 * 认证服务（微信小程序 + 多用户）
 *
 * 流程：
 *   小程序 wx.login() → code
 *     → POST /api/auth/wechat { code }
 *     → 后端调 jscode2session 拿 openid
 *     → 查 user_identity(provider='wechat', provider_user_id=openid)
 *        命中 → 用该 user；未命中 → 建 user + identity
 *     → 生成随机 token 存 auth_session（可撤销）
 *     → 返回 { token, userId, displayName }
 *   后续请求带 Authorization: Bearer <token>
 *
 * ⚠️ A. 多用户模式（AUTH_MODE=multi）下没有 token 一律 401 ——
 *    绝不能像单用户模式那样静默落到默认用户，否则任何人都能读到别人的数据。
 * ⚠️ B. 开发模式下 `code` 形如 `dev:<openid>` 时直接当 openid 用（不联网），
 *    这样本地和单测都能跑通完整流程；但【生产环境禁用】这个后门。
 */

export type AuthProvider = 'wechat' | 'local' | 'phone';

export interface LoginResult {
  token: string;
  userId: number;
  displayName: string;
  /** true = 这次是新用户（前端可引导去填档案） */
  isNewUser: boolean;
}

/** 会话有效期（天） */
const SESSION_TTL_DAYS = 30;

export interface AuthServiceDeps {
  db: Db;
  env: Env;
}

export function createAuthService(deps: AuthServiceDeps) {
  const { db, env } = deps;

  /** 生成 token（32 字节随机 hex） */
  const issueToken = (userId: number, provider: AuthProvider): string => {
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000).toISOString();
    db.prepare(
      `INSERT INTO auth_session (token, user_id, provider, expires_at, created_at)
       VALUES (?, ?, ?, ?, datetime('now','localtime'))`,
    ).run(token, userId, provider, expires);
    return token;
  };

  /** token → userId（过期/不存在 → null） */
  const resolveToken = (token: string): number | null => {
    const row = db
      .prepare(
        `SELECT s.user_id FROM auth_session s
         WHERE s.token = ? AND s.expires_at > datetime('now','localtime')`,
      )
      .get(token) as { user_id: number } | undefined;
    return row?.user_id ?? null;
  };

  /** 撤销 token */
  const logout = (token: string): boolean =>
    db.prepare('DELETE FROM auth_session WHERE token = ?').run(token).changes > 0;

  /** 清理过期会话 */
  const purgeExpired = (): number =>
    db.prepare(`DELETE FROM auth_session WHERE expires_at <= datetime('now','localtime')`).run()
      .changes;

  /**
   * 微信 code → openid
   *
   * 优先调官方 jscode2session；未配置 appid/secret 时，
   * 开发模式支持 `code = dev:<openid>` 直接构造（生产禁用）。
   */
  const resolveOpenId = async (
    code: string,
  ): Promise<{ openid: string; unionId: string | null }> => {
    // ⚠️ dev: 后门由【显式开关】控制（WECHAT_DEV_MOCK），
    //    不用 NODE_ENV 判断 —— 容器里 NODE_ENV=production 但本地测试仍需要它。
    //    生产部署时必须确保 WECHAT_DEV_MOCK=false。
    const devMock = env.WECHAT_DEV_MOCK === 'true';
    if (devMock && code.startsWith('dev:')) {
      const openid = code.slice('dev:'.length).trim();
      if (openid.length > 0) return { openid, unionId: null };
    }

    const appId = env.WECHAT_APP_ID;
    const secret = env.WECHAT_APP_SECRET;
    if (!appId || !secret) {
      throw new AppError(
        ERROR_CODES.UPSTREAM_UNAVAILABLE,
        503,
        '未配置 WECHAT_APP_ID / WECHAT_APP_SECRET，无法进行微信登录',
      );
    }

    const url =
      'https://api.weixin.qq.com/sns/jscode2session' +
      `?appid=${encodeURIComponent(appId)}` +
      `&secret=${encodeURIComponent(secret)}` +
      `&js_code=${encodeURIComponent(code)}` +
      '&grant_type=authorization_code';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      const json = (await res.json()) as {
        openid?: string;
        unionid?: string;
        errcode?: number;
        errmsg?: string;
      };
      if (!json.openid) {
        throw AppError.badGateway(
          `微信登录失败：${json.errcode ?? 'unknown'} ${json.errmsg ?? ''}`,
        );
      }
      return { openid: json.openid, unionId: json.unionid ?? null };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw AppError.badGateway('调用微信 jscode2session 失败', err);
    } finally {
      clearTimeout(timer);
    }
  };

  /**
   * 微信登录
   *
   * 幂等：同一个 openid 重复登录返回同一个 user（只是换 token）。
   */
  const loginWithWechat = async (code: string): Promise<LoginResult> => {
    const { openid, unionId } = await resolveOpenId(code);

    const existing = db
      .prepare(
        `SELECT user_id FROM user_identity WHERE provider = 'wechat' AND provider_user_id = ?`,
      )
      .get(openid) as { user_id: number } | undefined;

    if (existing) {
      const userId = existing.user_id;
      const displayName = getDisplayName(userId);
      // 刷新 union_id（微信可能后补）
      if (unionId) {
        db.prepare(
          `UPDATE user_identity SET union_id = ? WHERE provider='wechat' AND provider_user_id = ?`,
        ).run(unionId, openid);
      }
      return { token: issueToken(userId, 'wechat'), userId, displayName, isNewUser: false };
    }

    // 新用户
    const userId = createUser(`微信用户-${openid.slice(-6)}`);
    db.prepare(
      `INSERT INTO user_identity (user_id, provider, provider_user_id, union_id, created_at)
       VALUES (?, 'wechat', ?, ?, datetime('now','localtime'))`,
    ).run(userId, openid, unionId);

    return {
      token: issueToken(userId, 'wechat'),
      userId,
      displayName: getDisplayName(userId),
      isNewUser: true,
    };
  };

  /** 建一个内部用户 */
  const createUser = (displayName: string): number => {
    // ⚠️ username 留空 —— 微信用户没有本地用户名
    const info = db
      .prepare(
        `INSERT INTO user (username, display_name, is_default, created_at)
         VALUES (NULL, ?, 0, datetime('now','localtime'))`,
      )
      .run(displayName);
    return Number(info.lastInsertRowid);
  };

  const getDisplayName = (userId: number): string => {
    const row = db.prepare('SELECT display_name FROM user WHERE id = ?').get(userId) as
      { display_name: string } | undefined;
    return row?.display_name ?? `用户${userId}`;
  };

  /**
   * 开发模式登录：直接指定已有的 userId
   *
   * ⚠️ 生产环境禁用（否则任何人都能当任意用户）。
   */
  const devLogin = (userId: number): LoginResult => {
    if (env.NODE_ENV === 'production') {
      throw AppError.forbidden('开发模式登录在生产环境已禁用');
    }
    const exists = db.prepare('SELECT id FROM user WHERE id = ?').get(userId);
    if (!exists) throw AppError.notFound(`用户 ${userId} 不存在`);
    return {
      token: issueToken(userId, 'local'),
      userId,
      displayName: getDisplayName(userId),
      isNewUser: false,
    };
  };

  /** 该用户已有的登录身份 */
  const listIdentities = (
    userId: number,
  ): Array<{
    provider: string;
    providerUserId: string;
    unionId: string | null;
  }> => {
    const rows = db
      .prepare(
        'SELECT provider, provider_user_id, union_id FROM user_identity WHERE user_id = ? ORDER BY id',
      )
      .all(userId) as Array<{
      provider: string;
      provider_user_id: string;
      union_id: string | null;
    }>;
    return rows.map((r) => ({
      provider: r.provider,
      providerUserId: r.provider_user_id,
      unionId: r.union_id,
    }));
  };

  return {
    loginWithWechat,
    devLogin,
    issueToken,
    resolveToken,
    logout,
    purgeExpired,
    listIdentities,
    createUser,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
