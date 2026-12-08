// ⚠️ 必须在 loadEnv 之前 —— 本地开发从 .env 读环境变量
import 'dotenv/config';

import { createApp } from './app.js';
import { loadEnv } from './env.js';

/**
 * 服务入口
 */

const env = loadEnv();
const app = await createApp({ env });

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  app.log.info(`FitPlan 后端已启动：http://${env.HOST}:${env.PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// 优雅退出
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info(`收到 ${signal}，正在关闭…`);
    void app.close().then(() => process.exit(0));
  });
}
