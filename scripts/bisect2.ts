import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';

async function test(name: string, build: (app: Fastify.FastifyInstance) => void): Promise<void> {
  const app = Fastify({ logger: false });
  build(app);
  app.get('/t', async () => ({ ok: true }));
  const timer = setTimeout(() => {
    console.log(`  ${name}: ❌ 挂起（5s 超时）`);
    void app.close();
  }, 5000);
  try {
    const res = await app.inject({ method: 'GET', url: '/t' });
    console.log(`  ${name}: ✅ ${res.statusCode}`);
  } catch (e) {
    console.log(`  ${name}: ❌ 抛异常 ${String(e).slice(0, 80)}`);
  }
  clearTimeout(timer);
  await app.close();
}

await test('裸 Fastify', () => {});
await test('helmet', (a) => void a.register(helmet, { contentSecurityPolicy: false }));
await test('cors', (a) => void a.register(cors, { origin: (o, cb) => cb(null, true) }));
await test('rate-limit', (a) =>
  void a.register(rateLimit, { global: true, max: 100, timeWindow: '1 minute' }));
await test('multipart', (a) =>
  void a.register(multipart, { limits: { fileSize: 5 * 1024 * 1024 } }));
