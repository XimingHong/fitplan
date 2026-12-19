import { config } from '@/config';
import { ensureLogin, getToken } from '@/utils/auth';

/**
 * 请求封装
 *
 * ⚠️ 统一响应约定：{ code: 0, msg: 'ok', data } 或 { code: 非0, msg, data: null }
 *    code === 0 才算成功。
 */

/** 后端错误码 → 用户可读文案 */
const ERROR_MESSAGES: Record<number, string> = {
  40001: '参数有误，请检查输入',
  40401: '内容不存在',
  40402: '无权访问',
  41301: '图片太大了',
  41501: '不支持的文件格式',
  42901: '操作太频繁，歇一会儿',
  50001: '服务器出错了',
  50301: 'AI 服务暂时不可用',
};

export class ApiError extends Error {
  // ⚠️ 不用参数属性（`constructor(readonly code: number)`）——
  //    TS 的 erasableSyntaxOnly 不允许（参数属性不是"可擦除"的语法）
  readonly code: number;
  readonly raw: unknown;

  constructor(code: number, message: string, raw: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.raw = raw;
  }
}

export interface RequestOptions {
  // ⚠️ PATCH 在 @dcloudio/types 里没有声明，但 uni.request 运行时支持
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  data?: unknown;
  timeout?: number;
  /** 失败时是否弹 toast（默认 true） */
  showError?: boolean;
  /** 内部用：标记已经重试过（防止 401 无限重试） */
  retried?: boolean;
}

/**
 * 请求头
 *
 * ⚠️ 带上 token —— 多用户模式（AUTH_MODE=multi）下后端靠它识别用户。
 *    单用户模式下没有 token 也行（后端落到默认用户）。
 */
function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const token = getToken();
  if (token) headers['authorization'] = `Bearer ${token}`;
  return headers;
}

/** 统一的错误提示 */
function notify(message: string): void {
  // ⚠️ uni.showToast 在类型里返回 thenable，要显式 void 掉
  void uni.showToast({ title: message, icon: 'none', duration: 2500 });
}

/**
 * 已探测到的可用 base（探测一次就记住，之后不再试）
 */
let activeBase: string | null = null;
let probing: Promise<string> | null = null;

/**
 * 探测哪个 API 地址能用
 *
 * ⚠️ 为什么要探测 —— 真机调试时电脑换 WiFi，IP 就变了，产物里写死的地址失效，
 *    手机上表现为"网络连接有问题"，但后端明明是好的。
 *    候选里还有 mDNS 主机名（<名字>.local），跨网络不变，最稳。
 */
async function resolveBase(): Promise<string> {
  if (activeBase !== null) return activeBase;
  if (probing) return probing;

  const candidates = config.apiCandidates;
  // H5 同源：没有候选，直接用同源
  if (candidates.length === 0) {
    activeBase = '';
    return activeBase;
  }

  probing = (async (): Promise<string> => {
    for (const base of candidates) {
      try {
        const ok = await new Promise<boolean>((resolve) => {
          void uni.request({
            url: `${base}/api/health`,
            method: 'GET',
            timeout: 3000,
            success: (r) => resolve(r.statusCode >= 200 && r.statusCode < 400),
            fail: () => resolve(false),
          });
        });
        if (ok) {
          activeBase = base;
          return activeBase;
        }
      } catch {
        // 试下一个
      }
    }
    // 全都不通 → 用第一个（报错信息至少指向它）
    activeBase = candidates[0] ?? '';
    return activeBase;
  })();

  try {
    return await probing;
  } finally {
    probing = null;
  }
}

/** 拼接完整 URL（用探测到的 base） */
export async function requestUrl(path: string): Promise<string> {
  const base = await resolveBase();
  if (/^https?:\/\//i.test(path)) return path;
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base}${p}`;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', data, timeout = 20000, showError = true } = options;

  try {
    const url = await requestUrl(path);
    const res = await new Promise<{ statusCode: number; data: unknown }>((resolve, reject) => {
      // ⚠️ uni.request 返回 RequestTask（thenable），不 await 会被 no-floating-promises 拦下
      void uni.request({
        url,
        // ⚠️ 类型里没有 PATCH，运行时支持 —— 这里绕一下类型
        method: method as 'GET' | 'POST' | 'PUT' | 'DELETE',
        data: data as Record<string, unknown>,
        timeout,
        header: buildHeaders(),
        success: (r) => resolve(r as { statusCode: number; data: unknown }),
        fail: (err: unknown) => reject(err instanceof Error ? err : new Error(String(err))),
      });
    });

    const body = res.data as { code?: number; msg?: string; data?: T } | null;
    if (!body || typeof body.code !== 'number') {
      throw new ApiError(-1, '服务器返回了无法识别的数据', res.data);
    }
    if (body.code === 0) return body.data as T;

    // ⚠️ 401 且还没重试过 → 重新登录后重试一次
    //    （token 过期是常态：会话 30 天有效，但用户可能很久没用）
    if (body.code === 40101 && !options.retried) {
      const ok = await ensureLogin(true);
      if (ok) {
        return request<T>(path, { ...options, retried: true });
      }
    }

    throw new ApiError(body.code, body.msg ?? ERROR_MESSAGES[body.code] ?? '请求失败', body);
  } catch (err) {
    if (err instanceof ApiError) {
      if (showError) notify(err.message);
      throw err;
    }
    const message = '网络异常，请检查连接';
    if (showError) notify(message);
    throw new ApiError(-1, message, err);
  }
}

export const http = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'data'>) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, data?: unknown, options?: Omit<RequestOptions, 'method' | 'data'>) =>
    request<T>(path, { ...options, method: 'POST', data }),
  put: <T>(path: string, data?: unknown, options?: Omit<RequestOptions, 'method' | 'data'>) =>
    request<T>(path, { ...options, method: 'PUT', data }),
  patch: <T>(path: string, data?: unknown, options?: Omit<RequestOptions, 'method' | 'data'>) =>
    request<T>(path, { ...options, method: 'PATCH', data }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'data'>) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};
