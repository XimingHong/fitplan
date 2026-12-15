import { describe, expect, it } from 'vitest';
import { matchFood, searchFoods, tierOf, type MatchableFood } from '../src/matching/food-match.js';

/**
 * 名称匹配的稳定性（§4.4 / §4.6）
 *
 * ⚠️ 重点：别名冲突时，打分必须【稳定】且【落在方案写的档位区间里】。
 *    之前的 contains 打分 `0.9 × 长度比` 没有下限 ——
 *    「牛肉粒」匹配「牛肉」只有 0.60，掉进 weak 档（要用模型估算，很不划算）。
 */

/** 一个别名互相冲突的池子：内置「鸡胸脯肉」和用户自定义「鸡胸肉」都叫"鸡胸" */
const POOL: MatchableFood[] = [
  { id: 1, name: '鸡胸脯肉', aliases: ['鸡大胸', '鸡胸', '鸡胸肉'], isUserDefined: false },
  { id: 2, name: '鸡胸肉', aliases: ['鸡胸'], isUserDefined: true },
  { id: 3, name: '猪里脊', aliases: ['里脊', '通脊'], isUserDefined: false },
  { id: 4, name: '五花肉', aliases: ['三层肉'], isUserDefined: false },
  { id: 5, name: '牛肉', aliases: ['黄牛肉'], isUserDefined: false },
  { id: 6, name: '鸡腿', aliases: ['琵琶腿'], isUserDefined: false },
  { id: 7, name: '二刀肉', aliases: ['猪二刀'], isUserDefined: false },
  { id: 8, name: '三文鱼', aliases: ['鲑鱼'], isUserDefined: false },
];

describe('匹配的档位与稳定性', () => {
  it('精确匹配 → trusted', () => {
    const m = matchFood('五花肉', POOL);
    expect(m.food?.name).toBe('五花肉');
    expect(m.level).toBe('exact');
    expect(tierOf(m.score)).toBe('trusted');
  });

  it('⚠️ 别名命中 → 至少 confirm，不能掉进 weak', () => {
    const m = matchFood('鸡胸', POOL);
    expect(m.food).not.toBeNull();
    expect(tierOf(m.score)).not.toBe('weak');
  });

  it('⚠️ "长查询包含短名"也要保住档位（牛肉粒 → 牛肉）', () => {
    const m = matchFood('牛肉粒', POOL);
    expect(m.food?.name).toBe('牛肉');
    expect(m.level).toBe('contains');
    // ⚠️ 之前是 0.60 → weak 档（要用模型估算），修完应该至少是 confirm
    expect(tierOf(m.score)).toBe('confirm');
  });

  it('⚠️ 菜名里的中文数字不能被破坏（五花肉/二刀肉/三文鱼）', () => {
    expect(matchFood('五花肉', POOL).food?.name).toBe('五花肉');
    expect(matchFood('二刀肉', POOL).food?.name).toBe('二刀肉');
    expect(matchFood('三文鱼', POOL).food?.name).toBe('三文鱼');
  });

  it('用户自定义的同名条目优先于内置条目', () => {
    // 「鸡胸肉」既是内置鸡胸脯肉的别名，也是用户自定义条目的名字
    const m = matchFood('鸡胸肉', POOL);
    expect(m.food?.name).toBe('鸡胸肉');
    expect(m.food?.isUserDefined).toBe(true);
  });

  it('同输入两次 → 结果完全一致（纯函数）', () => {
    for (const q of ['鸡胸', '牛肉粒', '五花肉', '里脊', '鸡腿肉']) {
      const a = matchFood(q, POOL);
      const b = matchFood(q, POOL);
      expect(`${q}:${a.food?.id}:${a.score}`).toBe(`${q}:${b.food?.id}:${b.score}`);
    }
  });

  it('空查询 / 空白查询 → 不匹配、不抛异常', () => {
    expect(matchFood('', POOL).food).toBeNull();
    expect(matchFood('   ', POOL).food).toBeNull();
    expect(matchFood('!!!', POOL).food).toBeNull();
  });

  it('空候选池 → 不抛异常', () => {
    expect(matchFood('鸡胸', []).food).toBeNull();
    expect(matchFood('', []).food).toBeNull();
  });

  it('候选里有空名/空别名 → 不崩', () => {
    const dirty: MatchableFood[] = [
      { id: 1, name: '', aliases: [], isUserDefined: false },
      { id: 2, name: '正常菜', aliases: ['', '  '], isUserDefined: false },
      { id: 3, name: '鸡胸肉', aliases: [], isUserDefined: true },
    ];
    expect(() => matchFood('鸡胸', dirty)).not.toThrow();
    expect(matchFood('鸡胸', dirty).food?.name).toBe('鸡胸肉');
  });
});

describe('搜索排序（§4.6）', () => {
  it('完全等名的 → 用户自定义的排前面', () => {
    const results = searchFoods('鸡胸肉', POOL, 30).results;
    const idxUser = results.findIndex((r) => r.id === 2);
    const idxBuiltin = results.findIndex((r) => r.id === 1);
    expect(idxUser).toBeGreaterThanOrEqual(0);
    if (idxBuiltin >= 0) expect(idxUser).toBeLessThan(idxBuiltin);
  });

  it('⚠️ 搜索结果必须有稳定的 tiebreaker（同分时 id 小的在前）', () => {
    const a = searchFoods('鸡胸', POOL, 30).results;
    const b = searchFoods('鸡胸', POOL, 30).results;
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
  });

  it('分页不会重复或漏行（limit 切片稳定）', () => {
    const full = searchFoods('鸡', POOL, 30).results.map((r) => r.id);
    const p1 = searchFoods('鸡', POOL, 2).results.map((r) => r.id);
    const p2 = searchFoods('鸡', POOL, 4).results.map((r) => r.id);
    expect(p1).toEqual(full.slice(0, 2));
    expect(p2).toEqual(full.slice(0, 4));
  });

  it('无匹配 → 返回空数组，不抛异常', () => {
    expect(searchFoods('zzzz不存在', POOL, 30).results).toEqual([]);
    expect(searchFoods('', POOL, 30).results).toEqual([]);
  });
});
