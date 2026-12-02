import type { Env } from '../env.js';
import { AppError } from '../lib/errors.js';

/**
 * 视觉模型 provider（OpenAI 兼容协议 → 阿里云百炼 qwen3.8-flash）
 *
 * ⚠️ 图片用 **base64 data URL 内联** —— 服务端不需要公网可达，
 *    也不会把用户的照片 URL 泄露给第三方。
 * ⚠️ Qwen3.8 默认开 thinking，要显式传 enable_thinking: false 才快/省。
 */

export interface VisionRequest {
  /** 图片的 base64（不含 data: 前缀） */
  imageBase64: string;
  /** 图片 MIME */
  mediaType: string;
  prompt: string;
  maxTokens?: number;
}

export interface VisionProvider {
  readonly model: string;
  recognize(req: VisionRequest): Promise<{ raw: string; latencyMs: number }>;
}

export function createVisionProvider(env: Env): VisionProvider {
  const model = env.VISION_MODEL;

  return {
    model,

    async recognize(req: VisionRequest): Promise<{ raw: string; latencyMs: number }> {
      if (env.VISION_API_KEY.trim().length === 0) {
        throw AppError.upstream('未配置 VISION_API_KEY');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), env.VISION_TIMEOUT_MS);
      const startedAt = Date.now();

      try {
        const res = await fetch(`${env.VISION_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${env.VISION_API_KEY}`,
          },
          body: JSON.stringify({
            model,
            max_tokens: req.maxTokens ?? env.VISION_MAX_TOKENS,
            // ⚠️ Qwen3.8 默认开 thinking —— 关掉更快更省
            enable_thinking: env.VISION_ENABLE_THINKING,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image_url',
                    image_url: { url: `data:${req.mediaType};base64,${req.imageBase64}` },
                  },
                  { type: 'text', text: req.prompt },
                ],
              },
            ],
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = await res.text();
          throw AppError.upstream(
            `视觉模型调用失败：HTTP ${res.status}`,
            new Error(body.slice(0, 300)),
          );
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = json.choices?.[0]?.message?.content ?? '';
        if (raw.trim().length === 0) {
          throw AppError.upstream('视觉模型返回了空内容');
        }

        return { raw, latencyMs: Date.now() - startedAt };
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.name === 'AbortError') {
          throw AppError.upstream(`视觉模型调用超时（${env.VISION_TIMEOUT_MS}ms）`);
        }
        throw AppError.upstream('视觉模型调用失败', err);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
