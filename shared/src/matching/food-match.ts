/**
 * 食物名匹配（§4.4）与搜索排序（§4.6）
 *
 * ⚠️ 两套逻辑必须分开：
 *   - §4.4 是**匹配**语义：1 个模型输出的菜名 → 1 个库条目（打分 0~1）
 *   - §4.6 是**检索**语义：1 个查询 → N 个结果（打分 0~100，可截断）
 *
 * 归一化规则（§4.4）：
 *   - 去空白、全角转半角、去各类括号、去标点、去量词、英文转小写
 *   - ⚠️ **保留烹饪词**（红烧/清蒸/水煮…）—— 否则"红烧肉"会匹配到"猪肉"
 *   - 去掉括号内的补充说明（"鸡胸脯肉(生)" → "鸡胸脯肉"），但保留品项本身
 */

/** 烹饪方式词表（§4.3 / §4.4）—— 这些词在匹配时默认保留 */
export const COOKING_METHODS: readonly string[] = [
  '红烧',
  '干烧',
  '油焖',
  '红焖',
  '烧',
  '焖',
  '炖',
  '煨',
  '煲',
  '清炖',
  '清蒸',
  '粉蒸',
  '蒸',
  '水煮',
  '白灼',
  '焯',
  '涮',
  '火锅',
  '爆炒',
  '炒',
  '干煸',
  '干炒',
  '油爆',
  '糖醋',
  '麻辣',
  '酸辣',
  '香煎',
  '煎',
  '烤',
  '烘焙',
  '油炸',
  '酥炸',
  '干炸',
  '凉拌',
  '干拌',
  '拌',
  '腌',
  '酱',
  '生',
  '熟',
  '清汤',
  '浓汤',
  '羹',
  '汤',
  '砂锅',
  '蒸蛋',
  '白切',
  '白斩',
  '卤',
  '卤水',
  '焗',
  '焗饭',
  '铁板',
  '纸包',
];

/** 归一化时会被剥离的量词（含中文数字，"一个鸡蛋" → "鸡蛋"） */
/**
 * 归一化时剥离的【数词 + 量词】组合
 *
 * ⚠️ 绝对不能单独剥离中文数字 —— 「五花肉」「二刀肉」「三文鱼」「五香粉」里
 *    的数字是【菜名的一部分】，剥掉会彻底破坏匹配。
 *    只剥离"数词+量词"这种计数表达（两个/一碗/3只）。
 */
const MEASURE_COMBO = /(?:\d+|[一二两三四五六七八九十半])[个只条块片碗份克勺杯罐瓶盘]/g;

/** 全角 → 半角 */
function toHalfWidth(input: string): string {
  return input.replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/**
 * 归一化菜名，用于匹配
 *
 * ⚠️ 保留烹饪词；去掉括号内的补充说明。
 */
export function normalizeFoodName(raw: string): string {
  let s = toHalfWidth(String(raw ?? ''))
    .trim()
    .toLowerCase();

  // ⚠️ CFCT 的命名有规律，两种括号要【分开处理】：
  //    圆括号（）= 补充说明（代表值 / 生 / fat30g）→ 整个去掉
  //    方括号［］= 品项或别名（［硬五花］［鱼露、虾油］）→ 【保留内容】，只去掉括号符号
  //    否则「猪肉（奶面）［硬五花］」和「猪肉（奶脯）［软五花］」会撞成同一个字符串。
  //    ⚠️ 必须覆盖全角方括号 ［］(U+FF3B/U+FF3D) —— CFCT 名字里大量使用。
  // ① 圆括号（含全角）内容整体去掉
  //    ⚠️ 内容字符类不能包含 ']'，否则 `[硬五花]` 会被当成圆括号内容一起删掉
  s = s.replace(/[（(【(]([^）)】)]*)[）)】)]/g, '');
  // ② 方括号只去掉【符号】，内容保留（品项/别名）
  // ⚠️ 用交替而不是字符类 —— 字符类里写 '[' 和 ']' 会有转义歧义
  s = s.replace(/\[|\]/g, '');

  // 去掉空白与标点
  s = s.replace(/[\s·・,，.。!！?？、;；:："'"'`~@#$%^&*()_+=\-[\]{}|\\/<>]/g, '');
  // 去掉量词与阿拉伯数字（"2个鸡蛋" → "鸡蛋"）
  // 去掉"数词+量词"组合（"2个鸡蛋" → "鸡蛋"、"一碗米饭" → "米饭"）
  // ⚠️ 不单独剥离中文数字 —— 「五花肉」「三文鱼」里的数字是菜名的一部分
  s = s.replace(MEASURE_COMBO, '');

  return s;
}

/** Levenshtein 距离 */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((cur[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

/** 归一化后的相似度（0~1） */
export function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/** 匹配用的食物视图 */
export interface MatchableFood {
  id: number;
  name: string;
  /** 别名列表 */
  aliases: readonly string[];
  /** 是否用户自定义（用户条目在排序时优先） */
  isUserDefined?: boolean;
}

/** 匹配结果 */
export interface MatchResult {
  food: MatchableFood | null;
  /** 0~1 的置信度 */
  score: number;
  /** 命中的层级 */
  level: 'exact' | 'alias' | 'contains' | 'fuzzy' | 'none';
  /** 命中的具体名称 */
  matchedText: string | null;
}

/** 匹配置信度分档（§4.4） */
export type MatchTier = 'trusted' | 'confirm' | 'weak';

/**
 * 根据分数分档
 *
 *   ≥ 0.85      → trusted（库内权威数据）
 *   0.62–0.85   → confirm（库内数据但需用户确认）
 *   < 0.62      → weak（用模型自己的 per100g 兜底）
 */
/**
 * 长度比（带下限）
 *
 * ⚠️ 下限 0.84 是为了让 contains 档的分数落在方案 §4.4 写的 0.75~0.90 区间内。
 *    没有下限时，「牛肉粒」↔「牛肉」这类"长查询包含短名"的正常匹配
 *    会因为长度比 0.67 算成 0.60，掉进 weak 档（要用模型估算，很不划算）。
 */
const LENGTH_RATIO_FLOOR = 0.84;

function lengthRatio(shorter: number, longer: number): number {
  if (longer <= 0) return 1;
  return Math.max(LENGTH_RATIO_FLOOR, Math.min(1, shorter / longer));
}

export function tierOf(score: number): MatchTier {
  if (score >= 0.85) return 'trusted';
  if (score >= 0.62) return 'confirm';
  return 'weak';
}

/**
 * 把模型输出的菜名匹配到库内条目（§4.4）
 *
 * 四级：exact → alias → contains → fuzzy
 */
export function matchFood(query: string, pool: readonly MatchableFood[]): MatchResult {
  const q = normalizeFoodName(query);
  if (q.length === 0) return { food: null, score: 0, level: 'none', matchedText: null };

  let best: MatchResult = { food: null, score: 0, level: 'none', matchedText: null };

  const consider = (
    food: MatchableFood,
    score: number,
    level: MatchResult['level'],
    matchedText: string,
  ) => {
    if (score > best.score) best = { food, score, level, matchedText };
  };

  // ① exact：归一化后全等
  for (const f of pool) {
    if (normalizeFoodName(f.name) === q) {
      consider(f, 1.0, 'exact', f.name);
      return best; // exact 已是最高分，直接返回
    }
  }

  // ② alias：别名命中 / 互含
  for (const f of pool) {
    for (const alias of f.aliases) {
      const a = normalizeFoodName(alias);
      if (a.length === 0) continue;
      if (a === q) {
        consider(f, 0.98, 'alias', alias);
        continue;
      }
      // 互含：按长度比打分
      // ⚠️ 长度比要有【下限】—— 否则「牛肉粒」匹配「牛肉」只有 0.95×2/3=0.63，
      //    「水煮鸡胸脯肉做法」匹配「鸡胸脯肉」只有 0.44 → 全都掉进 weak 档
      //    （要用模型估算）。但它们明明是很好的匹配。
      if (a.includes(q) && q.length > 0) {
        consider(f, 0.95 * lengthRatio(q.length, a.length), 'alias', alias);
      } else if (q.includes(a)) {
        consider(f, 0.95 * lengthRatio(a.length, q.length), 'alias', alias);
      }
    }
  }

  // ③ contains：库名互含（长名优先）
  for (const f of pool) {
    const n = normalizeFoodName(f.name);
    if (n.length === 0) continue;
    if (n.includes(q)) {
      consider(f, 0.9 * lengthRatio(q.length, n.length), 'contains', f.name);
    } else if (q.includes(n)) {
      consider(f, 0.9 * lengthRatio(n.length, q.length), 'contains', f.name);
    }
  }

  // ④ fuzzy：归一化 Levenshtein，最高 0.85
  for (const f of pool) {
    const n = normalizeFoodName(f.name);
    if (n.length === 0) continue;
    const sim = similarity(q, n);
    if (sim >= 0.5) {
      consider(f, Math.min(0.85, sim * 0.85), 'fuzzy', f.name);
    }
  }

  return best;
}

// ===== §4.6 搜索排序 =====

/** 搜索结果 */
export interface SearchResult extends MatchableFood {
  /** 0~100 的匹配分 */
  searchScore: number;
}

/**
 * 手动搜索排序（§4.6）
 *
 * 打分：
 *   ① 归一化后全等          → 100
 *   ② 别名精确命中          → 95
 *   ③ 前缀匹配              → 80 + len(query)/len(name)×10
 *   ④ 包含匹配              → 60 + len(query)/len(name)×20
 *   ⑤ 拼音首字母匹配        → 50
 *   ⑥ fuzzy                → 0–40
 *
 * 排序键：[searchScore DESC, isUserDefined DESC, nameLength ASC, id ASC]
 * ⚠️ nameLength 与 id 是 tiebreaker —— 排序键不唯一时 SQLite 不保证行序，
 *    没有 tiebreaker 分页会重复或漏行。
 */
export function searchFoods(
  query: string,
  pool: readonly MatchableFood[],
  limit = 30,
): { results: SearchResult[]; hasMore: boolean } {
  const q = normalizeFoodName(query);
  const qRaw = String(query ?? '')
    .trim()
    .toLowerCase();

  if (q.length === 0) return { results: [], hasMore: false };

  const scored: Array<SearchResult & { nameLength: number }> = [];

  for (const f of pool) {
    const n = normalizeFoodName(f.name);
    let score = 0;

    // ⚠️ 【库名匹配优先于别名匹配】
    //    用户输入的是"菜名"，别名只是次级证据。否则内置的"鸡胸脯肉"（别名"鸡胸"）
    //    会以别名全等（95 分）压过用户自建的"鸡胸肉"（库名包含 73 分），
    //    用户自己的食物就被埋掉了。
    if (n === q) {
      score = 100;
    } else if (n.startsWith(q)) {
      score = 92 + (q.length / Math.max(1, n.length)) * 8;
    } else if (n.includes(q)) {
      score = 85 + (q.length / Math.max(1, n.length)) * 10;
    } else {
      for (const alias of f.aliases) {
        const a = normalizeFoodName(alias);
        if (a === q) {
          score = Math.max(score, 80);
          break;
        }
        if (a.startsWith(q)) {
          score = Math.max(score, 70);
          continue;
        }
        if (a.includes(q)) {
          score = Math.max(score, 60);
        }
      }
      if (score === 0) {
        // 拼音首字母：query 全是字母，且是某个别名的首字母前缀
        if (/^[a-z]+$/.test(qRaw)) {
          for (const alias of f.aliases) {
            const a = normalizeFoodName(alias);
            if (/^[a-z]+$/.test(a) && a.startsWith(qRaw)) {
              score = Math.max(score, 50);
              break;
            }
          }
        }
      }
      if (score === 0) {
        const sim = similarity(q, n);
        if (sim >= 0.5) score = sim * 40;
      }
    }

    if (score > 0) {
      scored.push({ ...f, searchScore: score, nameLength: n.length });
    }
  }

  scored.sort((a, b) => {
    if (b.searchScore !== a.searchScore) return b.searchScore - a.searchScore;
    // 用户自定义优先（这是二级键，不要求与内置条目完全同名）
    const ua = a.isUserDefined ? 1 : 0;
    const ub = b.isUserDefined ? 1 : 0;
    if (ua !== ub) return ub - ua;
    if (a.nameLength !== b.nameLength) return a.nameLength - b.nameLength;
    return a.id - b.id;
  });

  return {
    results: scored.slice(0, limit).map(({ nameLength: _nameLength, ...r }) => r),
    hasMore: scored.length > limit,
  };
}
