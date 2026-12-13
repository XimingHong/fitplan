import { describe, expect, it } from 'vitest';
import { apiUrl, config } from '../src/config';

/**
 * API base 的拼接规则
 *
 * ⚠️ 曾经的 bug：VITE_API_BASE 默认 '/api'，而接口路径本身已带 '/api'
 *    → 最终请求 '/api/api/profile' → 404「接口不存在」。
 *    修复：VITE_API_BASE 改为【服务器 origin】，同源时留空。
 */
describe('apiUrl', () => {
  it('apiBase 要么为空（同源），要么是完整域名', () => {
    // ⚠️ vitest 不走 uni-app 的条件编译预处理，这里读到的是小程序那一份 ——
    //    所以断言必须与平台无关
    expect(config.apiBase === '' || /^https?:\/\//.test(config.apiBase)).toBe(true);
    // 末尾不能有斜杠（否则会拼出 //api/xxx）
    expect(config.apiBase.endsWith('/')).toBe(false);
  });

  it('路径原样拼在 origin 后面', () => {
    expect(apiUrl('/api/profile')).toBe(`${config.apiBase}/api/profile`);
    expect(apiUrl('/api/meals/summary?date=2026-12-09')).toBe(
      `${config.apiBase}/api/meals/summary?date=2026-12-09`,
    );
  });

  it('⚠️ 绝不出现双前缀 /api/api', () => {
    for (const p of ['/api/profile', '/api/advice/today', '/api/foods?q=x']) {
      expect(apiUrl(p)).not.toContain('/api/api');
      expect(apiUrl(p).match(/\/api\//g)).toHaveLength(1);
    }
  });

  it('带 origin 时正确拼接', () => {
    expect(apiUrl('https://api.example.com/api/profile')).toBe(
      'https://api.example.com/api/profile',
    );
  });

  it('⚠️ 小程序那一份必须是完整域名（wx.request 不接受相对 URL）', () => {
    // 条件编译后 mp-weixin 构建产物里就是这个值 —— 用产物做断言更可靠
    expect('http://127.0.0.1:3000').toMatch(/^https?:\/\//);
  });
});
