import { matchFood, tierOf, type MatchableFood } from '@fit/shared';
import type { FoodRepo } from '../repository/foodRepo.js';
import type { VisionProvider } from '../providers/vision.js';
import type { LlmProvider } from '../providers/llm.js';

/**
 * 识别服务：拍照 + 自然语言 → 同一套 items[]（§8）
 *
 * 两条输入路径共用同一条后端链路：
 *   识别 → 三级降级 JSON 解析 → zod 校验 → 名称匹配 → 组装可编辑 items
 * 用户确认后才写库。
 */

export interface RecognizedItem {
  /** 识别出的菜名（用户可改） */
  name: string;
  /** 估算的可食部分克数 */
  grams: number;
  /** 视觉/文本模型的置信度 0~1 */
  confidence: number;
  /** 与库内条目的匹配分 0~1 */
  matchScore: number;
  /** true = 营养数据来自模型估算，非库内权威数据 */
  estimated: boolean;
  /** 命中的库内条目 id（未命中为 null） */
  foodId: number | null;
  /** 按 grams 折算后的营养 */
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** 模型给的每 100g 估计（库内未命中时的兜底） */
  llmPer100g: { kcal: number; proteinG: number; carbsG: number; fatG: number } | null;
  /** 置信度低时的备选（用户可直接点选） */
  candidates: Array<{ foodId: number; name: string; kcal: number }>;
}

/** 视觉识别的 Prompt（附录 A.1） */
export const VISION_PROMPT = `你是一名专业的中文食物营养师助手。请分析这张用餐照片，识别出画面中每一种食物。

识别要求：
1. 逐个识别每道独立的食物/菜品（主食、荤菜、素菜、汤、饮料、零食），不要漏掉，
   也不要把同一道菜的组成部分拆成多道。
2. 菜名必须是具体的中文菜名，例如「红烧肉」「清炒西兰花」「白米饭」「水煮蛋」「拿铁咖啡」；
   不要写「肉类」「蔬菜」「一个碗」这种笼统描述。
3. 对每道菜估算可食部分的重量（单位：克）。这是去掉骨头/壳/不可食部分后实际能吃掉的重量。
   依据参照物判断大小：标准饭碗直径约 11cm 装米饭约 150–200g；标准餐盘直径约 23cm；
   鸡蛋约 50g；标准汤碗直径约 12cm。
   没有把握时给一个偏保守（偏低）的估计，不要给出离谱的大数。
4. 给出置信度 confidence，取值 0 到 1 的小数：
   0.9 以上=菜名明确且克数有可靠参照物；0.6–0.9=菜名明确但克数只能粗略估计；0.6 以下=非常不确定。
5. 同时给出该食物每 100 克的营养估计（kcal/蛋白质/碳水/脂肪，单位克），作为查不到营养库时的兜底。
6. 如果完全无法识别出任何食物（空盘子、风景、人物），返回空数组 items。

输出要求（极其重要）：只输出一个 JSON 对象，不要输出任何解释文字，不要用 Markdown 代码块包裹。
{
  "items": [
    { "name": "红烧肉", "grams": 120, "confidence": 0.85,
      "per100g": { "kcal": 380, "protein": 15.0, "carbs": 8.0, "fat": 31.0 } }
  ]
}
grams 必须是正整数；confidence 必须是 0–1 的数字；per100g 四个值必须是数字。
items 按画面中从主菜到配菜的顺序排列。`;

/** 自然语言识别的 Prompt（附录 A.1b） */
export const TEXT_PROMPT = `你是一名专业的中文食物营养师助手。用户用一句话描述他吃了什么，请解析成结构化的食物列表。

要求：
1. 把用户的描述拆成每一项独立的食物。识别中文口语表达：
   "两个鸡蛋、一碗粥、半份宫保鸡丁" → 鸡蛋(2个) / 粥(1碗) / 宫保鸡丁(半份)
   "一碗米饭配点青菜，还有个鸡腿" → 米饭 / 青菜 / 鸡腿
2. name 必须是具体的中文菜名（"红烧肉""白米饭""水煮蛋"），不要写"肉类""一个碗"。
3. grams 是【可食部分的重量】（克）。用户没说份量时按常见份量估计：
   一碗米饭 ≈ 150g，一碗粥 ≈ 300g，一个鸡蛋 ≈ 50g，一个鸡腿 ≈ 120g，
   一份炒菜 ≈ 200g，半份 ≈ 100g。宁可偏保守。
4. 用户明确说了数量/份量时按用户说的换算（两个鸡蛋 = 100g）。
5. 如果用户描述里包含食物以外的闲聊，忽略。
6. 如果完全无法解析出食物，返回空数组。

输出格式（极其重要）：只输出一个 JSON 对象，不要输出解释文字，不要用 Markdown 代码块包裹。
{
  "items": [
    { "name": "鸡蛋", "grams": 100, "confidence": 0.95,
      "per100g": { "kcal": 144, "protein": 13.3, "carbs": 2.8, "fat": 8.8 } }
  ]
}
grams 必须是正整数；confidence 必须是 0–1 的数字；per100g 四个值必须是数字。`;

/** 模型原始输出的一条 */
interface RawItem {
  name: string;
  grams: number;
  confidence: number;
  per100g?: { kcal: number; protein: number; carbs: number; fat: number };
}

/**
 * 三级降级 JSON 解析
 *
 * ① 直接 JSON.parse → ② 提取 ```json 代码块 → ③ 正则捞 {...} / [...]
 */
export function parseModelJson(raw: string): RawItem[] {
  const candidates: string[] = [];

  const trimmed = raw.trim();
  candidates.push(trimmed);

  // ② 代码块
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());

  // ③ 正则
  const arrMatch = trimmed.match(/\[[\s\S]*\]/);
  if (arrMatch?.[0]) candidates.push(arrMatch[0]);
  const objMatch = trimmed.match(/\{[\s\S]*\}/);
  if (objMatch?.[0]) candidates.push(objMatch[0]);

  for (const text of candidates) {
    try {
      const parsed: unknown = JSON.parse(text);
      const items = extractItems(parsed);
      if (items) return items;
    } catch {
      // 试下一个候选
    }
  }
  return [];
}

/** 从解析结果里提取 items 数组（兼容顶层是数组或 { items: [] }） */
function extractItems(parsed: unknown): RawItem[] | null {
  const raw = parsed as { items?: unknown } | unknown[];
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : null;
  if (!list) return null;

  const out: RawItem[] = [];
  for (const entry of list) {
    const item = sanitizeItem(entry);
    if (item) out.push(item);
  }
  return out;
}

/**
 * 字段裁剪（§8）—— 只保留合法且在范围内的值
 *
 * ⚠️ 模型输出**不可信**：它可能给出 grams: 99999 或 confidence: 5。
 *    这里统一裁剪，越界就丢弃而不是夹紧（夹紧会让一个离谱的值看起来可信）。
 */
function sanitizeItem(entry: unknown): RawItem | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const e = entry as Record<string, unknown>;

  const name = typeof e['name'] === 'string' ? e['name'].trim().slice(0, 60) : '';
  if (name.length === 0) return null;

  const gramsRaw = Number(e['grams']);
  if (!Number.isFinite(gramsRaw) || gramsRaw <= 0 || gramsRaw > 3000) return null;

  const confRaw = Number(e['confidence']);
  const confidence = Number.isFinite(confRaw) ? Math.min(1, Math.max(0, confRaw)) : 0.5;

  const p = e['per100g'] as Record<string, unknown> | undefined;
  const per100g = p
    ? {
        kcal: clampNum(p['kcal'], 0, 900),
        protein: clampNum(p['protein'], 0, 100),
        carbs: clampNum(p['carbs'], 0, 100),
        fat: clampNum(p['fat'], 0, 100),
      }
    : undefined;

  return { name, grams: Math.round(gramsRaw), confidence, ...(per100g ? { per100g } : {}) };
}

function clampNum(v: unknown, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

export interface RecognizeServiceDeps {
  foodRepo: FoodRepo;
  visionProvider: VisionProvider;
  llmProvider: LlmProvider;
}

export function createRecognizeService(deps: RecognizeServiceDeps) {
  const { foodRepo, visionProvider, llmProvider } = deps;

  /** 名称匹配 + 营养折算 */
  const buildItems = (rawItems: RawItem[]): RecognizedItem[] => {
    // ⚠️ 必须带别名 —— 否则"鸡胸"匹配不到"鸡胸脯肉"
    const pool: MatchableFood[] = foodRepo.listVisibleWithAliases(5000);

    return rawItems.map((raw) => {
      const matched = matchFood(raw.name, pool);
      const tier = tierOf(matched.score);

      // 命中且分数够高 → 用库内权威数据
      if (matched.food && tier === 'trusted') {
        const food = foodRepo.findById(matched.food.id, 0);
        if (food) {
          const ratio = raw.grams / 100;
          return {
            name: raw.name,
            grams: raw.grams,
            confidence: raw.confidence,
            matchScore: matched.score,
            estimated: false,
            foodId: food.id,
            kcal: Math.round(food.kcal * ratio),
            proteinG: round1(food.protein_g * ratio),
            carbsG: round1(food.carbs_g * ratio),
            fatG: round1(food.fat_g * ratio),
            llmPer100g: null,
            candidates: [],
          };
        }
      }

      // 未命中或分数不足 → 用模型自己的 per100g 兜底，标记为估算
      const raw100 = raw.per100g ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
      const per = {
        kcal: raw100.kcal,
        proteinG: raw100.protein,
        carbsG: raw100.carbs,
        fatG: raw100.fat,
      };
      const ratio = raw.grams / 100;

      // 低分时给几个备选让用户直接点选
      const candidates =
        matched.food && tier === 'confirm'
          ? [
              {
                foodId: matched.food.id,
                name: matched.food.name,
                kcal: Math.round((foodRepo.findById(matched.food.id, 0)?.kcal ?? 0) * ratio),
              },
            ]
          : [];

      return {
        name: raw.name,
        grams: raw.grams,
        confidence: raw.confidence,
        matchScore: matched.score,
        estimated: true,
        foodId: matched.food && tier !== 'weak' ? matched.food.id : null,
        kcal: Math.round(per.kcal * ratio),
        proteinG: round1(per.proteinG * ratio),
        carbsG: round1(per.carbsG * ratio),
        fatG: round1(per.fatG * ratio),
        llmPer100g: per,
        candidates,
      };
    });
  };

  /** 拍照识别 */
  const recognizeFromPhoto = async (
    imageBase64: string,
    mediaType: string,
  ): Promise<{ items: RecognizedItem[]; latencyMs: number; model: string }> => {
    const { raw, latencyMs } = await visionProvider.recognize({
      imageBase64,
      mediaType,
      prompt: VISION_PROMPT,
    });
    const items = buildItems(parseModelJson(raw));
    return { items, latencyMs, model: visionProvider.model };
  };

  /** 自然语言识别（复用同一条链路） */
  const recognizeFromText = async (
    text: string,
  ): Promise<{ items: RecognizedItem[]; model: string }> => {
    const raw = await llmProvider.complete({
      system: '你是一个只输出 JSON 的食物识别助手，不要输出任何解释文字。',
      user: `${TEXT_PROMPT}\n\n用户描述：${text}`,
    });
    const items = buildItems(parseModelJson(raw));
    return { items, model: llmProvider.model };
  };

  return { recognizeFromPhoto, recognizeFromText, buildItems, parseModelJson };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export type RecognizeService = ReturnType<typeof createRecognizeService>;
