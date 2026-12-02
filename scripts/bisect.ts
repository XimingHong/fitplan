import Fastify from 'fastify';
import { createDb } from '../server/src/db/connection.js';
import { createRepos } from '../server/src/db/context.js';

console.log('① 直连 repos...');
const db = createDb({ dataDir: './data' });
const repos = createRepos(db);
console.log('   listGlobal →', repos.food.listGlobal(1).length);
console.log('   exercise.search →', repos.exercise.search({ limit: 1 }).length);
db.close();

console.log('② 裸 Fastify + onRequest hook...');
const app = Fastify({ logger: false });
app.decorateRequest('ownerId', 0);
app.addHook('onRequest', (req) => {
  (req as unknown as { ownerId: number }).ownerId = 1;
});
app.get('/t', async () => ({ ok: true }));
const r = await app.inject({ method: 'GET', url: '/t' });
console.log('   status =', r.statusCode, r.body.slice(0, 60));
await app.close();
