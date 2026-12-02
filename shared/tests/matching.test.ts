import { describe, expect, it } from 'vitest';
import {
  matchFood,
  searchFoods,
  normalizeFoodName,
  levenshtein,
  similarity,
  tierOf,
  type MatchableFood,
} from '../src/matching/food-match.js';

const pool: MatchableFood[] = [
  { id: 1, name: '鸡胸脯肉', aliases: ['鸡胸', '鸡胸肉', 'jcxpr'] },
  { id: 2, name: '米饭(蒸)', aliases: ['白米饭', '米饭', 'mifan'] },
  { id: 3, name: '猪肉(代表值，fat30g)', aliases: ['猪肉', '五花肉'] },
  { id: 4, name: '红烧肉', aliases: ['红烧五花肉', '东坡肉'] },
  { id: 5, name: '西兰花', aliases: ['绿菜花', 'xlanhua'] },
  { id: 6, name: '鸡胸肉', aliases: ['我的鸡胸'], isUserDefined: true },
];

describe('normalizeFoodName', () => {
  it('去括号内的补充说明，保留品项', () => {
    expect(normalizeFoodName('鸡胸脯肉(生)')).toBe('鸡胸脯肉');
    expect(normalizeFoodName('猪肉（代表值，fat30g）')).toBe('猪肉');
  });

  it('⚠️ 圆括号内容去掉，方括号内容保留（区分品项）', () => {
    // 圆括号 = 补充说明 → 去掉
    expect(normalizeFoodName('猪肉（代表值，fat30g）')).toBe('猪肉');
    // 方括号 = 品项/别名 → 保留内容，只去掉括号符号
    // 圆括号内容（奶面）当说明去掉；方括号内容（硬五花）保留
    expect(normalizeFoodName('猪肉（奶面）［硬五花］')).toBe('猪肉硬五花');
    expect(normalizeFoodName('鱼奇油［鱼露、虾油］')).toBe('鱼奇油鱼露虾油');
    // ⚠️ 硬五花与软五花必须能区分开
    expect(normalizeFoodName('猪肉（奶面）［硬五花］')).not.toBe(
      normalizeFoodName('猪肉（奶脯）［软五花］'),
    );
  });

  it('去空白、全角转半角、去标点', () => {
    expect(normalizeFoodName('  牛　奶  ')).toBe('牛奶');
    expect(normalizeFoodName('苹果（红）')).toBe('苹果');
  });

  it('去量词', () => {
    expect(normalizeFoodName('一个鸡蛋')).toBe('鸡蛋');
    expect(normalizeFoodName('两碗米饭')).toBe('米饭');
  });

  it('⚠️ 保留烹饪词', () => {
    expect(normalizeFoodName('红烧肉')).toBe('红烧肉');
    expect(normalizeFoodName('清蒸鲈鱼')).toBe('清蒸鲈鱼');
    expect(normalizeFoodName('水煮牛肉')).toBe('水煮牛肉');
  });

  it('英文转小写', () => {
    expect(normalizeFoodName('Chicken Breast')).toBe('chickenbreast');
  });
});

describe('levenshtein / similarity', () => {
  it('相同字符串距离为 0', () => {
    expect(levenshtein('abc', 'abc')).toBe(0);
  });

  it('单字符差异距离为 1', () => {
    expect(levenshtein('abc', 'abd')).toBe(1);
  });

  it('完全相似度为 1', () => {
    expect(similarity('abc', 'abc')).toBe(1);
  });
});

describe('matchFood —— 四级匹配', () => {
  it('exact：归一化后全等 → 1.00', () => {
    const r = matchFood('鸡胸脯肉', pool);
    expect(r.level).toBe('exact');
    expect(r.score).toBe(1);
    expect(r.food?.id).toBe(1);
  });

  it('alias：别名命中 → ≥0.95', () => {
    const r = matchFood('鸡胸', pool);
    expect(r.level).toBe('alias');
    expect(r.score).toBeGreaterThanOrEqual(0.95);
    expect(r.food?.id).toBe(1);
  });

  it('⚠️ 烹饪词保留：红烧肉 不能匹配到 猪肉', () => {
    const r = matchFood('红烧肉', pool);
    expect(r.food?.id).toBe(4);
    expect(r.food?.name).not.toBe('猪肉(代表值，fat30g)');
  });

  it('contains：库名包含查询词', () => {
    const r = matchFood('西兰', pool);
    expect(r.food?.id).toBe(5);
    expect(r.level).toBe('contains');
  });

  it('fuzzy：拼写接近仍能命中，但分数 ≤ 0.85', () => {
    const r = matchFood('鸡胸批肉', pool);
    expect(r.food).not.toBeNull();
    expect(r.score).toBeLessThanOrEqual(0.85);
  });

  it('完全不相关的查询返回低分', () => {
    const r = matchFood('zzzzzzzz', pool);
    expect(r.score).toBeLessThan(0.62);
  });

  it('空查询返回 none', () => {
    const r = matchFood('', pool);
    expect(r.level).toBe('none');
    expect(r.food).toBeNull();
  });

  it('用户自定义的同名条目会被优先匹配', () => {
    const r = matchFood('鸡胸肉', pool);
    expect(r.food?.isUserDefined).toBe(true);
  });
});

describe('tierOf —— 三档置信度', () => {
  it('≥0.85 → trusted', () => {
    expect(tierOf(0.9)).toBe('trusted');
    expect(tierOf(0.85)).toBe('trusted');
  });

  it('0.62–0.85 → confirm', () => {
    expect(tierOf(0.8)).toBe('confirm');
    expect(tierOf(0.62)).toBe('confirm');
  });

  it('<0.62 → weak', () => {
    expect(tierOf(0.61)).toBe('weak');
    expect(tierOf(0)).toBe('weak');
  });
});

describe('searchFoods —— 检索语义（与匹配是两套逻辑）', () => {
  it('全等命中排最前', () => {
    const { results } = searchFoods('鸡胸肉', pool);
    expect(results[0]?.id).toBe(6);
  });

  it('⚠️ 用户自定义条目排前面（不要求与内置同名）', () => {
    const { results } = searchFoods('鸡胸', pool);
    // 内置「鸡胸脯肉」(id=1) 与用户「鸡胸肉」(id=6) 都应出现，用户在前
    const ids = results.map((r) => r.id);
    expect(ids).toContain(1);
    expect(ids).toContain(6);
    expect(ids.indexOf(6)).toBeLessThan(ids.indexOf(1));
  });

  it('搜索结果不被截断成单个（不同于匹配语义）', () => {
    const { results } = searchFoods('鸡', pool);
    expect(results.length).toBeGreaterThan(1);
  });

  it('拼音首字母可命中', () => {
    const { results } = searchFoods('jcxpr', pool);
    expect(results.some((r) => r.id === 1)).toBe(true);
  });

  it('排序稳定：同样查询两次结果顺序一致', () => {
    const a = searchFoods('鸡', pool).results.map((r) => r.id);
    const b = searchFoods('鸡', pool).results.map((r) => r.id);
    expect(a).toEqual(b);
  });

  it('hasMore 在超过 limit 时为 true', () => {
    const { hasMore } = searchFoods('鸡', pool, 1);
    expect(hasMore).toBe(true);
  });

  it('空查询返回空结果', () => {
    expect(searchFoods('', pool).results).toHaveLength(0);
  });
});
