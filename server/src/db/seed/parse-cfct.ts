/**
 * CFCT 原始值的解析（§4.3）
 *
 * CFCT 里没有纯数字的字段，除四种特殊写法：
 *   '—'    该项未测定/无此项    → 0，并标记 estimated
 *   'Tr'   微量                → 0
 *   '899*' 计算值              → 899，并标记 estimated
 *   'un'   unknown             → 0
 *   ''     空                  → 0
 */

/** 解析结果 */
export interface ParsedValue {
  value: number;
  /** 原值是 '—' / 'Tr' / 'un' / 带 '*' → 该字段不是实测值 */
  estimated: boolean;
}

/**
 * 解析 CFCT 的一个数值字段
 *
 * @param raw 原始值（可能是 number 或 string）
 */
export function parseCFCT(raw: unknown): ParsedValue {
  if (typeof raw === 'number') {
    return { value: Number.isFinite(raw) ? raw : 0, estimated: false };
  }

  // ⚠️ 不要用 String(raw ?? '') —— raw 可能是对象，会变成 '[object Object]'
  const s = (typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : '').trim();
  if (s === '' || s === '—' || s === '-' || s === 'un' || s === 'Tr' || /^(NA|N\/A)$/i.test(s)) {
    return { value: 0, estimated: true };
  }

  // '899*' → 899 + estimated
  const m = s.match(/^(-?[\d.]+)\s*(\*?)$/);
  if (!m) return { value: 0, estimated: true };

  const value = Number(m[1]);
  if (!Number.isFinite(value)) return { value: 0, estimated: true };
  return { value, estimated: m[2] === '*' };
}

/**
 * kcal 完全无法解析的条目 → 跳过导入
 *
 * ⚠️ 这 16 条走的是"未测定 → 0"的分支，如果不显式跳过，它们会变成
 *    "0 kcal 的食物"进入库里。都是些没被测过营养值的野草香辛料，
 *    跳过不影响使用。
 */
export const SKIP_NO_KCAL = new Set<string>([
  '艾蒿',
  '白花菜',
  '白花桔梗',
  '百里香（鲜）',
  '刺楸（鲜）',
  '豆腐柴（鲜）',
  '独行菜（宽，鲜）',
  '轮叶党参',
  '牛至',
  '喷瓜',
  '婆罗门参（白，鲜）',
  '婆罗门参（黑，鲜）［鸦葱］',
  '蜂胶液',
  '蜂王浆',
  '海冻菜（干）［石花菜，冻菜］',
  '麻子籽',
]);

/** CFCT 的一条原始记录 */
export interface CfctRow {
  foodCode: string;
  foodName: string;
  edible: string;
  water: string;
  energyKCal: string;
  energyKJ: string;
  protein: string;
  fat: string;
  CHO: string;
  dietaryFiber: string;
  cholesterol: string;
  [key: string]: unknown;
}
