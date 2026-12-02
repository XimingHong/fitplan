import { createPinia } from 'pinia';
import { createPersistedState } from 'pinia-plugin-persistedstate';
import type { App } from 'vue';

/**
 * Pinia 初始化
 *
 * ⚠️ persistedstate 默认用 localStorage —— 微信小程序【没有】localStorage，
 *    会直接抛 `TypeError: Cannot read property 'localStorage' of undefined`。
 *    必须换成 uni.setStorageSync 适配。
 */
export function setupPinia(app: App): void {
  const pinia = createPinia();

  // ⚠️ persistedstate v4 的全局 storage 配置方式：
  //    插件本身只接受 Storage 接口；uni 的同步 API 语义不同，要包一层适配
  const uniStorage: Storage = {
    getItem: (key: string): string | null => {
      const v: unknown = uni.getStorageSync(key);
      if (v === '' || v === undefined || v === null) return null;
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    setItem: (key: string, value: unknown) => {
      uni.setStorageSync(key, value);
    },
    removeItem: (key: string) => {
      uni.removeStorageSync(key);
    },
    clear: () => {
      uni.clearStorageSync();
    },
    key: (index: number) => {
      const info = uni.getStorageInfoSync();
      return info.keys[index] ?? null;
    },
    get length(): number {
      return uni.getStorageInfoSync().keys.length;
    },
  };

  // ⚠️ v4 里 `piniaPluginPersistedstate`（默认导出）只认 localStorage；
  //    要换 storage 必须用 `createPersistedState({ storage })` 拿到插件工厂。
  pinia.use(
    createPersistedState({
      storage: uniStorage,
    }),
  );

  app.use(pinia);
}
