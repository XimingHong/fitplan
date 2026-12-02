import type { CalorieTarget, ClampReason, Goal, MacroTarget } from '../types/profile.js';
import { round1 } from './bmi.js';

/**
 * 目标热量与宏量营养素分配（§5.2 / §5.3）
 */

/** 各目标的蛋白系数（g/kg 蛋白基数） */
export const PROTEIN_PER_KG: Readonly<Record<Goal, number>> = {
  cut: 2.0,
  maintain: 1.6,
  bulk: 1.8,
};

/** 脂肪供能占比 */
export const FAT_CALORIE_RATIO = 0.25;

/** 蛋白最多占多少热量 —— 防止大体重人群把碳水挤成极低值 */
export const MAX_PROTEIN_CALORIE_RATIO = 0.4;

/** 脂肪最低占比（激素需要） */
export const MIN_FAT_CALORIE_RATIO = 0.18;

/** 体重下降速度上限：每周不超过当前体重的 1% */
const MAX_DEFICIT_CALORIES_PER_KG = 11; // 1%体重/周 ≈ weightKg × 11 kcal/天

/** 增重上限：每天最多 +300 kcal */
const MAX_SURPLUS_KCAL = 300;

/** 绝对热量下限 */
export const ABSOLUTE_FLOOR_KCAL: Readonly<Record<'male' | 'female', number>> = {
  male: 1500,
  female: 1200,
};

/** 目标热量计算的输入 */
export interface CalorieTargetInput {
  sex: 'male' | 'female';
  weightKg: number;
  bmr: number;
  tdee: number;
  goal: Goal;
  /** 目标体重（cut 时用于算蛋白基数） */
  goalWeightKg: number;
}

/**
 * 计算目标热量
 *
 * 三重安全下限（按顺序应用）：
 *   ① 赤字不超过体重的 1%/周
 *   ② 不低于 BMR × 1.10
 *   ③ 不低于绝对下限（男 1500 / 女 1200）
 *
 * ⚠️ 赤字上限的量纲：kcal/天 与 kg 不同量纲，不能直接取 min。
 *    1 kg 体脂 ≈ 7700 kcal → 1% 体重/周 = weightKg × 0.01 × 7700 / 7 ≈ weightKg × 11
 */
export function calcCalorieTarget(input: CalorieTargetInput): CalorieTarget {
  const { sex, weightKg, bmr, tdee, goal } = input;

  let raw: number;
  let clampReason: ClampReason | null = null;

  if (goal === 'cut') {
    // 赤字上限 = min(500, 体重×11)。体重 < 45.5kg 时是「1%/周」规则在起作用，
    // 这时要明确告知用户目标被体重规则限制了（而不是静默改小）。
    const weightCap = weightKg * MAX_DEFICIT_CALORIES_PER_KG;
    const maxDeficit = Math.min(500, weightCap);
    raw = tdee - maxDeficit;
    if (weightCap < 500) clampReason = 'max_deficit';
  } else if (goal === 'bulk') {
    // 增重上限必须真正接线：不超过 TDEE 的 1.15 倍
    raw = Math.min(tdee + MAX_SURPLUS_KCAL, tdee * 1.15);
  } else {
    raw = tdee;
  }

  // 应用安全下限
  const bmrFloor = bmr * 1.1;
  const absoluteFloor = ABSOLUTE_FLOOR_KCAL[sex];
  let targetKcal = raw;

  // 两个下限取较高者生效，钳制原因按【真正起作用的那个】判定
  const effectiveFloor = Math.max(absoluteFloor, bmrFloor);
  if (targetKcal < effectiveFloor) {
    targetKcal = effectiveFloor;
    clampReason = bmrFloor > absoluteFloor ? 'bmr_floor' : 'absolute_floor';
  }

  // 增重场景：raw 被 TDEE×1.15 截断
  if (goal === 'bulk' && raw < tdee + MAX_SURPLUS_KCAL) {
    clampReason = 'max_surplus';
  }

  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    palTotal: 0, // 由 calcTdee 填入，这里不重复计算
    rawTarget: Math.round(raw),
    targetKcal: Math.round(targetKcal),
    clamped: clampReason !== null,
    clampReason,
  };
}

/** 宏量分配的输入 */
export interface MacroInput {
  targetKcal: number;
  weightKg: number;
  goal: Goal;
  /** 目标体重（cut 时作为蛋白基数） */
  goalWeightKg: number;
}

/**
 * 宏量营养素分配 + 配平
 *
 * 蛋白基数用**目标体重**（cut 时），不是当前体重 —— 否则大体重人群按当前体重算
 * 会把碳水挤到 0.5 g/kg，减脂期必然掉代谢（§5.3）。
 *
 * 配平保证 |4P + 4C + 9F − target| ≤ 5 kcal。
 */
export function allocateMacros(input: MacroInput): MacroTarget {
  const { targetKcal, weightKg, goal, goalWeightKg } = input;

  // 蛋白基数：减脂按目标体重，其余按当前体重
  const proteinBaseKg = goal === 'cut' ? Math.min(goalWeightKg, weightKg) : weightKg;

  // 蛋白：按系数算，但硬上限 40% 热量
  const proteinCapG = (targetKcal * MAX_PROTEIN_CALORIE_RATIO) / 4;
  let proteinG = Math.round(proteinBaseKg * PROTEIN_PER_KG[goal]);
  if (proteinG > proteinCapG) proteinG = Math.floor(proteinCapG);

  let fatG = Math.round((targetKcal * FAT_CALORIE_RATIO) / 9);
  let carbsG = Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4);

  /* v8 ignore start */
  // ⚠️ 下面是【防御性兜底】，按设计不可达：
  //    蛋白 ≤ 40% 热量、脂肪 = 25% 热量 ⇒ 碳水 ≥ 35% 热量 > 0。
  //    保留它是为了防止将来改动上限系数后静默产出负碳水。
  if (carbsG < 0) {
    // 碳水为负 → 根因是蛋白太高，先回缩蛋白
    proteinG = Math.floor((targetKcal * 0.35) / 4);
    carbsG = Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4);

    if (carbsG < 0) {
      // 仍不够 → 回缩脂肪（保底 18%）
      fatG = Math.floor((targetKcal * MIN_FAT_CALORIE_RATIO) / 9);
      carbsG = Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4);
    }

    if (carbsG < 0) {
      throw new RangeError('目标热量与体重不匹配：无法配平宏量营养素');
    }
  }
  /* v8 ignore stop */

  const computedKcal = proteinG * 4 + carbsG * 4 + fatG * 9;
  const errorKcal = Math.abs(computedKcal - targetKcal);

  return {
    targetKcal: Math.round(targetKcal),
    proteinG,
    carbsG,
    fatG,
    computedKcal,
    errorKcal,
  };
}

/** 计算某宏量提供的热量 */
export function macroCalories(proteinG: number, carbsG: number, fatG: number): number {
  return proteinG * 4 + carbsG * 4 + fatG * 9;
}

/** 保留 1 位小数（供本模块使用） */
export { round1 };
