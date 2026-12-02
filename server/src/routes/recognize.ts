import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok, AppError, ERROR_CODES } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import { processUploadedImage } from '../lib/image.js';
import type { RecognizeService } from '../service/recognizeService.js';
import type { Env } from '../env.js';

/**
 * 识别路由：拍照 + 自然语言（§8）
 *
 * ⚠️ 两条路径返回**同一套 items[] 结构**，前端确认页是同一个组件。
 */

export async function registerRecognizeRoutes(
  app: FastifyInstance,
  deps: { recognizeService: RecognizeService; env: Env },
): Promise<void> {
  const { recognizeService, env } = deps;

  /**
   * 拍照识别
   *
   * ⚠️ 上传安全由 lib/image.ts 的 8 道防线负责（magic bytes / SVG 拒绝 /
   *    解压炸弹防护 / 服务端生成文件名 …）。这里只负责取文件与限流。
   */
  app.post(
    '/api/recognize/photo',
    {
      // 识别是花钱的接口 —— 单独更严的限流
      config: { rateLimit: { max: env.RATE_LIMIT_RECOGNIZE_MAX, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      requireOwnerId(request);

      const file = await request.file();
      if (!file) {
        throw new AppError(ERROR_CODES.VALIDATION_FAILED, 400, '没有收到文件');
      }

      // ⚠️ 读进内存（限制 5MB，multipart 的 limits.fileSize 兜底）
      const raw = await file.toBuffer();

      const processed = await processUploadedImage(raw, {
        uploadDir: env.UPLOAD_DIR ?? `${env.DATA_DIR}/uploads`,
        datePrefix: new Date().toISOString().slice(0, 10),
      });

      const result = await recognizeService.recognizeFromPhoto(
        processed.buffer.toString('base64'),
        processed.mime,
      );

      return reply.send(
        ok({
          items: result.items,
          photoPath: processed.relativePath,
          originalBytes: processed.originalBytes,
          processedBytes: processed.processedBytes,
          width: processed.width,
          height: processed.height,
          latencyMs: result.latencyMs,
          model: result.model,
        }),
      );
    },
  );

  /** 自然语言识别（复用同一条链路） */
  app.post('/api/recognize/text', async (request, reply) => {
    requireOwnerId(request);
    const body = z.object({ text: z.string().min(1).max(500) }).parse(request.body);

    const result = await recognizeService.recognizeFromText(body.text);
    return reply.send(ok({ items: result.items, model: result.model }));
  });
}
