import { requestUrl } from '@/api/request';

/**
 * 小程序登录（微信）
 *
 * 流程：
 *   wx.login() → code → POST /api/auth/wechat → { token, userId, displayName }
 *   token 存到本地，后续请求带 Authorization: Bearer <token>
 *
 * ⚠️ H5 端不��这套 —— 单用户模式下后端会落到默认用户。
 *    但 H5 也支持 token（多用户部署时用），只是拿不到 code。
 */

const TOKEN_KEY = 'fitplan_token';
const USER_KEY = 'fitplan_user';

/** 登录结果 */
export interface LoginInfo {
  userId: number;
  displayName: string;
  isNewUser: boolean;
}

/** 读取本地 token */
export function getToken(): string {
  try {
    const t: unknown = uni.getStorageSync(TOKEN_KEY);
    return typeof t === 'string' ? t : '';
  } catch {
    return '';
  }
}

/** 写入 token 与用户信息 */
export function setToken(token: string, user: LoginInfo): void {
  try {
    uni.setStorageSync(TOKEN_KEY, token);
    uni.setStorageSync(USER_KEY, user);
  } catch {
    // 存储失败不影响本次会话
  }
}

/** 读取本地用户信息 */
export function getUser(): LoginInfo | null {
  try {
    const u: unknown = uni.getStorageSync(USER_KEY);
    return (u as LoginInfo | null) ?? null;
  } catch {
    return null;
  }
}

/** 清除登录态 */
export function clearToken(): void {
  try {
    uni.removeStorageSync(TOKEN_KEY);
    uni.removeStorageSync(USER_KEY);
  } catch {
    // ignore
  }
}

/**
 * 调 wx.login 拿 code
 *
 * ⚠️ `uni.chooseMedia` 那类 API 在 uni-h5 里不存在，`uni.login` 则是通用的 ——
 *    H5 会走 uni 的 web 端实现（拿不到微信 code），所以只在小程序端用。
 */
function wxLoginCode(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    // #ifdef MP-WEIXIN
    wx.login({
      success: (res) => {
        if (res.code) {
          resolve(res.code);
        } else {
          reject(new Error('wx.login 没拿到 code'));
        }
      },
      fail: reject,
    });
    // #endif

    // #ifndef MP-WEIXIN
    reject(new Error('当前平台不支持微信登录'));
    // #endif
  });
}

/**
 * 确保已登录（有 token 就直接返回）
 *
 * @param force 强制重新登录
 */
export async function ensureLogin(force = false): Promise<LoginInfo | null> {
  if (!force) {
    const existing = getToken();
    if (existing) return getUser();
  }

  try {
    const code = await wxLoginCode();
    const res = await uni.request({
      url: await requestUrl('/api/auth/wechat'),
      method: 'POST',
      data: { code },
      header: { 'content-type': 'application/json' },
    });
    const body = res.data as {
      code: number;
      msg: string;
      data: { token: string; userId: number; displayName: string; isNewUser: boolean } | null;
    };
    if (body.code !== 0 || !body.data) {
      throw new Error(body.msg || '登录失败');
    }
    setToken(body.data.token, {
      userId: body.data.userId,
      displayName: body.data.displayName,
      isNewUser: body.data.isNewUser,
    });
    return getUser();
  } catch (err) {
    // ⚠️ 登录失败不抛 —— 单用户模式下没有 token 也能用（后端落到默认用户）
    //    多用户模式下后端会返回 401，由调用方处理
    console.warn?.('[auth] 微信登录失败', err);
    return null;
  }
}

/** 登出 */
export async function logout(): Promise<void> {
  const token = getToken();
  if (token) {
    try {
      await uni.request({
        url: await requestUrl('/api/auth/logout'),
        method: 'POST',
        header: { authorization: `Bearer ${token}` },
      });
    } catch {
      // 忽略：本地清掉即可
    }
  }
  clearToken();
}
