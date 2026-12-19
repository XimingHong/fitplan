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

/**
 * 各平台的 API 默认 origin
 *
 * ⚠️ 微信小程序的 `wx.request` **不接受相对 URL**，必须是完整域名。
 *    开发者工具模拟器跑在宿主机上，所以默认用 127.0.0.1:3000（配合
 *    manifest 里的 urlCheck:false，模拟器不会校验域名）。
 *    真机预览/发布时必须改成已备案的 HTTPS 域名。
 *
 * ⚠️ 用条件编译而不是读 UNI_PLATFORM —— vite 只注入 VITE_* 变量，
 *    `import.meta.env.UNI_PLATFORM` 在构建产物里是 undefined。
 */
/**
 * 各平台的 API 默认 origin
 *
 * ⚠️ 微信小程序的 `wx.request` **不接受相对 URL**，必须是完整域名。
 *    开发者工具模拟器跑在宿主机上，所以默认用 127.0.0.1:3000（配合
 *    manifest 里的 urlCheck:false，模拟器不会校验域名）。
 *    真机预览/发布时必须改成已备案的 HTTPS 域名。
 *
 * ⚠️ 用条件编译而不是读 UNI_PLATFORM —— vite 只注入 VITE_* 变量，
 *    `import.meta.env.UNI_PLATFORM` 在构建产物里是 undefined。
 *
 * ⚠️ 用 IIFE 包起来：条件编译在构建期只保留其中一个 return，
 *    但 TS 和 ESLint 看的是【未预处理的源码】—— 两个平级的 const 会报
 *    "Cannot redeclare block-scoped variable"，包进函数作用域就没这问题。
 */
const DEFAULT_API_BASE = ((): string => {
  // #ifdef MP-WEIXIN
  // ⚠️ 小程序的 wx.request 不接受相对 URL —— 必须是完整域名
  // ⚠️ 默认的 127.0.0.1 只在【开发者工具模拟器】里有效（模拟器跑在电脑上）；
  //    真机调试时 127.0.0.1 指的是【手机自己】，连不上电脑。
  //    真机调试请用 `bash scripts/build-mp.sh` 构建 —— 它会自动探测电脑的局域网 IP。
  return env.VITE_API_BASE || 'http://127.0.0.1:3000';
  // #endif
  // #ifndef MP-WEIXIN
  return '';
  // #endif
})();

/**
 * API 候选地址（按顺序探测，第一个能通的就是它）
 *
 * ⚠️ 为什么要有多个候选 —— 真机调试时最容易踩的坑：
 *    电脑换了 WiFi，局域网 IP 就变了，产物里写死的地址直接失效，
 *    手机上表现为"网络连接有问题"，但后端明明是好的。
 *
 *    候选顺序：
 *    ① 构建时的局域网 IP —— 网络没变时最快
 *    ② mDNS 主机名（<名字>.local）—— 跨网络不变，最稳
 *    ③ 127.0.0.1 —— 开发者工具的模拟器（模拟器跑在电脑上）
 */
const API_CANDIDATES = ((): string[] => {
  // #ifdef MP-WEIXIN
  const list: string[] = [];
  if (env.VITE_API_BASE) list.push(env.VITE_API_BASE);
  // ⚠️ mDNS 主机名在局域网内解析成 IP，换网络也不变
  const host = env.VITE_API_HOST;
  const port = env.VITE_API_PORT ?? '3000';
  if (host) list.push(`http://${host}.local:${port}`);
  list.push('http://127.0.0.1:3000');
  return list;
  // #endif
  // #ifndef MP-WEIXIN
  const base = env.VITE_API_BASE ?? '';
  return base ? [base] : [];
  // #endif
})();

export const config = {
  /** 运行环境 */
  isDev: env.DEV,
  /** 平台：'h5' | 'mp-weixin' | ... */
  platform: (env.UNI_PLATFORM ?? 'h5') as string,

  /** 服务器 origin —— 同源时留空；末尾不带斜杠 */
  apiBase: (env.VITE_API_BASE ?? DEFAULT_API_BASE).replace(/\/$/, ''),

  /** API 候选地址（见上方注释）；H5 端同源时为空数组 */
  apiCandidates: API_CANDIDATES,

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
