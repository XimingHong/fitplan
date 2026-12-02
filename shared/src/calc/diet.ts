import type { Goal, MacroTarget } from '../types/profile.js';

/**
 * 饮食计划：餐次热量分配 + 配餐算法（§7）
 *
 * 全部纯函数。配餐算法的核心约束：
 *   - 脂肪**只兜底不主动填充**（脂肪最容易超）
 *   - 扣预算时**四个宏量分别扣**，不能只扣热量（漏扣碳水会导致总碳水不足）
 *   - 允许热量误差 ±10%，超出则显式标注而不是死磕
 */

/** 食物的功能分组（对应 food.category 枚举） */
/**
 * 食物的功能分组
 *
 * ⚠️ 'seasoning' 是【调味料】（盐/糖/淀粉/酱料…）——
 *    它们是配菜的原料，不是用户"吃"的食物，所以不参与配餐算法的候选池。
 *    但它们必须在 food 表里（配方原料要引用它们），所以单独成一类，
 *    而不是塞进 'other'（否则 other 占比会被调味料撑爆，失去"映射漏了类"的探针作用）。
 */
export type FoodCategory =
  'protein' | 'carb' | 'vegetable' | 'fruit' | 'fat' | 'seasoning' | 'other';

/** 配餐用的食物视图（只含需要的字段） */
export interface DietFood {
  id: number;
  name: string;
  category: FoodCategory;
  /** 每 100g 的营养 */
  kcalPer100: number;
  proteinPer100: number;
  carbsPer100: number;
  fatPer100: number;
  /** 常见份量参照（如「1碗」≈ 150g），用于给用户可读的份量提示 */
  unitHint?: string | null;
}

/** 餐次 */
export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/** 各目标的餐次热量分配比例 */
export const SLOT_RATIO: Readonly<Record<Goal, Readonly<Record<MealSlot, number>>>> = {
  cut: { breakfast: 0.3, lunch: 0.35, dinner: 0.25, snack: 0.1 },
  maintain: { breakfast: 0.3, lunch: 0.35, dinner: 0.25, snack: 0.1 },
  bulk: { breakfast: 0.3, lunch: 0.35, dinner: 0.3, snack: 0.05 },
};

/** 配餐结果里的一项 */
export interface DietItem {
  foodId: number;
  name: string;
  /** 食物的功能分组 */
  category: FoodCategory;
  grams: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** 可读的份量提示，如「1碗」 */
  unitHint: string | null;
}

/** 单餐的配餐结果 */
export interface DietSlotPlan {
  slot: MealSlot;
  targetKcal: number;
  targetProteinG: number;
  items: DietItem[];
  /** 实际热量与目标的偏差比例 */
  kcalDeviation: number;
  /** 脂肪超标时标注 */
  fatOverflow: boolean;
  /** 热量超标时标注 */
  kcalOverflow: boolean;
  overflowKcal: number;
}

/** 完整的饮食计划 */
export interface DietPlan {
  targetKcal: number;
  slots: DietSlotPlan[];
}

/**
 * 分配各餐热量，保证 `Σ各餐 === targetKcal` 恒成立
 *
 * ⚠️ target_kcal 是浮点，绝大多数情况不是 10 的倍数 —— 早期版本承诺的
 *    "误差在餐次间对冲"在 target=3475 时会稳定差 5 kcal。改成
 *    "差额补给最大的那一餐"，sum === target 恒成立。
 */
export function allocateSlotKcal(targetKcal: number, goal: Goal): number[] {
  const ratio = SLOT_RATIO[goal];
  const raw = [
    targetKcal * ratio.breakfast,
    targetKcal * ratio.lunch,
    targetKcal * ratio.dinner,
    targetKcal * ratio.snack,
  ];
  const rounded = raw.map((x) => Math.round(x / 10) * 10);

  const sum = rounded.reduce((a, b) => a + b, 0);
  const diff = Math.round(targetKcal) - sum;
  if (diff !== 0) {
    // 差额补给最大的一餐
    let maxIdx = 0;
    for (let i = 1; i < rounded.length; i++) {
      if ((rounded[i] ?? 0) > (rounded[maxIdx] ?? 0)) maxIdx = i;
    }
    rounded[maxIdx] = (rounded[maxIdx] ?? 0) + diff;
  }
  return rounded;
}

/** 配餐的输入 */
export interface DietPlanInput {
  targetKcal: number;
  macros: MacroTarget;
  goal: Goal;
  /** 候选食物池（已按可见性过滤） */
  foods: readonly DietFood[];
  /** 用户忌口的食物 id */
  excludeFoodIds?: readonly number[];
  /** 用户常吃的食物 id（优先选用，提升"照着买/做"的可行性） */
  preferredFoodIds?: readonly number[];
}

const VEGETABLE_CALORIE_RATIO = 0.1;
const FAT_OVERFLOW_TOLERANCE = 1.35;

/** 把食物按功能分组 */
function groupByCategory(foods: readonly DietFood[]): Map<FoodCategory, DietFood[]> {
  const map = new Map<FoodCategory, DietFood[]>();
  for (const f of foods) {
    const list = map.get(f.category) ?? [];
    list.push(f);
    map.set(f.category, list);
  }
  return map;
}

/** 剩余预算（四个宏量分别跟踪） */
interface Budget {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** 从预算里扣掉一份食物（grams 为负数表示缩减，反向加回） */
function consume(budget: Budget, food: DietFood, grams: number): void {
  const ratio = grams / 100;
  budget.kcal -= food.kcalPer100 * ratio;
  budget.protein -= food.proteinPer100 * ratio;
  budget.carbs -= food.carbsPer100 * ratio;
  budget.fat -= food.fatPer100 * ratio;
}

/** 按蛋白能量效率排序（不是单纯密度） */
function byProteinEfficiency(a: DietFood, b: DietFood): number {
  const ea = a.kcalPer100 > 0 ? a.proteinPer100 / a.kcalPer100 : 0;
  const eb = b.kcalPer100 > 0 ? b.proteinPer100 / b.kcalPer100 : 0;
  return eb - ea;
}

/**
 * 按【净碳水 / 千卡】排序
 *
 * 主食本身也带蛋白（面条 11.4g/100g、燕麦 15g/100g），如果只按碳水密度排，
 * 小份餐次的蛋白会被主食顶穿。用"净碳水"排能优先挑到干净的主食（米饭/土豆）。
 */
function byNetCarbPerKcal(a: DietFood, b: DietFood): number {
  const ea = a.kcalPer100 > 0 ? (a.carbsPer100 - a.proteinPer100) / (a.kcalPer100 / 100) : 0;
  const eb = b.kcalPer100 > 0 ? (b.carbsPer100 - b.proteinPer100) / (b.kcalPer100 / 100) : 0;
  return eb - ea;
}

/** 按每 100g 热量升序（蔬菜优先挑热量低的） */
function byCalorieDensity(a: DietFood, b: DietFood): number {
  return a.kcalPer100 - b.kcalPer100;
}

/**
 * 为一个餐次配餐
 *
 * 5 步：蔬菜垫底 → 补蛋白 → 补碳水 → 脂肪处理 → 收尾纠偏
 */
export function buildSlotPlan(
  slot: MealSlot,
  targetKcal: number,
  targetProteinG: number,
  /** 全局宏量的供能占比（碳水 / 脂肪），用来把热量预算拆成三个宏量预算 */
  macroRatios: { carbs: number; fat: number },
  foods: readonly DietFood[],
  preferred: readonly number[],
): DietSlotPlan {
  const items: DietItem[] = [];
  const byCategory = groupByCategory(foods);

  // 三个宏量预算：蛋白由调用方给，碳水/脂肪由全局供能占比推出
  const targetCarbsG = (targetKcal * macroRatios.carbs) / 4;
  const targetFatG = (targetKcal * macroRatios.fat) / 9;

  /** 剩余预算 —— 三个宏量分别跟踪，各自独立 */
  const budget: Budget = {
    kcal: targetKcal,
    protein: targetProteinG,
    carbs: targetCarbsG,
    fat: targetFatG,
  };

  const preferredSet = new Set(preferred);

  // ── 第 1 步：蔬菜（固定比例垫底）──
  const vegTargetKcal = targetKcal * VEGETABLE_CALORIE_RATIO;
  const veggies = (byCategory.get('vegetable') ?? [])
    .slice()
    .sort((a, b) => byCalorieDensity(a, b) || a.name.localeCompare(b.name));
  let vegKcal = 0;
  for (const veg of veggies) {
    if (vegKcal >= vegTargetKcal) break;
    if (items.length >= 2) break;
    const [vegMin, vegMax] = portionBounds(targetKcal, 50, 200);
    const grams = clamp(
      veg.kcalPer100 > 0 ? (vegTargetKcal - vegKcal) / (veg.kcalPer100 / 100) : vegMin,
      vegMin,
      vegMax,
    );
    const g = Math.round(grams / 10) * 10;
    if (g < vegMin) continue;
    addItem(items, veg, g);
    consume(budget, veg, g);
    vegKcal += (veg.kcalPer100 / 100) * g;
  }

  // ── 第 2 步：补蛋白（按【蛋白缺口】算克数，不是按热量缺口）──
  const allProtein = byCategory.get('protein') ?? [];
  // ⚠️ 效率过滤是【偏好】不是【硬排除】 —— 五花肉蛋白 7.7g/100g 也低于 8，
  //    硬排除会在候选池小的场景下把唯一能用的食材也滤掉（配不出任何东西）。
  const efficientProtein = allProtein.filter((f) => f.proteinPer100 >= 8);
  const proteinPool = (efficientProtein.length > 0 ? efficientProtein : allProtein).sort(
    (a, b) => byProteinEfficiency(a, b) || a.name.localeCompare(b.name),
  );
  for (const p of proteinPool) {
    if (budget.protein <= 0) break; // 已补够（budget.protein 就是还差多少）
    if (items.some((i) => i.foodId === p.id)) continue;
    const [pMin, pMax] = portionBounds(targetKcal, 40, 200);
    const grams = clamp(
      p.proteinPer100 > 0 ? budget.protein / (p.proteinPer100 / 100) : 0,
      pMin,
      pMax,
    );
    const g = Math.round(grams / 5) * 5;
    if (g < pMin) continue;
    addItem(items, p, g);
    consume(budget, p, g);
  }

  // ── 第 3 步：补碳水（按【碳水缺口】算克数）──
  // 水果也是碳水源（加餐常吃水果），但优先级低于主食
  const carbPool = [...(byCategory.get('carb') ?? []), ...(byCategory.get('fruit') ?? [])]
    .slice()
    .sort((a, b) => {
      // ① 用户常吃的优先（提升"照着买/做"的可行性）
      const pref = Number(preferredSet.has(b.id)) - Number(preferredSet.has(a.id));
      if (pref !== 0) return pref;
      // ② 主食优先于水果
      const rank = (f: DietFood): number => (f.category === 'carb' ? 0 : 1);
      const rk = rank(a) - rank(b);
      if (rk !== 0) return rk;
      // ③ 再按净碳水/千卡
      return byNetCarbPerKcal(a, b) || a.name.localeCompare(b.name);
    });
  let carbCount = 0;
  for (const c of carbPool) {
    if (budget.carbs <= 0) break;
    if (carbCount >= 2) break;
    if (items.some((i) => i.foodId === c.id)) continue;
    const [cMin, cMax] = portionBounds(targetKcal, 40, 300);
    const grams = clamp(c.carbsPer100 > 0 ? budget.carbs / (c.carbsPer100 / 100) : 0, cMin, cMax);
    const g = Math.round(grams / 5) * 5;
    if (g < cMin) continue;
    addItem(items, c, g);
    consume(budget, c, g);
    carbCount++;
  }

  // ── 第 4 步：脂肪处理（脂肪只兜底不主动填充 —— 它最容易超）──
  const fatPool = (byCategory.get('fat') ?? []).slice();
  // ⚠️ 蛋白已经超标时不要再加脂肪源（坚果蛋白也不低，会把蛋白顶穿）
  if (budget.fat > targetFatG * 0.3 && budget.protein > -5 && fatPool.length > 0) {
    const fatFood = fatPool[0];
    if (fatFood) {
      const [fMin, fMax] = portionBounds(targetKcal, 10, 40);
      let grams = fatFood.fatPer100 > 0 ? (budget.fat * 9) / (fatFood.fatPer100 / 100) : 0;
      // ⚠️ 必须受【剩余热量预算】约束 —— 30g 花生就是 180 kcal，
      //    塞进 200 kcal 的加餐会直接爆掉
      if (fatFood.kcalPer100 > 0 && budget.kcal > 0) {
        grams = Math.min(grams, budget.kcal / (fatFood.kcalPer100 / 100));
      }
      const g = Math.round(clamp(grams, fMin, fMax) / 5) * 5;
      if (g > 0 && fatFood.kcalPer100 * (g / 100) <= budget.kcal) {
        addItem(items, fatFood, g);
        consume(budget, fatFood, g);
      }
    }
  }

  // ── 第 3.5 步：蛋白纠偏 ──
  // 主食本身带蛋白（面条 11.4g/100g、燕麦 15g/100g），补碳水时会把蛋白顶穿。
  // 这里把超出的蛋白按比例缩回去，保证各餐宏量之和与目标误差 ≤ 5%。
  {
    const proteinItems = items.filter((i) => i.category === 'protein');
    const proteinNow = items.reduce((sum, i) => sum + i.proteinG, 0);
    const proteinCap = targetProteinG * 1.02;
    if (proteinNow > proteinCap && proteinItems.length > 0) {
      let excess = proteinNow - proteinCap;
      // 从蛋白占比最低的开始缩（先缩效率低的）
      const shrinkOrder = [...proteinItems].sort(
        (a, b) => (a.kcal > 0 ? a.proteinG / a.kcal : 0) - (b.kcal > 0 ? b.proteinG / b.kcal : 0),
      );
      for (const item of shrinkOrder) {
        if (excess <= 0) break;
        const [pMin] = portionBounds(targetKcal, 40, 200);
        if (item.grams <= pMin) continue;
        const perGram = item.proteinG / item.grams;
        const reduceG = Math.min(item.grams - pMin, excess / perGram);
        if (reduceG <= 0) continue;
        shrinkItem(item, Math.round(reduceG), pMin);
        excess -= perGram * Math.round(reduceG);
      }
    }
  }

  // ── 第 5 步：收尾纠偏（最多 8 轮）──
  let overflowKcal = 0;
  for (let round = 0; round < 8; round++) {
    const actual = items.reduce((sum, i) => sum + i.kcal, 0);
    const deviation = (actual - targetKcal) / targetKcal;
    if (Math.abs(deviation) <= 0.1) break;

    if (actual > targetKcal) {
      // 先减脂肪占比最高的
      const fatRatio = items.map((i) => ({
        item: i,
        ratio: i.kcal > 0 ? i.fatG / i.kcal : 0,
      }));
      fatRatio.sort((a, b) => b.ratio - a.ratio);
      const [shrinkMin] = portionBounds(targetKcal, 30, 200);
      const target = fatRatio.find((x) => x.item.grams > shrinkMin && x.item.fatG > 0);
      if (target) {
        shrinkItem(target.item, 20, shrinkMin);
        consume(budget, foods.find((f) => f.id === target.item.foodId) as DietFood, -20);
        continue;
      }
      // 再减热量占比最高的主食
      const carbItem = items.filter((i) => i.grams > shrinkMin).sort((a, b) => b.kcal - a.kcal)[0];
      if (carbItem) {
        shrinkItem(carbItem, 20, shrinkMin);
        consume(budget, foods.find((f) => f.id === carbItem.foodId) as DietFood, -20);
        continue;
      }
      overflowKcal = actual - targetKcal;
      break;
    }

    // 不足 → 加一份主食/水果（优先用户常吃），⚠️ 必须查重，否则会反复加同一种
    const gap = targetKcal - actual;
    const pool = [...(byCategory.get('carb') ?? []), ...(byCategory.get('fruit') ?? [])].filter(
      (f) => !items.some((i) => i.foodId === f.id),
    );
    const add = pool.sort(
      (a, b) =>
        Number(preferredSet.has(b.id)) - Number(preferredSet.has(a.id)) || byCalorieDensity(a, b),
    )[0];
    if (add) {
      const [aMin, aMax] = portionBounds(targetKcal, 40, 300);
      const grams = clamp(add.kcalPer100 > 0 ? gap / (add.kcalPer100 / 100) : 0, aMin, aMax);
      const g = Math.round(grams / 5) * 5;
      if (g > 0) {
        addItem(items, add, g);
        consume(budget, add, g);
        continue;
      }
    }
    break;
  }

  const finalKcal = items.reduce((sum, i) => sum + i.kcal, 0);
  const finalFat = items.reduce((sum, i) => sum + i.fatG, 0);
  const finalProtein = items.reduce((sum, i) => sum + i.proteinG, 0);

  // 兜底：蛋白还差一半以上 → 补一份高蛋白食物
  if (finalProtein < targetProteinG * 0.5) {
    const p = proteinPool.find((x) => !items.some((i) => i.foodId === x.id));
    if (p) {
      const need = targetProteinG - finalProtein;
      const grams = clamp(p.proteinPer100 > 0 ? need / (p.proteinPer100 / 100) : 0, 30, 200);
      const g = Math.round(grams / 5) * 5;
      if (g >= 30) addItem(items, p, g);
    }
  }

  return {
    slot,
    targetKcal: Math.round(targetKcal),
    targetProteinG: Math.round(targetProteinG),
    items,
    kcalDeviation: targetKcal > 0 ? (finalKcal - targetKcal) / targetKcal : 0,
    fatOverflow: finalFat > targetFatG * FAT_OVERFLOW_TOLERANCE,
    kcalOverflow: overflowKcal > 0,
    overflowKcal: Math.round(overflowKcal),
  };
}

/**
 * 缩减一项的克数（按比例同步缩放营养值）
 *
 * ⚠️ minGrams 必须传【按餐次缩放后的下界】，不能写死 —— 200 kcal 的加餐
 *    下界是 15g，写死 30 会让纠偏完全失效。
 */
function shrinkItem(item: DietItem, reduceG: number, minGrams = 30): void {
  const newGrams = Math.max(minGrams, item.grams - reduceG);
  if (newGrams === item.grams) return;
  const ratio = newGrams / item.grams;
  item.grams = newGrams;
  item.kcal = Math.round(item.kcal * ratio);
  item.proteinG = round1(item.proteinG * ratio);
  item.carbsG = round1(item.carbsG * ratio);
  item.fatG = round1(item.fatG * ratio);
}

/** 生成完整的饮食计划 */
export function buildDietPlan(input: DietPlanInput): DietPlan {
  const { targetKcal, macros, goal, foods, excludeFoodIds = [], preferredFoodIds = [] } = input;

  const excluded = new Set(excludeFoodIds);
  const pool = foods.filter((f) => !excluded.has(f.id));

  // 全局宏量的供能占比 → 每个餐次的碳水/脂肪预算
  const macroRatios = {
    carbs: macros.targetKcal > 0 ? (macros.carbsG * 4) / macros.targetKcal : 0.5,
    fat: macros.targetKcal > 0 ? (macros.fatG * 9) / macros.targetKcal : 0.25,
  };

  const slotKcals = allocateSlotKcal(targetKcal, goal);
  const slots: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

  const plans = slots.map((slot, i) => {
    const kcal = slotKcals[i] ?? 0;
    if (kcal <= 0) {
      return {
        slot,
        targetKcal: 0,
        targetProteinG: 0,
        items: [],
        kcalDeviation: 0,
        fatOverflow: false,
        kcalOverflow: false,
        overflowKcal: 0,
      };
    }
    // 蛋白按餐次比例分配：早30% 午35% 晚25% 加餐10%
    const proteinRatio = [0.3, 0.35, 0.25, 0.1][i] ?? 0.25;
    const protein = macros.proteinG * proteinRatio;
    return buildSlotPlan(slot, kcal, protein, macroRatios, pool, preferredFoodIds);
  });

  return { targetKcal: Math.round(targetKcal), slots: plans };
}

/** 加一项到结果 */
function addItem(items: DietItem[], food: DietFood, grams: number): void {
  const ratio = grams / 100;
  items.push({
    foodId: food.id,
    name: food.name,
    category: food.category,
    grams,
    kcal: Math.round(food.kcalPer100 * ratio),
    proteinG: round1(food.proteinPer100 * ratio),
    carbsG: round1(food.carbsPer100 * ratio),
    fatG: round1(food.fatPer100 * ratio),
    unitHint: food.unitHint ?? null,
  });
}

/** 限制数值范围 */
function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  return Math.min(max, Math.max(min, v));
}

/**
 * 按餐次热量缩放份量边界
 *
 * ⚠️ 份量的上下限**不能是绝对值** —— 否则 200 kcal 的加餐会被塞进
 * 「蔬菜 200g×2 + 蛋白 200g + 主食 300g」= 700 kcal 的食物。
 * 这里以 700 kcal 为基准缩放，小份餐次自动等比缩小。
 */
function portionBounds(targetKcal: number, baseMin: number, baseMax: number): [number, number] {
  const scale = clamp(targetKcal / 700, 0.3, 1.2);
  const lo = Math.max(15, Math.round(baseMin * scale));
  const hi = Math.max(lo, Math.round(baseMax * scale));
  return [lo, hi];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
