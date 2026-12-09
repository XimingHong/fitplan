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
  it('同源（apiBase 为空）→ 路径原样输出', () => {
    expect(config.apiBase).toBe('');
    expect(apiUrl('/api/profile')).toBe('/api/profile');
    expect(apiUrl('/api/meals/summary?date=2026-12-09')).toBe('/api/meals/summary?date=2026-12-09');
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
});
