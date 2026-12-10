import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, AppError } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { AuthService } from '../service/authService.js';

/**
 * 认证路由（微信小程序 + 多用户）
 */

/** token 有效期内的会话信息 */
export interface SessionView {
  userId: number;
  displayName: string;
  /** 是否已填档案 */
  hasProfile: boolean;
  /** 登录身份列表 */
  identities: Array<{ provider: string; providerUserId: string; unionId: string | null }>;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: { authService: AuthService },
): Promise<void> {
  const { authService } = deps;

  /**
   * 微信登录
   *
   * 小程序：wx.login() 拿到 code → POST 到这里 → 换 openid → 建/查用户 → 发 token
   */
  // ⚠️ auth: false —— 登录入口必须公开（还没 token 就来换 token）
  app.post('/api/auth/wechat', { config: { auth: false } }, async (request, reply) => {
    const body = z.object({ code: z.string().min(1).max(512) }).parse(request.body);
    const result = await authService.loginWithWechat(body.code);
    return reply.send(
      ok({
        token: result.token,
        userId: result.userId,
        displayName: result.displayName,
        isNewUser: result.isNewUser,
      }),
    );
  });

  /**
   * 开发模式登录：直接指定已有的 userId
   *
   * ⚠️ 生产环境禁用（authService 内部会抛 403）。
   */
  app.post('/api/auth/dev-login', { config: { auth: false } }, async (request, reply) => {
    const body = z.object({ userId: z.number().int().positive() }).parse(request.body);
    const result = authService.devLogin(body.userId);
    return reply.send(
      ok({
        token: result.token,
        userId: result.userId,
        displayName: result.displayName,
        isNewUser: false,
      }),
    );
  });

  /** 当前会话信息 */
  app.get('/api/auth/me', async (request) => {
    const ownerId = requireOwnerId(request);
    const view: SessionView = {
      userId: ownerId,
      displayName: '',
      hasProfile: false,
      identities: authService.listIdentities(ownerId),
    };
    return ok(view);
  });

  /** 登出（撤销 token） */
  app.post('/api/auth/logout', async (request) => {
    const auth = request.headers.authorization;
    const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (token.length === 0) throw AppError.validation('缺少 token');
    const revoked = authService.logout(token);
    return ok({ revoked });
  });
}
