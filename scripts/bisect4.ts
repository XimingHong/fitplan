import Fastify from 'fastify';
import fp from 'fastify-plugin';

async function test(name: string, build: (app: Fastify.FastifyInstance) => void): Promise<void> {
  const app = Fastify({ logger: false });
  build(app);
  app.get('/t', async () => ({ ok: true }));
  const timer = setTimeout(() => {
    console.log(`  ${name}: ❌ 挂起`);
    void app.close();
  }, 4000);
  try {
    const res = await app.inject({ method: 'GET', url: '/t' });
    console.log(`  ${name}: ✅ ${res.statusCode}`);
  } catch (e) {
    console.log(`  ${name}: ❌ ${String(e).slice(0, 90)}`);
  }
  clearTimeout(timer);
  await app.close();
}

await test('decorateRequest(primitive)', (a) => {
  a.decorateRequest('ownerId', 0);
});
await test('onRequest hook only', (a) => {
  a.addHook('onRequest', (req) => {
    (req as unknown as { ownerId: number }).ownerId = 1;
  });
});
await test('fp + async + decorateRequest', (a) => {
  void a.register(
    fp(
      async (app) => {
        app.decorateRequest('ownerId', 0);
      },
      { name: 'x' },
    ),
  );
});
await test('fp + async + hook', (a) => {
  void a.register(
    fp(
      async (app) => {
        app.addHook('onRequest', (req) => {
          (req as unknown as { ownerId: number }).ownerId = 1;
        });
      },
      { name: 'y' },
    ),
  );
});
