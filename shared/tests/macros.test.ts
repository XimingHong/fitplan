import { describe, expect, it } from 'vitest';
import { allocateMacros, calcCalorieTarget, macroCalories } from '../src/calc/macros.js';
import { calcGoalWeight } from '../src/calc/goal-weight.js';
import { computeTargets } from '../src/calc/compute.js';
import type { Goal, UserProfile } from '../src/types/profile.js';

describe('calcCalorieTarget', () => {
  const base = { sex: 'male' as const, weightKg: 70, bmr: 1649, tdee: 2500, goalWeightKg: 65 };

  it('cut: 赤字不超过体重的 1%/周（70kg → 70×11=770，上限取 500）', () => {
    const r = calcCalorieTarget({ ...base, goal: 'cut' });
    expect(r.rawTarget).toBe(2000);
    expect(r.targetKcal).toBe(2000);
    expect(r.clamped).toBe(false);
  });

  it('⚠️ BMR×1.10 下限会阻止过于激进的减脂目标', () => {
    // TDEE 2200 → 赤字 500 后是 1700，但 BMR×1.1 = 1814 > 1700 → 下限生效
    const r = calcCalorieTarget({ ...base, tdee: 2200, goal: 'cut' });
    expect(r.rawTarget).toBe(1700);
    expect(r.targetKcal).toBe(1814);
    expect(r.clampReason).toBe('bmr_floor');
  });

  it('cut: 小体重用户的赤字上限按 weightKg × 11 缩放', () => {
    const r = calcCalorieTarget({ ...base, weightKg: 40, bmr: 1400, tdee: 1800, goal: 'cut' });
    // 40 × 11 = 440 < 500
    expect(r.rawTarget).toBe(1360);
  });

  it('绝对下限：女 1200 / 男 1500', () => {
    const female = calcCalorieTarget({
      ...base,
      sex: 'female',
      bmr: 1000,
      tdee: 1200,
      goal: 'cut',
    });
    expect(female.targetKcal).toBe(1200);

    const male = calcCalorieTarget({ ...base, bmr: 1000, tdee: 1200, goal: 'cut' });
    expect(male.targetKcal).toBe(1500);
  });

  it('BMR×1.10 下限优先于绝对下限', () => {
    const r = calcCalorieTarget({ ...base, bmr: 1400, tdee: 1450, goal: 'cut' });
    // BMR×1.1 = 1540 > 1500
    expect(r.targetKcal).toBe(1540);
    expect(r.clampReason).toBe('bmr_floor');
    expect(r.clamped).toBe(true);
  });

  it('maintain: 等于 TDEE', () => {
    const r = calcCalorieTarget({ ...base, goal: 'maintain' });
    expect(r.targetKcal).toBe(2500);
    expect(r.clamped).toBe(false);
  });

  it('bulk: 上限 TDEE × 1.15 真正接线', () => {
    const r = calcCalorieTarget({ ...base, goal: 'bulk' });
    expect(r.targetKcal).toBe(2500 + 300);
    expect(r.clamped).toBe(false);

    // TDEE 很低时 +300 会超过 1.15 倍 → 被截断（但绝对下限 1500 优先）
    const capped = calcCalorieTarget({ ...base, bmr: 1200, tdee: 1300, goal: 'bulk' });
    expect(capped.rawTarget).toBe(Math.round(1300 * 1.15));
    expect(capped.clampReason).toBe('max_surplus');
    expect(capped.targetKcal).toBe(1500); // 男士绝对下限
  });
});

describe('allocateMacros —— 配平误差 < 5 kcal（全组合）', () => {
  const weights = [10, 25, 40, 55, 70, 85, 100, 120, 150, 200, 250, 300];
  const targets = [1200, 1500, 1800, 2000, 2200, 2500, 2800, 3000, 3500];
  const goals: Goal[] = ['cut', 'maintain', 'bulk'];

  it.each(weights.flatMap((w) => targets.flatMap((t) => goals.map((g) => [w, t, g] as const))))(
    '体重 %s kg / 目标 %s kcal / %s → 误差 ≤ 5 kcal',
    (weightKg, targetKcal, goal) => {
      const m = allocateMacros({
        targetKcal,
        weightKg,
        goal,
        goalWeightKg: Math.max(30, weightKg * 0.95),
      });
      expect(m.errorKcal).toBeLessThanOrEqual(5);
      expect(m.proteinG).toBeGreaterThanOrEqual(0);
      expect(m.carbsG).toBeGreaterThanOrEqual(0);
      expect(m.fatG).toBeGreaterThanOrEqual(0);
    },
  );

  it('cut 时蛋白按【目标体重】算，不按当前体重', () => {
    const m = allocateMacros({
      targetKcal: 2694,
      weightKg: 150,
      goal: 'cut',
      goalWeightKg: 130,
    });
    // 130 × 2.0 = 260g，不是 150 × 2.0 = 300g
    expect(m.proteinG).toBeLessThanOrEqual(260);
  });

  it('蛋白不超过总热量的 40%', () => {
    const m = allocateMacros({
      targetKcal: 1500,
      weightKg: 300,
      goal: 'cut',
      goalWeightKg: 300,
    });
    expect(m.proteinG * 4).toBeLessThanOrEqual(1500 * 0.4 + 4);
  });

  it('宏量加总能还原热量（误差 ≤ 5 kcal）', () => {
    const m = allocateMacros({
      targetKcal: 2200,
      weightKg: 70,
      goal: 'maintain',
      goalWeightKg: 70,
    });
    expect(
      Math.abs(macroCalories(m.proteinG, m.carbsG, m.fatG) - m.targetKcal),
    ).toBeLessThanOrEqual(5);
    expect(m.errorKcal).toBeLessThanOrEqual(5);
  });
});

describe('calcGoalWeight', () => {
  it('BMI 正常(22)的用户做 cut → 温和减脂 3%，不降 BMI 档位', () => {
    const r = calcGoalWeight({
      currentWeightKg: 70,
      heightCm: 175,
      currentBmi: 22.9,
      goal: 'cut',
      userTargetWeightKg: null,
    });
    expect(r.alreadyNormal).toBe(true);
    expect(r.targetWeightKg).toBeCloseTo(67.9, 1);
    expect(r.targetBmi).toBeGreaterThan(21.5);
  });

  it('BMI 超重的用户做 cut → 目标 BMI = clamp(当前−1, 18.5, 23)', () => {
    const r = calcGoalWeight({
      currentWeightKg: 90,
      heightCm: 175,
      currentBmi: 29.4,
      goal: 'cut',
      userTargetWeightKg: null,
    });
    expect(r.alreadyNormal).toBe(false);
    expect(r.targetBmi).toBeCloseTo(23, 1);
  });

  it('用户手填目标体重时优先', () => {
    const r = calcGoalWeight({
      currentWeightKg: 90,
      heightCm: 175,
      currentBmi: 29.4,
      goal: 'cut',
      userTargetWeightKg: 75,
    });
    expect(r.targetWeightKg).toBe(75);
  });

  it('maintain → 当前体重；bulk → ×1.05', () => {
    const m = calcGoalWeight({
      currentWeightKg: 70,
      heightCm: 175,
      currentBmi: 22.9,
      goal: 'maintain',
      userTargetWeightKg: null,
    });
    expect(m.targetWeightKg).toBe(70);

    const b = calcGoalWeight({
      currentWeightKg: 70,
      heightCm: 175,
      currentBmi: 22.9,
      goal: 'bulk',
      userTargetWeightKg: null,
    });
    expect(b.targetWeightKg).toBeCloseTo(73.5, 1);
  });

  it('估算周数用 0.5%/周', () => {
    const r = calcGoalWeight({
      currentWeightKg: 100,
      heightCm: 175,
      currentBmi: 32.7,
      goal: 'cut',
      userTargetWeightKg: 90,
    });
    // (100-90) / (100 × 0.005) = 20 周
    expect(r.weeks).toBe(20);
  });
});

describe('computeTargets —— 顶层入口', () => {
  const profile: UserProfile = {
    sex: 'male',
    age: 30,
    heightCm: 175,
    weightKg: 70,
    targetWeightKg: null,
    activityLevel: 'moderate',
    goal: 'cut',
    trainingFreq: 3,
    equipment: 'gym',
    bmiStandard: 'cn',
  };

  it('返回完整的计算结果', () => {
    const r = computeTargets({ profile });
    expect(r.bmi).toBeCloseTo(22.9, 1);
    expect(r.bmiCategory).toBe('normal');
    expect(r.calories.bmr).toBe(1649);
    expect(r.calories.tdee).toBeGreaterThan(1649);
    expect(r.macros.errorKcal).toBeLessThanOrEqual(5);
    expect(r.goalWeight.targetWeightKg).toBeCloseTo(67.9, 1);
  });

  it('训练消耗会抬高 TDEE', () => {
    const without = computeTargets({ profile });
    const withTraining = computeTargets({ profile, weeklyTrainingExtraKcal: 700 });
    expect(withTraining.calories.tdee).toBeGreaterThan(without.calories.tdee);
  });
});
