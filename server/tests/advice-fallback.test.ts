import { describe, expect, it } from 'vitest';
import { createAdviceService } from '../src/service/adviceService.js';
import type { AdviceFacts } from '@fit/shared';

/**
 * 建议服务的降级行为（§9）
 *
 * ⚠️ 核心要求：LLM 不可用（余额不足/超时/网络/返回垃圾）时，
 *    用户【仍然拿到建议】—— 降级到规则引擎，而不是抛 503。
 */

const facts: AdviceFacts = {
  date: '2026-12-08',
  goal: 'cut',
  llmModel: 'MiniMax-M3',
  profile: {
    sex: 'male',
    age: 30,
    heightCm: 175,
    weightKg: 70,
    targetWeightKg: 67,
  },
  targets: { kcal: 2000, proteinG: 130, carbsG: 220, fatG: 55 },
  intake: { kcal: 800, proteinG: 40, carbsG: 80, fatG: 20 },
  gaps: { kcal: -1200, proteinG: -90, carbsG: -140, fatG: -35 },
  isTrainingDay: true,
  meals: [],
  candidates: [
    {
      foodId: 1,
      name: '鸡胸脯肉',
      suggestedGrams: 120,
      kcalImpact: 142,
      proteinImpact: 37.7,
      carbsImpact: 0.7,
      fatImpact: 2.3,
    },
  ],
};

/** 造一个最小可用的依赖集 */
function makeService(llmComplete: () => Promise<string>) {
  const mealRepo = {
    sumByDate: () => ({ kcal: 800, protein_g: 40, carbs_g: 80, fat_g: 20 }),
    listByDate: () => [],
    listItems: () => [],
  } as never;
  const foodRepo = {
    listByCategories: () => [
      {
        id: 1,
        user_id: null,
        name: '鸡胸脯肉',
        category: 'protein',
        kcal: 118,
        protein_g: 24.6,
        carbs_g: 0.6,
        fat_g: 1.9,
        fiber_g: null,
        sodium_mg: null,
        edible_ratio: 1,
        source: 'cfct',
        estimated: 0,
        verified: 1,
      },
    ],
  } as never;
  const adviceRepo = {
    find: () => undefined,
    replace: () => {},
  } as never;
  const llmProvider = { model: 'MiniMax-M3', complete: llmComplete } as never;

  return createAdviceService({
    mealRepo,
    foodRepo,
    adviceRepo,
    llmProvider,
    source: 'llm',
    today: () => '2026-12-08',
    getTargets: () => ({
      goal: 'cut',
      profile: facts.profile,
      targetKcal: 2000,
      targetProteinG: 130,
      targetCarbsG: 220,
      targetFatG: 55,
    }),
  });
}

describe('建议服务的 LLM 降级', () => {
  it('LLM 调用失败（余额不足/网络）→ 降级到规则分支，仍返回建议', async () => {
    const svc = makeService(() => Promise.reject(new Error('LLM 调用失败：HTTP 402')));
    const r = await svc.getToday(1);
    expect(r.source).toBe('local_rule');
    expect(r.degradedFrom).toBe('llm');
    expect(r.degradedReason).toContain('402');
    expect(r.suggestions.length).toBeGreaterThan(0);
  });

  it('LLM 返回垃圾 → 降级到规则分支', async () => {
    const svc = makeService(() => Promise.resolve('这不是 JSON，是一段闲聊'));
    const r = await svc.getToday(1);
    expect(r.source).toBe('local_rule');
    expect(r.degradedFrom).toBe('llm');
    expect(r.suggestions.length).toBeGreaterThan(0);
  });

  it('LLM 返回的建议未命中候选表 → 整条丢弃并降级', async () => {
    const svc = makeService(() =>
      Promise.resolve(
        JSON.stringify({
          headline: '随便说点什么',
          suggestions: [
            {
              type: 'add',
              content: '吃龙虾',
              foodName: '龙虾',
              grams: 500,
              kcalImpact: 999,
              proteinImpact: 999,
            },
          ],
          summary: 'summary',
        }),
      ),
    );
    const r = await svc.getToday(1);
    expect(r.source).toBe('local_rule');
    expect(r.degradedFrom).toBe('llm');
  });

  it('LLM 正常返回且命中候选表 → 用本地算的 impact 覆盖 LLM 的数字', async () => {
    // ⚠️ 基准从服务自己的规则建议里取，不硬编码克数 —— 候选克数由算法算出，
    //    硬编码会随算法调整而失效（踩过一次）
    const probe = makeService(() => Promise.reject(new Error('x')));
    const local = await probe.getToday(1);
    const base = local.suggestions[0];
    expect(base).toBeDefined();
    if (!base) return;

    const svc = makeService(() =>
      Promise.resolve(
        JSON.stringify({
          headline: '蛋白质有点缺口',
          suggestions: [
            {
              type: 'add',
              content: `加 ${base.grams}g ${base.foodName}`,
              foodName: base.foodName,
              grams: base.grams,
              // ⚠️ LLM 编的假数字，必须被本地值覆盖
              kcalImpact: 8888,
              proteinImpact: 7777,
            },
          ],
          summary: 'ok',
        }),
      ),
    );
    const r = await svc.getToday(1);
    expect(r.source).toBe('llm');
    expect(r.suggestions[0]?.kcalImpact).toBe(base.kcalImpact);
    expect(r.suggestions[0]?.proteinImpact).toBe(base.proteinImpact);
    // LLM 的假数字不能出现在结果里
    expect(r.suggestions[0]?.kcalImpact).not.toBe(8888);
  });

  it('⚠️ 蛋白建议的克数与候选表一致（两边算得不一样会让 LLM 分支丢弃正确建议）', () => {
    const svc = makeService(() => Promise.reject(new Error('boom')));
    const local = svc.localAdvice(facts);
    const first = local.suggestions.find((s) => s.foodName === '鸡胸脯肉');
    expect(first).toBeDefined();
    if (!first) return;
    // 候选表里 suggestedGrams = 120 → 规则分支必须用同一个值（对齐到 5 的倍数）
    const candidate = facts.candidates.find((c) => c.name === '鸡胸脯肉');
    expect(first.grams).toBe(Math.round((candidate?.suggestedGrams ?? 0) / 5) * 5);
  });

  it('⚠️ 缺口补不齐时必须说出剩余缺口（不能静默截断）', () => {
    // 缺口 200g，但候选池只能提供很少的蛋白
    const hugeGap: AdviceFacts = {
      ...facts,
      intake: { kcal: 2000, proteinG: 0, carbsG: 220, fatG: 55 },
      gaps: { kcal: 0, proteinG: -200, carbsG: 0, fatG: 0 },
      candidates: [
        {
          foodId: 1,
          name: '低蛋白食物',
          suggestedGrams: 100,
          kcalImpact: 100,
          proteinImpact: 3, // 蛋白密度 0.03 < 0.08 → 会被过滤掉
          carbsImpact: 10,
          fatImpact: 1,
        },
      ],
    };
    const svc = makeService(() => Promise.reject(new Error('boom')));
    const local = svc.localAdvice(hugeGap);
    const text = local.suggestions.map((s) => s.content).join(' | ');
    // 必须提到"还差"
    expect(text).toContain('还差');
  });

  it('规则分支的建议数字与目标缺口一致（不编造）', async () => {
    const svc = makeService(() => Promise.reject(new Error('boom')));
    const r = await svc.getToday(1);
    // 蛋白缺口 90g，建议总贡献不应超过缺口太多
    const totalProtein = r.suggestions.reduce((a, s) => a + s.proteinImpact, 0);
    expect(totalProtein).toBeGreaterThan(0);
    expect(totalProtein).toBeLessThanOrEqual(90 * 1.5);
  });
});
