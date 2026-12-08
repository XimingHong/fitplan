import { defineConfig } from 'tsup';

/**
 * 生产构建
 *
 * ⚠️ noExternal: ['@fit/shared'] —— shared 是 workspace 内的 TS 源码，
 *    必须让它被打进产物，而不是在运行时去 node_modules 里找（那里没有编译过的 JS）。
 */
export default defineConfig({
  entry: ['src/index.ts', 'src/db/seed/run.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  dts: false,
  sourcemap: true,
  clean: true,
  noExternal: ['@fit/shared'],
  banner: { js: "import 'dotenv/config';" },
});
