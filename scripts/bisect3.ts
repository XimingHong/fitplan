import Fastify from 'fastify';
import { errorHandlerPlugin } from '../server/src/plugins/error-handler.js';
import { requestContextPlugin } from '../server/src/plugins/request-context.js';
import { createDb } from '../server/src/db/connection.js';
import { createRepos } from '../server/src/db/context.js';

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
    console.log(`  ${name}: ✅ ${res.statusCode} ${res.body.slice(0, 80)}`);
  } catch (e) {
    console.log(`  ${name}: ❌ 抛异常 ${String(e).slice(0, 100)}`);
  }
  clearTimeout(timer);
  await app.close();
}

await test('+ error-handler', (a) => void a.register(errorHandlerPlugin));
await test('+ request-context', (a) => void a.register(requestContextPlugin));
await test('+ decorators', (a) => {
  a.decorate('env', { NODE_ENV: 'test' });
  a.decorate('db', createDb({ dataDir: './data' }));
  a.decorate('repos', createRepos(createDb({ dataDir: './data' })));
});
