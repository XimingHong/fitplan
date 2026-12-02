import { describe, expect, it } from 'vitest';
import { calcBmi, classifyBmi } from '../src/calc/bmi.js';
import { calcBmr, calcTdee, suggestActivityLevel, BASE_PAL } from '../src/calc/bmr.js';

describe('calcBmi', () => {
  it('70kg / 175cm → 22.9', () => {
    expect(calcBmi(70, 175)).toBeCloseTo(22.9, 1);
  });

  it('身高为 0 时抛错', () => {
    expect(() => calcBmi(70, 0)).toThrow(RangeError);
  });

  it('体重为 0 时抛错', () => {
    expect(() => calcBmi(0, 175)).toThrow(RangeError);
  });
});

describe('classifyBmi —— 中国标准 WS/T 428-2013', () => {
  const cases: Array<[number, string]> = [
    [17, 'underweight'],
    [18.4, 'underweight'],
    [18.5, 'normal'],
    [23.9, 'normal'],
    [24, 'overweight'],
    [27.9, 'overweight'],
    [28, 'obese'],
    [32.4, 'obese'],
    [32.5, 'severe_obese'],
    [40, 'severe_obese'],
  ];

  it.each(cases)('BMI %s → %s', (bmi, expected) => {
    expect(classifyBmi(bmi, 'cn')).toBe(expected);
  });
});

describe('classifyBmi —— WHO 标准', () => {
  const cases: Array<[number, string]> = [
    [17, 'underweight'],
    [18.5, 'normal'],
    [24.9, 'normal'],
    [25, 'overweight'],
    [29.9, 'overweight'],
    [30, 'obese'],
    [40, 'obese'],
  ];

  it.each(cases)('BMI %s → %s', (bmi, expected) => {
    expect(classifyBmi(bmi, 'who')).toBe(expected);
  });
});

describe('calcBmr —— Mifflin-St Jeor', () => {
  it('男 70kg/175cm/30岁 → 1648.75 → 1649', () => {
    // 10×70 + 6.25×175 − 5×30 + 5 = 700 + 1093.75 − 150 + 5 = 1648.75
    expect(calcBmr({ sex: 'male', weightKg: 70, heightCm: 175, age: 30 })).toBe(1649);
  });

  it('女 60kg/165cm/28岁 → 1330.25 → 1330', () => {
    // 10×60 + 6.25×165 − 5×28 − 161 = 600 + 1031.25 − 140 − 161 = 1330.25
    expect(calcBmr({ sex: 'female', weightKg: 60, heightCm: 165, age: 28 })).toBe(1330);
  });

  it('男女差值恒为 166（+5 与 −161 之差）', () => {
    const m = calcBmr({ sex: 'male', weightKg: 70, heightCm: 175, age: 30 });
    const f = calcBmr({ sex: 'female', weightKg: 70, heightCm: 175, age: 30 });
    expect(m - f).toBe(166);
  });
});

describe('calcTdee —— 活动水平与训练消耗不重复计算', () => {
  const bmr = 1663;

  it('无训练时 TDEE = BMR × 基础 PAL', () => {
    const r = calcTdee({ bmr, activityLevel: 'moderate', weeklyTrainingExtraKcal: 0 });
    expect(r.tdee).toBe(Math.round(bmr * BASE_PAL.moderate));
    expect(r.clamped).toBe(false);
  });

  it('训练消耗会叠加进等效系数', () => {
    const r = calcTdee({ bmr, activityLevel: 'moderate', weeklyTrainingExtraKcal: 700 });
    expect(r.palTotal).toBeGreaterThan(BASE_PAL.moderate);
    expect(r.tdee).toBeGreaterThan(Math.round(bmr * BASE_PAL.moderate));
  });

  it('⚠️ athlete + 高训练量不会被 1.9 上限吞掉训练消耗', () => {
    // 早期"上移版 PAL"方案在这里会静默丢掉 71 kcal
    const r = calcTdee({ bmr, activityLevel: 'athlete', weeklyTrainingExtraKcal: 500 });
    expect(r.palTotal).toBeGreaterThan(BASE_PAL.athlete);
    expect(r.clamped).toBe(false);
  });

  it('等效系数钳制在 [1.15, 2.2] 内', () => {
    const huge = calcTdee({ bmr, activityLevel: 'athlete', weeklyTrainingExtraKcal: 100000 });
    expect(huge.palTotal).toBeLessThanOrEqual(2.2);
    expect(huge.clampReason).toBe('pal_cap');

    const tiny = calcTdee({ bmr: 500, activityLevel: 'sedentary', weeklyTrainingExtraKcal: 0 });
    expect(tiny.palTotal).toBeGreaterThanOrEqual(1.15);
  });

  it('BMR ≤ 0 时抛错', () => {
    expect(() => calcTdee({ bmr: 0, activityLevel: 'light', weeklyTrainingExtraKcal: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('suggestActivityLevel', () => {
  it.each([
    [0, 'sedentary'],
    [1, 'sedentary'],
    [2, 'light'],
    [3, 'light'],
    [4, 'moderate'],
    [5, 'moderate'],
    [6, 'high'],
    [7, 'high'],
  ])('freq %s → %s', (freq, expected) => {
    expect(suggestActivityLevel(freq)).toBe(expected);
  });
});
