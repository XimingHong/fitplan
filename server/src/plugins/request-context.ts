import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../lib/errors.js';

/**
 * 请求上下文：注入 request.ownerId（多用户隔离的唯一入口）
 *
 * 解析顺序：
 *   1. Authorization: Bearer <token>   —— 将来接微信登录（token → user）
 *   2. x-user-id 头                   —— ⚠️ 仅开发环境，生产环境必须禁用
 *   3. 默认用户（is_default = 1）
 *
 * ⚠️ 规则六（§10.3.1）：x-user-id 在【生产环境必须忽略】，
 *    否则任何人可以传任意 user_id 直接读别人的数据。
 */

declare module 'fastify' {
  interface FastifyRequest {
    ownerId: number;
  }
}

/** 默认用户 id（与种子数据里的 user id=1 对应） */
const DEFAULT_OWNER_ID = 1;

function resolveOwnerId(request: FastifyRequest): number {
  const isProd = process.env['NODE_ENV'] === 'production';

  // ① Bearer token（预留：将来接微信登录时在这里换成 token → user_id）
  const auth = request.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    // TODO: 解析 token → ownerId。接微信登录前先不实现，未识别的 token 视为无效。
    if (token.length > 0 && !isProd) {
      const parsed = Number.parseInt(token, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }

  // ② x-user-id 头 —— ⚠️ 生产环境禁用
  if (!isProd) {
    const header = request.headers['x-user-id'];
    const value = Array.isArray(header) ? header[0] : header;
    if (value !== undefined) {
      const parsed = Number.parseInt(value, 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }

  // ③ 默认用户
  return DEFAULT_OWNER_ID;
}

export const requestContextPlugin = fp(
  // ⚠️ 必须 async —— fastify-plugin 的 fp() 收到【非 Promise 的返回值】时
  //    会当成 callback 风格插件，一直等 done() 被调用 → 插件永不完成
  //    → app 永远不 ready → 所有请求挂起。
  async (app): Promise<void> => {
    app.decorateRequest('ownerId', 0);

    // ⚠️ 必须 async —— Fastify 的 hookRunner 只在返回值是 Promise 时才继续链条
    //    （`if (result && typeof result.then === 'function')`）。
    //    写同步 hook 且不调 next() → 链条停住 → 请求永久挂起（实测）。
    app.addHook('onRequest', async (request: FastifyRequest, _reply: FastifyReply) => {
      request.ownerId = resolveOwnerId(request);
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
