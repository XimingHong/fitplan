/**
 * 前端配置
 *
 * ⚠️ VITE_API_BASE 是【服务器 origin】，不是接口路径前缀！
 *    接口路径本身已带 `/api`（见 api/index.ts），所以这里不能再加一次 `/api`，
 *    否则会拼成 `/api/api/profile` → 404。
 *
 *   - H5 开发/生产（与 API 同源）：留空 → 请求 `/api/xxx` → 同源
 *     开发时 vite proxy 把 `/api` 转发到 :3000（见 vite.config.ts）
 *   - 小程序：填完整域名（微信要求 HTTPS + 域名白名单）→ `https://api.x.com/api/xxx`
 */
const env: ImportMetaEnv = import.meta.env;

export const config = {
  /** 运行环境 */
  isDev: env.DEV,
  /** 平台：'h5' | 'mp-weixin' | ... */
  platform: (env.UNI_PLATFORM ?? 'h5') as string,

  /** 服务器 origin —— 同源时留空；末尾不带斜杠 */
  apiBase: (env.VITE_API_BASE ?? '').replace(/\/$/, ''),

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
