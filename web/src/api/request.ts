import { apiUrl } from '@/config';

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
}

/** 统一的错误提示 */
function notify(message: string): void {
  // ⚠️ uni.showToast 在类型里返回 thenable，要显式 void 掉
  void uni.showToast({ title: message, icon: 'none', duration: 2500 });
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', data, timeout = 20000, showError = true } = options;

  try {
    const res = await new Promise<{ statusCode: number; data: unknown }>((resolve, reject) => {
      // ⚠️ uni.request 返回 RequestTask（thenable），不 await 会被 no-floating-promises 拦下
      void uni.request({
        url: apiUrl(path),
        // ⚠️ 类型里没有 PATCH，运行时支持 —— 这里绕一下类型
        method: method as 'GET' | 'POST' | 'PUT' | 'DELETE',
        data: data as Record<string, unknown>,
        timeout,
        header: { 'content-type': 'application/json' },
        success: (r) => resolve(r as { statusCode: number; data: unknown }),
        fail: (err: unknown) => reject(err instanceof Error ? err : new Error(String(err))),
      });
    });

    const body = res.data as { code?: number; msg?: string; data?: T } | null;
    if (!body || typeof body.code !== 'number') {
      throw new ApiError(-1, '服务器返回了无法识别的数据', res.data);
    }
    if (body.code !== 0) {
      throw new ApiError(body.code, body.msg ?? ERROR_MESSAGES[body.code] ?? '请求失败', body);
    }
    return body.data as T;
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
