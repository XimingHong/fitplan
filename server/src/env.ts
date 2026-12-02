import { z } from 'zod';

/**
 * 环境变量校验
 *
 * ⚠️ fail fast：环境变量不对就【启动失败】，不要等到运行时才报错。
 *    密钥缺失导致的 500 很难排查，而启动失败一眼就能看出。
 */

/**
 * 环境变量里的布尔值（'true' / '1' → true）
 * ⚠️ 用 preprocess 而不是 transform + default —— zod v4 里
 *    `.transform().default(x)` 的 default 类型是【变换前】的类型，会报错。
 */
const booleanish = z.preprocess(
  (v) => (typeof v === 'string' ? v === 'true' || v === '1' : v),
  z.boolean(),
);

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

  // ===== 视觉模型（OpenAI 兼容协议）=====
  VISION_PROVIDER: z.enum(['openai', 'anthropic']).default('openai'),
  VISION_BASE_URL: z.string().default('https://dashscope.aliyuncs.com/compatible-mode/v1'),
  VISION_API_KEY: z.string().default(''),
  VISION_MODEL: z.string().default('qwen3.8-flash'),
  VISION_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  VISION_MAX_TOKENS: z.coerce.number().int().positive().default(2000),
  /**
   * Qwen3.8 系列 thinking 默认开启；关掉更快更省。
   * ⚠️ Qwen3-VL/3.6/3.5 必须关掉 thinking 才能用 structured output。
   */
  VISION_ENABLE_THINKING: booleanish.default(false),

  /**
   * 建议来源分层（§9.1 / §13.3）
   *   llm  = LLM 写文案 + 规则算数字（H5 用）
   *   rule = 规则引擎生成全部建议，无 LLM 调用（小程序用，合规友好）
   */
  ADVICE_SOURCE: z.enum(['llm', 'rule']).default('llm'),

  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_RECOGNIZE_MAX: z.coerce.number().int().positive().default(20),

  /** H5 跨域部署时填自己的域名；小程序无 Origin 头，不受影响 */
  CORS_ORIGINS: z.string().default(''),

  UPLOAD_DIR: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(20).default(5),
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

export function hasVision(env: Env): boolean {
  return (env.VISION_API_KEY ?? '').trim().length > 0;
}
