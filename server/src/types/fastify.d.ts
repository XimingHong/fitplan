import 'fastify';

declare module 'fastify' {
  /**
   * 路由是否需要认证
   *
   * - `false` → 公开路由（登录入口、健康检查），**跳过 ownerId 解析**
   * - 缺省（true）→ 需要 token 或开发环境的 x-user-id
   *
   * ⚠️ 登录接口必须标 `auth: false` —— 它本身就是「还没有 token」的入口。
   */
  interface FastifyContextConfig {
    auth?: boolean;
  }
  interface FastifyRouteConfig {
    auth?: boolean;
  }
}
