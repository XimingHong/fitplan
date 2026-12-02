import { createApp } from '../server/src/app.js';
import { loadEnv } from '../server/src/env.js';

const app = await createApp({
  env: loadEnv({ ...process.env, NODE_ENV: 'test', DATA_DIR: './data' }),
});
try {
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  console.log('status =', res.statusCode);
  console.log('body =', res.body.slice(0, 800));
} catch (e) {
  console.log('THROWN:', e);
}
await app.close();
