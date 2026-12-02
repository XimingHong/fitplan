/**
 * 前端配置
 *
 * ⚠️ H5 与小程序用同一套代码，但 baseURL 不同：
 *   - H5 开发：相对路径 `/api`，走 vite proxy（见 vite.config.ts）
 *   - 小程序：必须填完整域名（微信要求 HTTPS + 域名白名单）
 *   - H5 生产：填完整域名
 */
const env: ImportMetaEnv = import.meta.env;

export const config = {
  /** 运行环境 */
  isDev: env.DEV,
  /** 平台：'h5' | 'mp-weixin' | ... */
  platform: (env.UNI_PLATFORM ?? 'h5') as string,

  /** API base —— 末尾不带斜杠 */
  apiBase: (env.VITE_API_BASE ?? '/api').replace(/\/$/, ''),

  /** 上传接口的完整地址（multipart 不能走 proxy 的某些限制） */
  get uploadUrl(): string {
    return `${this.apiBase}/api/recognize/photo`;
  },

  /** 各平台的主色（小程序不支持 CSS 变量时用） */
  brandColor: '#2E7D32',
  accentColor: '#FF6F3C',
} as const;

/** 拼接完整 URL */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = config.apiBase;
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}
