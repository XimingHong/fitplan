import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, type Env } from './env.js';
import { createDb } from './db/connection.js';
import { ensureSchema } from './db/migrate.js';
import { createAuthService } from './service/authService.js';
import { createRepos } from './db/context.js';
import { errorHandlerPlugin } from './plugins/error-handler.js';
import { requestContextPlugin } from './plugins/request-context.js';
import { routes } from './routes/index.js';

/**
 * Fastify 应用组装
 *
 * ⚠️ 插件注册顺序很重要（见下方注释），改顺序前先读 §3.4。
 */

export interface CreateAppOptions {
  env?: Env;
  /** 是否注册静态文件（H5 产物） */
  serveStatic?: boolean;
}

export async function createApp(options: CreateAppOptions = {}): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();

  const db = createDb({ dataDir: env.DATA_DIR });

  // 自举建表 —— Docker 里没有 tsx 跑独立迁移脚本，服务必须能自己把表建出来
  const schemaCreated = await ensureSchema(db);
  if (schemaCreated) {
    process.stdout.write('✅ 数据库表已自动创建\n');
  }

  const app = Fastify({
    // ⚠️ Node HTTP 解析器层的错误（非法请求行、请求头超限等）
    //    发生在 Fastify 的【路由之前】→ 走不到 setErrorHandler，
    //    默认会返回 Fastify 自己的 {"error":"Bad Request",...} 格式，
    //    破坏本项目统一的 {code, msg, data} 契约。
    //    典型触发：URL 里带【未编码的原始 UTF-8 字节】（浏览器不会这么发，
    //    但手写 curl / 第三方脚本会）。
    clientErrorHandler(_err, socket) {
      if (socket.writable) {
        socket.end(
          `HTTP/1.1 400 Bad Request\r\nContent-Type: application/json; charset=utf-8\r\n` +
            `Connection: close\r\n\r\n` +
            JSON.stringify({
              code: 40001,
              msg: '请求格式错误（URL 里的中文等特殊字符需要 URL 编码）',
              data: null,
            }),
        );
      }
    },
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
      // ⚠️ Fastify 默认的 req serializer 不输出 headers/body，
      //    所以 pino 的 redact.paths 对请求头【无效】。这里自定义 serializer，
      //    主动剔除敏感头（事实 #5）。
      serializers: {
        req(request) {
          const headers = { ...request.headers } as Record<string, unknown>;
          for (const key of Object.keys(headers)) {
            const lower = key.toLowerCase();
            if (
              lower === 'authorization' ||
              lower === 'x-api-key' ||
              lower === 'cookie' ||
              lower === 'x-user-id'
            ) {
              headers[key] = '[redacted]';
            }
          }
          return { method: request.method, url: request.url, headers };
        },
      },
    },
    bodyLimit: 1024 * 1024, // 1 MiB（JSON body）
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY : false,
    requestIdHeader: 'x-request-id',
    genReqId: () => crypto.randomUUID(),
  });

  // 装饰器：把 env / db / repos 挂到 app 上，路由通过 app.xxx 取
  app.decorate('env', env);
  app.decorate('db', db);
  app.decorate('repos', createRepos(db));

  // ① 错误处理 —— 必须最先注册，后续所有插件的异常才有统一出口
  await app.register(errorHandlerPlugin);

  // ② 请求上下文（ownerId）
  //    ⚠️ authService / authMode 必须在 register 之前 decorate ——
  //    request-context 的 onRequest hook 里要用它们解析 token
  app.decorate('authService', createAuthService({ db, env }));
  app.decorate('authMode', env.AUTH_MODE);
  app.decorate('allowDevUserHeader', env.ALLOW_DEV_USER_HEADER === 'true');
  await app.register(requestContextPlugin);

  // ③ 安全响应头
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"], // uni-app 产物有内联 style
        imgSrc: ["'self'", 'data:', 'blob:'], // 图片预览用 blob:
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false, // uni-app H5 需要跨域加载静态资源
    hsts:
      env.NODE_ENV === 'production'
        ? { maxAge: 31536000, includeSubDomains: true, preload: false }
        : false,
  });

  // ④ CORS —— ⚠️ 必须在 rate-limit 之前，
  //    否则浏览器发 OPTIONS 预检会被限流拦成 429，真正的 POST 也发不出去
  await app.register(cors, {
    origin(origin, cb) {
      // ⚠️ 小程序请求【没有 Origin 头】→ origin 是 undefined，必须放行
      if (!origin) {
        cb(null, true);
        return;
      }
      const allowed = env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowed.length === 0 || allowed.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('CORS origin not allowed'), false);
    },
    credentials: true,
  });

  // ⑤ 限流 —— 放在业务路由之前，
  //    这样限流能在【处理之前】拦掉（取消拍照识别后没有文件上传，这里不需要额外考虑大文件）
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_GLOBAL_MAX,
    timeWindow: '1 minute',
    // keyGenerator 用真实 IP（trustProxy 已正确配置时 request.ip 才是真实客户端）
    keyGenerator: (request) => request.ip,
  });

  // ⑦ 静态文件（H5 产物）—— 可选
  const webDist = resolve(process.cwd(), 'web/dist/build/h5');
  if ((options.serveStatic ?? true) && existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      index: ['index.html'],
      list: false, // 绝不开放目录列表
      maxAge: '365d',
      immutable: true,
      // ⚠️ HTML 入口【不能】长缓存
      //    带 hash 的 /assets/* 可以永久缓存，但 index.html 不行 ——
      //    浏览器缓存了旧的 index.html 就会一直加载旧版本的 JS，
      //    表现为「白屏 / 接口 404」，而且刷新也救不回来（要强刷）。
      setHeaders(reply, filePath) {
        if (filePath.endsWith('.html')) {
          reply.header('cache-control', 'no-cache, must-revalidate');
        }
      },
    });
  }

  // ⑧ 业务路由 —— 最后
  await app.register(routes);

  return app;
}
