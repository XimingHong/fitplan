import type { Env } from '../env.js';
import { AppError } from '../lib/errors.js';

/**
 * 文本 LLM provider（Anthropic 兼容协议 → MiniMax-M3）
 *
 * ⚠️ 鉴权头是 `x-api-key`，用 `Authorization: Bearer` 会 401。
 * ⚠️ 静态的 system 部分放 system 参数 —— MiniMax 支持 prompt caching，
 *    重复调用时能命中缓存（省 token 钱和延迟）。
 */

export interface LlmRequest {
  /** 静态指令（放 system，走 prompt caching） */
  system: string;
  /** 本次请求的动态内容 */
  user: string;
  maxTokens?: number;
}

export interface LlmProvider {
  readonly model: string;
  complete(req: LlmRequest): Promise<string>;
}

export function createLlmProvider(env: Env): LlmProvider {
  const model = env.LLM_MODEL;

  return {
    model,

    async complete(req: LlmRequest): Promise<string> {
      if (env.LLM_API_KEY.trim().length === 0) {
        throw AppError.upstream('未配置 LLM_API_KEY');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), env.LLM_TIMEOUT_MS);

      try {
        const res = await fetch(`${env.LLM_BASE_URL.replace(/\/$/, '')}/v1/messages`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': env.LLM_API_KEY,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: req.maxTokens ?? env.LLM_MAX_TOKENS,
            system: req.system,
            messages: [{ role: 'user', content: req.user }],
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = await res.text();
          throw AppError.upstream(
            `LLM 调用失败：HTTP ${res.status}`,
            new Error(body.slice(0, 300)),
          );
        }

        const json = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
        };
        const text = (json.content ?? [])
          .filter((c) => c.type === 'text')
          .map((c) => c.text ?? '')
          .join('');
        if (text.trim().length === 0) {
          throw AppError.upstream('LLM 返回了空内容');
        }
        return text;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.name === 'AbortError') {
          throw AppError.upstream(`LLM 调用超时（${env.LLM_TIMEOUT_MS}ms）`);
        }
        throw AppError.upstream('LLM 调用失败', err);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
