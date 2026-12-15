import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../lib/errors.js';
import type { AuthService } from '../service/authService.js';

/**
 * 请求上下文：注入 request.ownerId（多用户隔离的唯一入口）
 *
 * 解析顺序：
 *   1. Authorization: Bearer <token>   —— 微信登录 / 开发登录拿到的会话 token
 *   2. x-user-id 头                   —— ⚠️ 仅开发环境，生产环境必须禁用
 *   3. 默认用户（is_default = 1）       —— 仅 AUTH_MODE=single 时允许
 *
 * ⚠️ 规则六（§10.3.1）：x-user-id 在【生产环境必须忽略】，
 *    否则任何人可以传任意 user_id 直接读别人的数据。
 * ⚠️ AUTH_MODE=multi 时没有 token 一律 401 —— 绝不静默落到默认用户。
 */

declare module 'fastify' {
  interface FastifyRequest {
    ownerId: number;
  }
  interface FastifyInstance {
    authService: AuthService;
    authMode: 'single' | 'multi';
    allowDevUserHeader: boolean;
  }
}

/** 默认用户 id（与种子数据里的 user id=1 对应） */
const DEFAULT_OWNER_ID = 1;

interface ResolveDeps {
  authService: AuthService;
  authMode: 'single' | 'multi';
  /** 是否允许用 x-user-id 头切换用户（默认 false） */
  allowDevUserHeader: boolean;
}

async function resolveOwnerId(request: FastifyRequest, deps: ResolveDeps): Promise<number> {
  const isProd = process.env['NODE_ENV'] === 'production';

  // ① Bearer token（微信登录 / 开发登录拿到的会话）
  const auth = request.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token.length > 0) {
      const userId = deps.authService.resolveToken(token);
      if (userId !== null) return userId;
      // ⚠️ token 无效 —— 直接报错，不要静默降级（否则会掩盖认证 bug）
      throw AppError.unauthorized('登录已失效，请重新登录');
    }
  }

  // ② x-user-id 头 —— ⚠️ 只在【单用户模式 + 非生产环境】才认
  //
  //    ⚠️ 曾经的漏洞：条件只有 `NODE_ENV !== 'production'`。
  //       但"多人共用"是 AUTH_MODE=multi 决定的，不是 NODE_ENV 决定的 ——
  //       个人 VPS 上 NODE_ENV=development + AUTH_MODE=multi 的组合很常见，
  //       那样任何���加个 `x-user-id: 2` 就能读写别人的数据。
  //    所以必须同时满足两个条件：单用户模式 + 非生产。
  if (!isProd && deps.authMode === 'single' && deps.allowDevUserHeader) {
    const header = request.headers['x-user-id'];
    const value = Array.isArray(header) ? header[0] : header;
    if (value !== undefined) {
      const parsed = Number.parseInt(value, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }

  // ③ 默认用户 —— 仅单用户模式
  if (deps.authMode === 'single') return DEFAULT_OWNER_ID;

  throw AppError.unauthorized('未登录');
}

export const requestContextPlugin = fp(
  // ⚠️ 必须 async —— fastify-plugin 的 fp() 收到【非 Promise 的返回值】时
  //    会当成 callback 风格插件，一直等 done() 被调用 → 插件永不完成
  //    → app 永远不 ready → 所有请求挂起。
  async (app): Promise<void> => {
    app.decorateRequest('ownerId', 0);

    app.addHook('onRequest', async (request: FastifyRequest, _reply: FastifyReply) => {
      // ⚠️ 公开路由豁免认证 —— 登录接口本身就是「还没有 token」的入口，
      //    如果也走认证钩子，多用户模式下会永远 401，谁都登不进来。
      if (request.routeOptions.config?.['auth'] === false) {
        request.ownerId = DEFAULT_OWNER_ID;
        return;
      }
      request.ownerId = await resolveOwnerId(request, {
        authService: app.authService,
        authMode: app.authMode,
        allowDevUserHeader: app.allowDevUserHeader,
      });
    });
  },
  { name: 'request-context' },
);

/** 断言 ownerId 有效（防止 0 传进 SQL） */
export function requireOwnerId(request: FastifyRequest): number {
  if (!Number.isInteger(request.ownerId) || request.ownerId <= 0) {
    throw AppError.forbidden('无法确定当前用户');
  }
  return request.ownerId;
}
