import { createHash } from 'node:crypto';
import type { AdviceCandidate, AdviceFacts, AdviceResult, AdviceSuggestion } from '@fit/shared';
import type { MealRepo } from '../repository/mealRepo.js';
import type { AdviceRepo } from '../repository/adviceRepo.js';
import type { FoodRepo } from '../repository/foodRepo.js';
import type { LlmProvider } from '../providers/llm.js';

/**
 * 每日建议服务（§9）
 *
 * 两条分支产出**完全相同**的结构：
 *   'llm'  —— LLM 写文案，数字全部来自代码，LLM 的数字会被本地值覆盖
 *   'rule' —— 纯规则引擎（小程序版用，无 LLM 调用，合规友好）
 *
 * ⚠️ 铁律：**展示的每个数字都来自代码计算**。LLM 只负责措辞。
 */

/** 算法版本 —— 改 shared/calc 公式或 prompt 时必须 +1，否则旧缓存不会失效 */
export const ADVICE_INPUT_VERSION = 'v1';

export interface AdviceTargets {
  goal: 'cut' | 'maintain' | 'bulk';
  profile: AdviceFacts['profile'];
  targetKcal: number;
  targetProteinG: number;
  targetCarbsG: number;
  targetFatG: number;
}

export interface AdviceServiceDeps {
  mealRepo: MealRepo;
  foodRepo: FoodRepo;
  adviceRepo: AdviceRepo;
  llmProvider: LlmProvider;
  /** 建议来源分层（§9.1） */
  source: 'llm' | 'rule';
  /** 今天的日期（可注入，便于测试） */
  today: () => string;
  /** 取目标（由 profileService 提供） */
  getTargets: (userId: number) => AdviceTargets;
}

/**
 * 常见蛋白来源白名单
 *
 * ⚠️ 为什么需要它：纯按 "蛋白/热量" 排序，排出来的是【鹅血、双髻鲨、蛋白粉】
 *    这类食物 —— 技术上效率最高，但**没人会这么吃**，建议就不可执行了。
 *    候选必须先从"日常真会吃的东西"里选，效率只作次级排序。
 */
const COMMON_PROTEIN_SOURCES: readonly string[] = [
  '鸡胸脯肉',
  '鸡胸脯',
  '鸡腿',
  '鸡翅',
  '鸡蛋',
  '鸡蛋（代表值）',
  '牛肉（瘦）',
  '瘦牛肉',
  '猪肉（瘦）',
  '猪肉（里脊）',
  '里脊',
  '虾',
  '基围虾',
  '鲈鱼',
  '三文鱼',
  '金枪鱼',
  '带鱼',
  '豆腐',
  '豆腐（代表值）',
  '豆浆',
  '纯牛奶',
  '牛奶',
  '酸奶',
  '脱脂牛奶',
  '乳酪',
];

/** 常见碳水来源白名单 */
const COMMON_CARB_SOURCES: readonly string[] = [
  '米饭',
  '米饭（蒸）',
  '粳米饭（蒸）',
  '面条',
  '面条（干切面）',
  '馒头',
  '馒头（代表值）',
  '燕麦',
  '玉米',
  '玉米（鲜）',
  '马铃薯',
  '马铃薯（蒸）',
  '红薯',
  '甘薯（红心）',
  '杂粮饭',
  '藜麦',
  '全麦面包',
  '面包',
];

/**
 * 调味品/浓缩品的名称特征
 *
 * ⚠️ CFCT 把【鱼露、虾油、蚝油、蛋白粉】这类归在"鱼虾蟹贝类"/"干豆类"里，
 *    按一级类映射后它们会落进 protein 组 —— 但它们是【调味品】，
 *    一次吃几克，不是"加 200g 蛋白"的对象。
 */
const CONDIMENT_PATTERN = /[油酱露汁精]$|粉$/;

/**
 * 去掉括号内容再判断（"鱼奇油［鱼露、虾油］" → "鱼奇油"）
 * —— CFCT 的名字里带大量括号补充说明，不去掉会漏判
 */
function coreName(name: string): string {
  // ⚠️ 判定调味品时【两种括号的内容都要去掉】——
  //    "鱼奇油［鱼露、虾油］" 的核心词是"鱼奇油"，末尾是方括号内容
  return name
    .replace(/[（(【(]([^）)】)]*)[）)】)]/g, '')
    .replace(/[［[][^］\]]*[］\]]/g, '')
    .trim();
}

/** 是否是调味品/浓缩品 */
function isCondiment(name: string): boolean {
  return CONDIMENT_PATTERN.test(coreName(name));
}

/** 判断是否是"日常真会吃"的常见食物 */
function isCommonFood(name: string, kind: 'protein' | 'carb'): boolean {
  const list = kind === 'protein' ? COMMON_PROTEIN_SOURCES : COMMON_CARB_SOURCES;
  return list.some((n) => name === n || name.includes(n));
}

/** 建议的 Prompt（附录 A.2） */
const ADVICE_SYSTEM = `你是一名中文健身饮食顾问。请根据下面给出的今日实际数据和今日目标，为用户写一份简短的饮食建议。

===== 硬性规则（必须严格遵守）=====
1. 你绝对不可以自己计算或编造任何数字。所有热量、蛋白质、碳水、脂肪的数值、以及具体克数，
   都必须原样引用下面「数据」区块中已经给出的数值。
2. 你只能做三件事：
   a) 用自然、鼓励、中文口语的方式解读这些数字（说清楚"还差多少"、"已经超了多少"）；
   b) 从「候选食物」列表中挑选具体食物，给出替换或补充的建议；
   c) 给出行动建议。
3. 每条建议里的"热量影响"和"蛋白影响"必须从候选食物的 suggestedGrams /
   proteinImpact / kcalImpact 中直接抄写，不得改写、四舍五入或重新估算。
4. 建议条数控制在 2 到 4 条，按重要性排序。
5. 不要输出"建议控制饮食""注意营养均衡"这类空洞的废话，要具体到食物和克数。
6. 如果用户今天数据全部达标，就给出肯定 + 一条维持建议。

===== 输出格式 =====
只输出一个 JSON 对象，不要输出任何解释文字，不要用 markdown 代码块包裹。
{
  "headline": "一句话总结今天的情况（不超过 40 字）",
  "suggestions": [
    { "type": "add", "content": "具体建议的文字，必须包含食物名称和克数",
      "foodName": "鸡胸肉", "grams": 100, "kcalImpact": 132, "proteinImpact": 31 }
  ],
  "summary": "不超过 60 字的总结"
}
type 只能是 add（增加）/ reduce（减少）/ swap（替换）。
grams、kcalImpact、proteinImpact 必须直接抄写候选食物里的数值，不得自创。
kcalImpact 表示执行这条建议后总热量的变化量（正=增加，负=减少）。
proteinImpact 表示总蛋白的变化量（正=增加）。`;

export function createAdviceService(deps: AdviceServiceDeps) {
  const {
    mealRepo,
    foodRepo,
    adviceRepo,
    llmProvider,
    source,
    today,
    getTargets: targetsFn,
  } = deps;

  /** 组装给 LLM 的事实（全部本地计算） */
  const buildFacts = (userId: number, date: string, isTrainingDay: boolean): AdviceFacts => {
    const summary = mealRepo.sumByDate(userId, date);
    const meals = mealRepo.listByDate(userId, date);

    const intake = {
      kcal: Math.round(summary.kcal ?? 0),
      proteinG: round1(summary.protein_g ?? 0),
      carbsG: round1(summary.carbs_g ?? 0),
      fatG: round1(summary.fat_g ?? 0),
    };

    // 目标从档案的派生缓存读
    const targets = getTargets(userId);

    const candidates = buildCandidates(userId, intake, targets);

    return {
      date,
      goal: targets.goal,
      llmModel: llmProvider.model,
      profile: targets.profile,
      targets: {
        kcal: targets.targetKcal,
        proteinG: targets.targetProteinG,
        carbsG: targets.targetCarbsG,
        fatG: targets.targetFatG,
      },
      intake,
      gaps: {
        kcal: intake.kcal - targets.targetKcal,
        proteinG: round1(intake.proteinG - targets.targetProteinG),
        carbsG: round1(intake.carbsG - targets.targetCarbsG),
        fatG: round1(intake.fatG - targets.targetFatG),
      },
      isTrainingDay,
      meals: meals.map((m) => ({
        mealId: m.id,
        slot: m.slot,
        label: m.slot,
        kcal: Math.round(mealRepo.listItems(userId, m.id).reduce((a, i) => a + i.kcal, 0)),
        proteinG: round1(mealRepo.listItems(userId, m.id).reduce((a, i) => a + i.protein_g, 0)),
        carbsG: round1(mealRepo.listItems(userId, m.id).reduce((a, i) => a + i.carbs_g, 0)),
        fatG: round1(mealRepo.listItems(userId, m.id).reduce((a, i) => a + i.fat_g, 0)),
        items: mealRepo.listItems(userId, m.id).map((i) => ({
          itemId: i.id,
          name: i.display_name,
          grams: i.weight_g,
          kcal: i.kcal,
          proteinG: i.protein_g,
        })),
      })),
      candidates,
    };
  };

  /** 目标（从 user_profile 的派生缓存读） */
  function getTargets(userId: number): AdviceTargets {
    return targetsFn(userId);
  }

  /** 生成候选食物（蛋白/碳水效率排序，预计算 impact） */
  const buildCandidates = (
    userId: number,
    intake: { kcal: number; proteinG: number; carbsG: number; fatG: number },
    targets: {
      targetKcal: number;
      targetProteinG: number;
      targetCarbsG: number;
    },
  ): AdviceCandidate[] => {
    const proteinGap = targets.targetProteinG - intake.proteinG;
    const carbGap = targets.targetCarbsG - intake.carbsG;

    const out: AdviceCandidate[] = [];

    // 蛋白候选：按蛋白能量效率排序
    if (proteinGap > 5) {
      const pool = foodRepo
        .listByCategories(userId, ['protein'])
        .filter((f) => f.protein_g >= 8)
        .filter((f) => f.kcal > 0)
        .filter((f) => !isCondiment(f.name))
        .sort((a, b) => {
          // ⚠️ 常见食物【优先】—— 效率只作次级排序
          const commonA = isCommonFood(a.name, 'protein') ? 1 : 0;
          const commonB = isCommonFood(b.name, 'protein') ? 1 : 0;
          if (commonA !== commonB) return commonB - commonA;
          const ea = a.protein_g / a.kcal;
          const eb = b.protein_g / b.kcal;
          return eb - ea;
        })
        .slice(0, 6);

      for (const f of pool) {
        // 建议克数：补上缺口所需，但单条不超过 45g 蛋白
        // ⚠️ 单条建议的蛋白贡献上限 40g、克数上限 200g —— 再多就不像"加餐建议"了
        const grams = Math.min(
          200,
          Math.max(
            30,
            Math.min(40 / (f.protein_g / 100), (proteinGap * 0.6) / (f.protein_g / 100)),
          ),
        );
        const g = Math.round(grams / 5) * 5;
        out.push({
          foodId: f.id,
          name: f.name,
          suggestedGrams: g,
          kcalImpact: Math.round((f.kcal / 100) * g),
          proteinImpact: round1((f.protein_g / 100) * g),
          carbsImpact: round1((f.carbs_g / 100) * g),
          fatImpact: round1((f.fat_g / 100) * g),
        });
      }
    }

    // 碳水候选
    if (carbGap > 10) {
      const pool = foodRepo
        .listByCategories(userId, ['carb'])
        .filter((f) => f.kcal > 0)
        .sort((a, b) => {
          const commonA = isCommonFood(a.name, 'carb') ? 1 : 0;
          const commonB = isCommonFood(b.name, 'carb') ? 1 : 0;
          if (commonA !== commonB) return commonB - commonA;
          return b.carbs_g / b.kcal - a.carbs_g / a.kcal;
        })
        .slice(0, 6);
      for (const f of pool) {
        const grams = Math.min(
          300,
          Math.max(40, Math.min(60, (carbGap * 0.6) / (f.carbs_g / 100))),
        );
        const g = Math.round(grams / 5) * 5;
        out.push({
          foodId: f.id,
          name: f.name,
          suggestedGrams: g,
          kcalImpact: Math.round((f.kcal / 100) * g),
          proteinImpact: round1((f.protein_g / 100) * g),
          carbsImpact: round1((f.carbs_g / 100) * g),
          fatImpact: round1((f.fat_g / 100) * g),
        });
      }
    }

    return out;
  };

  /** input_hash —— 决定缓存是否失效 */
  const computeInputHash = (facts: AdviceFacts): string => {
    const canonical = JSON.stringify([
      ADVICE_INPUT_VERSION,
      facts.llmModel,
      facts.goal,
      facts.profile.sex,
      facts.profile.age,
      facts.profile.heightCm,
      facts.profile.weightKg,
      facts.isTrainingDay,
      facts.targets.kcal,
      facts.targets.proteinG,
      facts.targets.carbsG,
      facts.targets.fatG,
      facts.intake.kcal,
      facts.intake.proteinG,
      facts.intake.carbsG,
      facts.intake.fatG,
      // ⑦ 摄入明细 —— 同样总热量但食物不同，建议也不同
      facts.meals.map((m) => [
        m.mealId,
        m.slot,
        m.items.map((i) => [i.itemId, i.kcal, i.proteinG]),
      ]),
      // ⑧ 候选表指纹 —— 候选表是校验基准
      facts.candidates
        .map((c) => [c.foodId, c.suggestedGrams] as [number, number])
        .sort((a, b) => a[0] - b[0]),
    ]);
    return createHash('sha256').update(canonical).digest('hex');
  };

  /**
   * 规则分支（§9.5）—— 纯本地，不调 LLM
   *
   * ⚠️ 这是【完整的一等实现】，不是降级补丁 —— 小程序版用它（无 AI 生成内容，合规友好）。
   */
  const localAdvice = (facts: AdviceFacts): AdviceResult => {
    const suggestions: AdviceSuggestion[] = [];
    const gapProtein = -facts.gaps.proteinG;
    const gapCarbs = -facts.gaps.carbsG;

    // ① 蛋白不足
    if (gapProtein > 10) {
      const proteinCandidates = facts.candidates
        .filter((c) => c.proteinImpact / c.suggestedGrams >= 0.08)
        .sort((a, b) => b.proteinImpact / b.kcalImpact - a.proteinImpact / a.kcalImpact)
        .slice(0, 3);

      // ⚠️ 克数直接用【候选表的 suggestedGrams】——
      //    它在 buildCandidates 里已经按缺口缩放过了
      //    （min(40/蛋白密度, 缺口×0.6/蛋白密度)），不要在这里再算一遍。
      //    ⚠️ 而且必须和候选表一致 —— LLM 分支的校验是
      //    「(foodName, grams) 必须命中候选表」，两边算得不一样的话
      //    LLM 给的正确建议会被判为"未命中"而丢弃。
      let remaining = gapProtein;
      for (const c of proteinCandidates) {
        if (remaining < 5) break;
        const grams = Math.min(250, Math.max(30, Math.round(c.suggestedGrams / 5) * 5));
        const protein = round1((c.proteinImpact / c.suggestedGrams) * grams);
        const kcal = Math.round((c.kcalImpact / c.suggestedGrams) * grams);
        suggestions.push({
          type: 'add',
          content: `加 ${grams}g ${c.name}，能多补 ${protein}g 蛋白`,
          foodName: c.name,
          grams,
          kcalImpact: kcal,
          proteinImpact: protein,
        });
        remaining -= protein;
      }

      // ⚠️ 缺口收敛检查 —— 补不齐就把剩余缺口【说出来】
      //    旧实现算完 remaining 就扔了，用户拿到"补了 40g"的建议，
      //    不知道自己其实还差 56g。
      if (remaining > 5 && suggestions.length < 4) {
        suggestions.push({
          type: 'add',
          content:
            `按现有食物库大概只能补到这里，还差 ${Math.round(remaining)}g 蛋白 —— ` +
            `加一份高蛋白加餐（2 个鸡蛋 / 1 杯无糖酸奶 / 1 勺蛋白粉）`,
          foodName: '高蛋白加餐',
          grams: 0,
          kcalImpact: 0,
          proteinImpact: 0,
        });
      }
    }

    // ② 碳水不足
    if (gapCarbs > 15 && suggestions.length < 4) {
      const carb = facts.candidates
        .filter((c) => c.carbsImpact > c.proteinImpact)
        .sort((a, b) => b.carbsImpact / b.kcalImpact - a.carbsImpact / a.kcalImpact)[0];
      if (carb) {
        suggestions.push({
          type: 'add',
          content: `主食偏少，加 ${carb.suggestedGrams}g ${carb.name}（约 ${carb.carbsImpact}g 碳水）`,
          foodName: carb.name,
          grams: carb.suggestedGrams,
          kcalImpact: carb.kcalImpact,
          proteinImpact: carb.proteinImpact,
        });
      }
    }

    // ③ 热量超出
    if (facts.gaps.kcal > 200 && suggestions.length < 4) {
      suggestions.push({
        type: 'reduce',
        content: `今天超出 ${Math.round(facts.gaps.kcal)} kcal，晚餐可以少吃约 ${Math.round((facts.gaps.kcal / 7700) * 1000)}g 主食`,
        foodName: '主食',
        grams: 0,
        kcalImpact: -Math.round(facts.gaps.kcal),
        proteinImpact: 0,
      });
    }

    // ④ 全达标（或没有可提的具体建议）→ 给一条维持/微调建议
    if (suggestions.length === 0) {
      const okProtein = facts.gaps.proteinG >= -10;
      suggestions.push({
        type: 'swap',
        content: okProtein
          ? '蛋白质摄入达标了，训练日和休息日都用同样的节奏就行'
          : '蛋白质差一点，可以再加个蛋或一杯奶',
        foodName: okProtein ? '当前饮食' : '鸡蛋',
        grams: okProtein ? 0 : 50,
        kcalImpact: okProtein ? 0 : 72,
        proteinImpact: okProtein ? 0 : 7,
      });
    }

    return {
      headline: buildLocalHeadline(facts),
      suggestions,
      summary: buildLocalSummary(facts, suggestions),
      source: 'local_rule',
      gaps: facts.gaps,
    };
  };

  /** LLM 分支 */
  const llmAdvice = async (facts: AdviceFacts): Promise<AdviceResult> => {
    // ⚠️ 调用失败（余额不足/超时/网络）必须【降级到规则分支】，
    //    不能把 503 抛给用户 —— 用户要的是建议，不是错误提示。
    let raw: string;
    try {
      raw = await llmProvider.complete({
        system: ADVICE_SYSTEM,
        user: buildFactsText(facts),
        maxTokens: 1200,
      });
    } catch (err) {
      const local = localAdvice(facts);
      return {
        ...local,
        source: 'local_rule',
        summary: `${local.summary}（AI 服务暂不可用，已用规则建议）`,
        degradedFrom: 'llm',
        degradedReason: err instanceof Error ? err.message : String(err),
      };
    }

    const parsed = parseAdviceJson(raw);
    if (!parsed) {
      // LLM 输出无法解析 → 降级到规则分支（不能因为 LLM 抽风就不给建议）
      const local = localAdvice(facts);
      return {
        ...local,
        source: 'local_rule',
        degradedFrom: 'llm',
        degradedReason: 'LLM 返回的内容无法解析',
      };
    }

    // ⚠️ 关键：LLM 返回的 (foodName, grams) 必须能在候选表命中，
    //    命中的用【本地算的 impact】覆盖 LLM 的数字；命不中的整条丢弃。
    const validated: AdviceSuggestion[] = [];
    for (const s of parsed.suggestions) {
      const cand = facts.candidates.find(
        (c) => c.name === s.foodName && Math.abs(c.suggestedGrams - s.grams) <= 1,
      );
      if (!cand) continue;
      validated.push({
        type: s.type,
        content: s.content,
        foodName: cand.name,
        grams: cand.suggestedGrams,
        kcalImpact: cand.kcalImpact,
        proteinImpact: cand.proteinImpact,
      });
    }

    if (validated.length === 0) {
      // LLM 给的建议全都对不上候选表 → 丢弃并降级
      const local = localAdvice(facts);
      return {
        ...local,
        source: 'local_rule',
        degradedFrom: 'llm',
        degradedReason: 'LLM 的建议未命中候选表',
      };
    }

    return {
      headline: parsed.headline,
      suggestions: validated,
      summary: parsed.summary,
      source: 'llm',
      gaps: facts.gaps,
    };
  };

  /** 主入口 */
  const getToday = async (ownerId: number, isTrainingDay = false): Promise<AdviceResult> => {
    const date = today();
    const facts = buildFacts(ownerId, date, isTrainingDay);
    const hash = computeInputHash(facts);

    // 缓存命中
    const cached = adviceRepo.find(ownerId, date, hash);
    if (cached) {
      const payload = JSON.parse(cached.payload_json) as AdviceResult;
      return { ...payload, source: 'cached' };
    }

    const result = source === 'llm' ? await llmAdvice(facts) : localAdvice(facts);

    // 写入缓存：先清掉当天其他版本，再插入
    adviceRepo.replace(ownerId, date, hash, result, llmProvider.model);

    return result;
  };

  return { buildFacts, computeInputHash, localAdvice, llmAdvice, getToday };
}

// ===== 辅助 =====

/** 解析 LLM 的建议 JSON */
function parseAdviceJson(raw: string): {
  headline: string;
  suggestions: AdviceSuggestion[];
  summary: string;
} | null {
  const candidates: string[] = [];
  const trimmed = raw.trim();
  candidates.push(trimmed);
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());
  const obj = trimmed.match(/\{[\s\S]*\}/);
  if (obj?.[0]) candidates.push(obj[0]);

  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text) as {
        headline?: unknown;
        suggestions?: unknown;
        summary?: unknown;
      };
      if (typeof parsed.headline !== 'string') continue;
      const list = Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
      const suggestions: AdviceSuggestion[] = [];
      for (const s of list) {
        const e = s as Record<string, unknown>;
        if (typeof e['foodName'] !== 'string') continue;
        const type = e['type'];
        if (type !== 'add' && type !== 'reduce' && type !== 'swap') continue;
        const grams = Number(e['grams']);
        if (!Number.isFinite(grams) || grams < 0) continue;
        suggestions.push({
          type,
          content: typeof e['content'] === 'string' ? e['content'] : '',
          foodName: e['foodName'],
          grams: Math.round(grams),
          kcalImpact: Number(e['kcalImpact']) || 0,
          proteinImpact: Number(e['proteinImpact']) || 0,
        });
      }
      return {
        headline: parsed.headline.slice(0, 100),
        suggestions,
        summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 200) : '',
      };
    } catch {
      // 试下一个
    }
  }
  return null;
}

/** 把 facts 渲染成 Prompt 里的文本 */
function buildFactsText(f: AdviceFacts): string {
  const lines: string[] = [];
  lines.push('===== 用户情况 =====');
  lines.push(
    `性别：${f.profile.sex}；年龄：${f.profile.age} 岁；当前体重：${f.profile.weightKg} kg；` +
      `目标体重：${f.profile.targetWeightKg} kg；身高：${f.profile.heightCm} cm`,
  );
  lines.push(`目标：${f.goal}（cut=减脂，maintain=维持，bulk=增肌）`);
  lines.push(`今天是否训练：${f.isTrainingDay ? '是' : '否'}`);
  lines.push('');
  lines.push('===== 数据（所有数值以这里为准）=====');
  lines.push(
    `今日目标：${f.targets.kcal} 千卡，蛋白质 ${f.targets.proteinG} g，碳水 ${f.targets.carbsG} g，脂肪 ${f.targets.fatG} g`,
  );
  lines.push(
    `今日实际摄入：${f.intake.kcal} 千卡，蛋白质 ${f.intake.proteinG} g，碳水 ${f.intake.carbsG} g，脂肪 ${f.intake.fatG} g`,
  );
  lines.push(
    `差额（实际 - 目标）：${Math.round(f.gaps.kcal)} 千卡，蛋白质 ${f.gaps.proteinG} g，碳水 ${f.gaps.carbsG} g，脂肪 ${f.gaps.fatG} g`,
  );
  lines.push('');
  lines.push('===== 今日各餐明细 =====');
  for (const m of f.meals) {
    lines.push(
      `${m.label}：${m.kcal} 千卡，蛋白 ${m.proteinG} g，碳水 ${m.carbsG} g，脂肪 ${m.fatG} g`,
    );
    for (const i of m.items) {
      lines.push(`  - ${i.name} ${i.grams}g（${i.kcal} 千卡，蛋白 ${i.proteinG}g）`);
    }
  }
  if (f.meals.length === 0) lines.push('（今天还没有记录）');
  lines.push('');
  lines.push('===== 候选食物（数值已算好，直接引用）=====');
  lines.push('蛋白类候选：');
  for (const c of f.candidates.filter((x) => x.proteinImpact > 0).slice(0, 8)) {
    lines.push(
      `${c.name} | 建议食用 ${c.suggestedGrams} g | 提供蛋白 ${c.proteinImpact} g | 提供热量 ${c.kcalImpact} 千卡`,
    );
  }
  lines.push('碳水类候选：');
  for (const c of f.candidates.filter((x) => x.carbsImpact > x.proteinImpact).slice(0, 8)) {
    lines.push(
      `${c.name} | 建议食用 ${c.suggestedGrams} g | 提供碳水 ${c.carbsImpact} g | 提供热量 ${c.kcalImpact} 千卡`,
    );
  }
  return lines.join('\n');
}

function buildLocalHeadline(f: AdviceFacts): string {
  const parts: string[] = [];
  if (f.gaps.proteinG < -10) parts.push(`蛋白质还差 ${Math.round(-f.gaps.proteinG)}g`);
  if (f.gaps.kcal > 200) parts.push(`热量超出 ${Math.round(f.gaps.kcal)} kcal`);
  if (f.gaps.kcal < -300) parts.push(`热量还差 ${Math.round(-f.gaps.kcal)} kcal`);
  if (parts.length === 0) return '今天摄入合理，保持住';
  return parts.join('，');
}

function buildLocalSummary(f: AdviceFacts, s: AdviceSuggestion[]): string {
  if (s.length === 0) return '今天没有明显缺口。';
  const parts: string[] = [];
  if (f.gaps.proteinG < -10) parts.push(`蛋白质缺口 ${Math.round(-f.gaps.proteinG)}g`);
  if (f.gaps.kcal > 200) parts.push(`热量超出 ${Math.round(f.gaps.kcal)} kcal`);
  if (parts.length === 0) parts.push('各项基本达标');
  return `${parts.join('，')}。共 ${s.length} 条建议，按重要性排序。`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export type AdviceService = ReturnType<typeof createAdviceService>;
