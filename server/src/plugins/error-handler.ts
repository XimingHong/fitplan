import fp from 'fastify-plugin';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES, fail } from '../lib/errors.js';

/**
 * 统一错误处理
 *
 * ⚠️ 生产环境**不回显**内部错误细节（堆栈、SQL、密钥），
 *    只回错误码 + 可读消息；细节写进服务端日志。
 *
 * ⚠️ 错误处理器自身也必须保证【响应一定会结束】——
 *    如果这里再抛异常，请求就会永久挂起，客户端只能等到超时。
 *    所以用 try/catch 包住，最坏情况直接 `reply.raw.end()`。
 */
export const errorHandlerPlugin = fp(
  // ⚠️ 必须 async —— fp() 收到非 Promise 返回值会当成 callback 风格并等待 done()
  async (app): Promise<void> => {
    app.setErrorHandler(
      (err: FastifyError | AppError | ZodError, request: FastifyRequest, reply: FastifyReply) => {
        const isProd = process.env['NODE_ENV'] === 'production';

        try {
          // ① 业务异常
          if (err instanceof AppError) {
            if (err.httpStatus >= 500) {
              request.log.error({ err, code: err.code }, '业务异常');
            } else {
              request.log.warn({ code: err.code, msg: err.message }, '业务异常');
            }
            reply.status(err.httpStatus).send(fail(err.code, err.message, err.details));
            return;
          }

          // ② zod 参数校验
          if (err instanceof ZodError) {
            const detail = err.issues
              .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
              .join('; ');
            reply.status(400).send(fail(ERROR_CODES.VALIDATION_FAILED, `参数校验失败：${detail}`));
            return;
          }

          // ③ Fastify 自身的错误（body 过大、415 等）
          const status = err.statusCode ?? 500;
          if (status === 413) {
            reply.status(413).send(fail(ERROR_CODES.PAYLOAD_TOO_LARGE, '请求体过大'));
            return;
          }
          if (status === 415) {
            reply.status(415).send(fail(ERROR_CODES.UNSUPPORTED_MEDIA, '不支持的内容类型'));
            return;
          }
          if (status < 500) {
            reply.status(status).send(fail(ERROR_CODES.VALIDATION_FAILED, err.message));
            return;
          }

          // ④ 未知内部错误
          request.log.error({ err }, '未处理异常');
          reply
            .status(500)
            .send(
              fail(ERROR_CODES.INTERNAL, isProd ? '服务器内部错误' : `${err.name}: ${err.message}`),
            );
          return;
        } catch (handlerErr) {
          // 错误处理器自己出错 —— 至少要把响应结束掉，不能让请求挂死
          request.log.error({ handlerErr }, '错误处理器异常');
          if (!reply.sent) {
            reply.raw.statusCode = 500;
            reply.raw.end(
              JSON.stringify({ code: ERROR_CODES.INTERNAL, msg: '服务器内部错误', data: null }),
            );
          }
        }
      },
    );

    // 404 handler
    app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
      reply
        .status(404)
        .send(fail(ERROR_CODES.NOT_FOUND, `接口不存在：${request.method} ${request.url}`));
    });
  },
  { name: 'error-handler' },
);
