import { z } from 'zod';

/**
 * 环境变量校验
 *
 * ⚠️ fail fast：环境变量不对就【启动失败】，不要等到运行时才报错。
 *    密钥缺失导致的 500 很难排查，而启动失败一眼就能看出。
 */

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),

  /** 数据目录：SQLite 文件 + 上传照片 */
  DATA_DIR: z.string().default('./data'),

  /**
   * 反向代理的可信 IP。
   * ⚠️ 单用户自部署直连时留空。设成 true 会允许客户端伪造 X-Forwarded-For 绕过限流。
   */
  TRUST_PROXY: z.string().optional(),

  // ===== 文本 LLM（Anthropic 兼容协议）=====
  LLM_PROVIDER: z.enum(['anthropic', 'openai']).default('anthropic'),
  LLM_BASE_URL: z.string().default('https://api.minimaxi.com/anthropic'),
  LLM_API_KEY: z.string().default(''),
  LLM_MODEL: z.string().default('MiniMax-M3'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  LLM_MAX_TOKENS: z.coerce.number().int().positive().default(1500),

  /**
   * 建议来源分层（§9.1 / §13.3）
   *   llm  = LLM 写文案 + 规则算数字（H5 用）
   *   rule = 规则引擎生成全部建议，无 LLM 调用（小程序用，合规友好）
   */
  ADVICE_SOURCE: z.enum(['llm', 'rule']).default('llm'),

  /**
   * 认证模式
   *   single = 单用户自用：没有 token 时落到默认用户（本地 Docker / 自用 H5）
   *   multi  = 多用户：必须带 token，否则 401（微信小程序多人共用时用）
   *
   * ⚠️ 绝不能在 multi 模式下静默落到默认用户 —— 那等于谁都能读到默认用户的数据。
   */
  AUTH_MODE: z.enum(['single', 'multi']).default('single'),

  /**
   * 是否允许用 `x-user-id` 头切换用户（纯开发便利）
   *
   * ⚠️ 默认 false。
   *    ⚠️ **绝对不要在多人共用的部署上打开** ——
   *       这个头能让任何人读写任意用户的数据。
   *    ⚠️ 且只在 AUTH_MODE=single 且非生产环境时才生效（见 request-context.ts）。
   */
  ALLOW_DEV_USER_HEADER: z.enum(['true', 'false']).default('false'),

  // ===== 微信小程序登录 =====
  WECHAT_APP_ID: z.string().default(''),
  WECHAT_APP_SECRET: z.string().default(''),
  /**
   * 微信登录的【开发模拟】开关
   *
   * ⚠️ 开启后 `code` 形如 `dev:<openid>` 会直接当 openid 用（不联网），
   *    方便本地/测试跑通完整登录流程。
   * ⚠️ 生产环境【必须保持 false】—— 否则任何人都能伪造任意用户的身份。
   */
  WECHAT_DEV_MOCK: z.enum(['true', 'false']).default('false'),

  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_RECOGNIZE_MAX: z.coerce.number().int().positive().default(20),

  /** H5 跨域部署时填自己的域名；小程序无 Origin 头，不受影响 */
  CORS_ORIGINS: z.string().default(''),
});

export type Env = z.infer<typeof envSchema>;

/** 读取并校验环境变量（进程启动时调用一次） */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`环境变量校验失败：\n${issues}\n\n请复制 .env.example 为 .env 并填写。`);
  }
  return parsed.data;
}

/**
 * 是否已配置某个外部服务
 *
 * 用于「没有 key 也能启动」的场景 —— M3a 的只读接口不需要任何 API key，
 * 这样开发不被外部服务阻塞（§十四 M3a 的验收前提）。
 */
export function hasLlm(env: Env): boolean {
  // ⚠️ 防御：env 可能来自外部注入（测试/脚本），字段未必存在
  return (env.LLM_API_KEY ?? '').trim().length > 0;
}
