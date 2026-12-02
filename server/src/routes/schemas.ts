import { z } from 'zod';

/**
 * 路由共用的 zod schema
 *
 * ⚠️ 单独成文件 —— 放在 index.ts 会造成循环导入
 *    （index.ts 导入各路由，各路由又从 index.ts 取 schema）。
 */

/** 日期 YYYY-MM-DD */
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式必须是 YYYY-MM-DD');

/** 餐次类型 */
export const mealSlotSchema = z.enum(['breakfast', 'lunch', 'dinner', 'snack', 'custom']);
