/// <reference types="vite/client" />

declare module '*.vue' {
  import { DefineComponent } from 'vue';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/ban-types
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base —— H5 开发用相对路径走 vite proxy；小程序/生产用完整域名 */
  readonly VITE_API_BASE?: string;
  /** vite proxy 的后端地址（仅开发期用） */
  readonly VITE_API_PROXY_TARGET?: string;
  readonly VITE_APP_ENV?: 'dev' | 'prod';
  /** 电脑的 mDNS 主机名（不含 .local）—— 真机调试时跨网络不变 */
  readonly VITE_API_HOST?: string;
  /** 后端端口 */
  readonly VITE_API_PORT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
  /** uni-app 编译期注入的平台标识 */
  readonly UNI_PLATFORM?: string;
}
