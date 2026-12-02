import Fastify from 'fastify';

async function probe(name: string, build: (app: Fastify.FastifyInstance) => void): Promise<void> {
  const app = Fastify({ logger: false });
  build(app);
  app.get('/t', async () => ({ ok: true }));
  const res = await Promise.race([
    app.inject({ method: 'GET', url: '/t' }),
    new Promise<null>((r) => setTimeout(() => r(null), 3000)),
  ]);
  console.log(`  ${name}: ${res === null ? '❌ 挂起' : '✅ ' + res.statusCode}`);
  await app.close().catch(() => {});
}

await probe('A 无 hook', () => {});
await probe('B onRequest 同步赋值', (a) => {
  a.addHook('onRequest', (req) => {
    (req as unknown as { ownerId: number }).ownerId = 1;
  });
});
await probe('C onRequest 箭头表达式体', (a) => {
  a.addHook('onRequest', (req) => void ((req as unknown as { ownerId: number }).ownerId = 1));
});
await probe('D onRequest async', (a) => {
  a.addHook('onRequest', async (req) => {
    (req as unknown as { ownerId: number }).ownerId = 1;
  });
});
