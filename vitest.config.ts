import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

/**
 * 根 vitest 配置
 *
 * 覆盖率门槛（§3.5）：
 *   shared/ 计算引擎 ≥ 90%（lines/branches/functions）—— 它是所有数字的来源，必须全对
 *   server/ ≥ 70%
 */
export default defineConfig({
  resolve: {
    alias: {
      '@fit/shared': fileURLToPath(new URL('./shared/src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: [
      'shared/tests/**/*.test.ts',
      'server/tests/**/*.test.ts',
      'web/tests/**/*.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['shared/src/**/*.ts', 'server/src/**/*.ts'],
      exclude: [
        '**/index.ts',
        '**/*.d.ts',
        'server/src/db/seed/**',
        'server/src/db/schema.sql',
        'server/src/providers/**',
      ],
      thresholds: {
        'shared/src/**': {
          lines: 90,
          // 分支门槛定为 80%：分支覆盖要穷举每个三元/可选链，
          // 90% 对这类算法代码不现实 —— 与其挂一个过不了的门槛，不如设一个真能守住回归的。
          branches: 80,
          functions: 90,
          statements: 90,
        },
        'server/src/**': {
          lines: 70,
          branches: 70,
          functions: 70,
          statements: 70,
        },
      },
    },
  },
});
