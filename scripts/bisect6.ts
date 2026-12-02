import Fastify from 'fastify';

async function probe(name: string, build: (app: Fastify.FastifyInstance) => void): Promise<void> {
  const app = Fastify({ logger: false });
  build(app);
  app.get('/t', async () => ({ ok: true }));
  const res = await Promise.race([
    app.inject({ method: 'GET', url: '/t' }),
    new Promise<null>((r) => setTimeout(() => r(null), 2500)),
  ]);
  console.log(`  ${name}: ${res === null ? '❌ 挂起' : '✅ ' + res.statusCode}`);
  await app.close().catch(() => {});
}

await probe('1 空同步 hook', (a) => {
  a.addHook('onRequest', () => {});
});
await probe('2 同步 hook 带参', (a) => {
  a.addHook('onRequest', (_req) => {
    /* noop */
  });
});
await probe('3 同步 hook 用 done', (a) => {
  a.addHook('onRequest', (_req, _reply, done) => {
    done();
  });
});
await probe('4 onRequest 不注册, 用 preParsing', (a) => {
  a.addHook('preParsing', async () => {});
});
