/**
 * 统一错误类型与错误码（§3.4）
 *
 * 只在 service 层抛，plugin 统一转成 `{ code, msg, data }`。
 */

/** 错误码表 */
export const ERROR_CODES = {
  VALIDATION_FAILED: 40001,
  UNAUTHORIZED: 40101,
  BAD_GATEWAY: 50201,
  NOT_FOUND: 40401,
  FORBIDDEN: 40402,
  RATE_LIMITED: 42901,
  INTERNAL: 50001,
  UPSTREAM_UNAVAILABLE: 50301,
  PAYLOAD_TOO_LARGE: 41301,
  UNSUPPORTED_MEDIA: 41501,
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** 业务异常 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details: Record<string, unknown> | null;

  constructor(
    code: ErrorCode,
    httpStatus: number,
    message: string,
    options?: { cause?: unknown; details?: Record<string, unknown> | undefined },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = options?.details ?? null;
  }

  /** 参数校验失败 */
  static validation(message: string, details?: Record<string, unknown>): AppError {
    return new AppError(ERROR_CODES.VALIDATION_FAILED, 400, message, { details });
  }

  /** 资源不存在 */
  static notFound(message: string): AppError {
    return new AppError(ERROR_CODES.NOT_FOUND, 404, message);
  }

  /** 越权（跨用户访问） */
  static forbidden(message = '无权访问该资源'): AppError {
    return new AppError(ERROR_CODES.FORBIDDEN, 403, message);
  }

  /** 未登录 / 登录失效 */
  static unauthorized(message = '未登录'): AppError {
    return new AppError(ERROR_CODES.UNAUTHORIZED, 401, message);
  }

  /** 上游服务异常（微信 jscode2session 等） */
  static badGateway(message: string, cause?: unknown): AppError {
    return new AppError(ERROR_CODES.BAD_GATEWAY, 502, message, { cause });
  }

  /** 外部模型不可用（可降级） */
  static upstream(message: string, cause?: unknown): AppError {
    return new AppError(ERROR_CODES.UPSTREAM_UNAVAILABLE, 503, message, { cause });
  }
}

/** 统一响应体 */
export interface ApiResponse<T> {
  code: number;
  msg: string;
  data: T | null;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { code: 0, msg: 'ok', data };
}

export function fail(code: ErrorCode, msg: string, data: unknown = null): ApiResponse<unknown> {
  return { code, msg, data };
}
