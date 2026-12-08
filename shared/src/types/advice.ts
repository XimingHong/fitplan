/**
 * 每日建议的类型定义（§9）
 *
 * ⚠️ 字段名全文只用这一套（proteinImpact / kcalImpact）——
 *    早期版本有三套名字（proteinContribution / kcalContribution / proteinImpact），
 *    校验代码里必然写错一处且不报错。
 */

/** 建议来源 */
export type AdviceSource = 'llm' | 'local_rule' | 'cached';

/** 建议类型 */
export type AdviceType = 'add' | 'reduce' | 'swap';

/** 一条建议 */
export interface AdviceSuggestion {
  type: AdviceType;
  /** 具体建议的文字，必须包含食物名称和克数 */
  content: string;
  foodName: string;
  grams: number;
  /** 执行这条建议后总热量的变化量（正=增加，负=减少） */
  kcalImpact: number;
  /** 执行这条建议后总蛋白的变化量（正=增加） */
  proteinImpact: number;
}

/** 候选食物（供 LLM 挑选，数字已算好） */
export interface AdviceCandidate {
  foodId: number;
  name: string;
  /** 建议克数 */
  suggestedGrams: number;
  /** 该克数带来的热量变化 */
  kcalImpact: number;
  /** 该克数带来的蛋白变化 */
  proteinImpact: number;
  carbsImpact: number;
  fatImpact: number;
}

/** 建议结果（LLM 分支与规则分支产出完全相同的结构） */
export interface AdviceResult {
  headline: string;
  suggestions: AdviceSuggestion[];
  summary: string;
  /** 'cached' 是读取态，由 service 层动态填，不入库 */
  source: AdviceSource;
  /** 差额（实际 − 目标） */
  gaps: {
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
  };
  /** 规则分支：蛋白还没补齐时返回的剩余缺口 */
  remainingProteinGapG?: number;
  /** 本次是从 LLM 降级到规则分支的（前端可提示"AI 暂不可用"） */
  degradedFrom?: 'llm';
  /** 降级原因 */
  degradedReason?: string;
}

/** 组装给 LLM 的事实（全部由本地计算，LLM 不得改动） */
export interface AdviceFacts {
  date: string;
  goal: 'cut' | 'maintain' | 'bulk';
  llmModel: string;
  profile: {
    sex: 'male' | 'female';
    age: number;
    heightCm: number;
    weightKg: number;
    targetWeightKg: number;
  };
  targets: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  intake: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  gaps: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  isTrainingDay: boolean;
  meals: Array<{
    mealId: number;
    slot: string;
    label: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    items: Array<{ itemId: number; name: string; grams: number; kcal: number; proteinG: number }>;
  }>;
  /** 候选食物 —— LLM 只能从这里挑，且必须原样抄写数值 */
  candidates: AdviceCandidate[];
}
