import type { BmiCategory, BmiStandard } from '../types/profile.js';

/**
 * BMI 及其分级（§5.1）
 *
 * 两套标准都实现，由 profile.bmiStandard 切换，默认 'cn'。
 * 分级结果是英文 key，中文由前端映射 —— 改文案不该改数据库。
 */

/** 计算 BMI */
export function calcBmi(weightKg: number, heightCm: number): number {
  if (heightCm <= 0) throw new RangeError('身高必须大于 0');
  if (weightKg <= 0) throw new RangeError('体重必须大于 0');
  const heightM = heightCm / 100;
  return round1(weightKg / (heightM * heightM));
}

/**
 * BMI 分级
 *
 * 中国标准 WS/T 428-2013：
 *   <18.5 体重过低 / 18.5–24 正常 / 24–28 超重 / 28–32.5 肥胖 / ≥32.5 重度肥胖
 * WHO 标准：
 *   <18.5 偏瘦 / 18.5–25 正常 / 25–30 超重 / ≥30 肥胖
 */
export function classifyBmi(bmi: number, standard: BmiStandard = 'cn'): BmiCategory {
  if (standard === 'who') {
    if (bmi < 18.5) return 'underweight';
    if (bmi < 25) return 'normal';
    if (bmi < 30) return 'overweight';
    return 'obese';
  }
  // 中国标准
  if (bmi < 18.5) return 'underweight';
  if (bmi < 24) return 'normal';
  if (bmi < 28) return 'overweight';
  if (bmi < 32.5) return 'obese';
  return 'severe_obese';
}

/** 保留 1 位小数 */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
