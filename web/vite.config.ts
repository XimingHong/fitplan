import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import uni from '@dcloudio/vite-plugin-uni';

/**
 * uni-app 构建配置
 *
 * ⚠️ shared/ 的跨目录引用必须**双写**：
 *    - tsconfig.json 的 paths → 给 TS 类型检查
 *    - 这里的 resolve.alias → 给 vite 打包
 *    只写一处会导致：类型检查通过但打包报模块找不到，或反之。
 *
 *    微信小程序构建时 shared 代码会被编译进 common/vendor.js（产物自包含），
 *    所以不需要额外的拷贝脚本。
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiTarget = env['VITE_API_PROXY_TARGET'] ?? 'http://127.0.0.1:3000';

  return {
    plugins: [uni()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@fit/shared': fileURLToPath(new URL('../shared/src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      proxy: {
        // H5 开发期的跨域：走 vite proxy，前端只用相对路径 /api
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      // ⚠️ 生产构建必须关掉 sourcemap，否则源码会泄露到线上
      sourcemap: false,
      target: 'es2015',
    },
  };
});
