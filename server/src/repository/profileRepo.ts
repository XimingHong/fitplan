import type { Db } from '../db/connection.js';
import type { ActivityLevel, BmiStandard, Equipment, Goal, Sex } from '@fit/shared';

/**
 * 用户档案 repository
 *
 * ⚠️ 规则八（§10.3.1）：体重的唯一写入口是 weightService。
 *    这里只提供读取 + setWeight/markDerivedStale，由 weightService 调用。
 */

export interface ProfileRow {
  user_id: number;
  sex: Sex;
  age: number;
  height_cm: number;
  weight_kg: number;
  target_weight_kg: number | null;
  activity_level: ActivityLevel;
  goal: Goal;
  training_freq: number;
  equipment: Equipment;
  bmi_standard: BmiStandard;
  bmi: number | null;
  bmi_category: string | null;
  bmr: number | null;
  tdee: number | null;
  pal_total: number | null;
  target_kcal: number | null;
  target_protein_g: number | null;
  target_carbs_g: number | null;
  target_fat_g: number | null;
  goal_weight_kg: number | null;
  clamp_reason: string | null;
  computed_at: string | null;
  updated_at: string;
}

export function createProfileRepo(db: Db) {
  const find = (userId: number): ProfileRow | undefined =>
    db.prepare('SELECT * FROM user_profile WHERE user_id = ?').get(userId) as
      ProfileRow | undefined;

  /** 建档（INSERT，含初始体重） */
  const create = (
    userId: number,
    input: {
      sex: Sex;
      age: number;
      heightCm: number;
      /** 建档时的初始体重；【后续更新体重只能走 weightService】 */
      weightKg: number;
      targetWeightKg: number | null;
      activityLevel: ActivityLevel;
      goal: Goal;
      trainingFreq: number;
      equipment: Equipment;
      bmiStandard: BmiStandard;
    },
  ): void => {
    db.prepare(
      `INSERT INTO user_profile (
         user_id, sex, age, height_cm, weight_kg, target_weight_kg,
         activity_level, goal, training_freq, equipment, bmi_standard, updated_at
       ) VALUES (
         @user_id, @sex, @age, @height_cm, @weight_kg, @target_weight_kg,
         @activity_level, @goal, @training_freq, @equipment, @bmi_standard,
         datetime('now','localtime')
       )
       ON CONFLICT(user_id) DO UPDATE SET
         sex = excluded.sex,
         age = excluded.age,
         height_cm = excluded.height_cm,
         -- ⚠️ 不更新 weight_kg —— 体重是【唯一真相源】在 weight_log，
         --    只能由 weightService.record() 同步过来（规则八）
         target_weight_kg = excluded.target_weight_kg,
         activity_level = excluded.activity_level,
         goal = excluded.goal,
         training_freq = excluded.training_freq,
         equipment = excluded.equipment,
         bmi_standard = excluded.bmi_standard,
         updated_at = datetime('now','localtime')`,
    ).run({
      user_id: userId,
      sex: input.sex,
      age: input.age,
      height_cm: input.heightCm,
      weight_kg: input.weightKg,
      target_weight_kg: input.targetWeightKg,
      activity_level: input.activityLevel,
      goal: input.goal,
      training_freq: input.trainingFreq,
      equipment: input.equipment,
      bmi_standard: input.bmiStandard,
    });
  };

  /**
   * 更新档案（【不包含体重】）
   *
   * ⚠️ 体重只能由 weightService 写（规则八）—— 这里刻意没有 weightKg 参数。
   */
  const update = (
    userId: number,
    input: {
      sex: Sex;
      age: number;
      heightCm: number;
      targetWeightKg: number | null;
      activityLevel: ActivityLevel;
      goal: Goal;
      trainingFreq: number;
      equipment: Equipment;
      bmiStandard: BmiStandard;
    },
  ): void => {
    db.prepare(
      `UPDATE user_profile SET
         sex = @sex, age = @age, height_cm = @height_cm,
         target_weight_kg = @target_weight_kg, activity_level = @activity_level,
         goal = @goal, training_freq = @training_freq, equipment = @equipment,
         bmi_standard = @bmi_standard,
         updated_at = datetime('now','localtime')
       WHERE user_id = @user_id`,
    ).run({
      user_id: userId,
      sex: input.sex,
      age: input.age,
      height_cm: input.heightCm,
      target_weight_kg: input.targetWeightKg,
      activity_level: input.activityLevel,
      goal: input.goal,
      training_freq: input.trainingFreq,
      equipment: input.equipment,
      bmi_standard: input.bmiStandard,
    });
  };

  /** 写派生缓存（profileService 重算后调用） */
  const saveDerived = (
    userId: number,
    d: {
      bmi: number;
      bmiCategory: string;
      bmr: number;
      tdee: number;
      palTotal: number;
      targetKcal: number;
      targetProteinG: number;
      targetCarbsG: number;
      targetFatG: number;
      goalWeightKg: number;
      clampReason: string | null;
    },
  ): void => {
    db.prepare(
      `UPDATE user_profile SET
         bmi = @bmi, bmi_category = @bmi_category, bmr = @bmr, tdee = @tdee,
         pal_total = @pal_total, target_kcal = @target_kcal,
         target_protein_g = @target_protein_g, target_carbs_g = @target_carbs_g,
         target_fat_g = @target_fat_g, goal_weight_kg = @goal_weight_kg,
         clamp_reason = @clamp_reason,
         computed_at = datetime('now','localtime'),
         updated_at = datetime('now','localtime')
       WHERE user_id = @user_id`,
    ).run({
      // ⚠️ SQL 里用的是【列名】风格的下划线命名，参数对象必须一一对应
      user_id: userId,
      bmi: d.bmi,
      bmi_category: d.bmiCategory,
      bmr: d.bmr,
      tdee: d.tdee,
      pal_total: d.palTotal,
      target_kcal: d.targetKcal,
      target_protein_g: d.targetProteinG,
      target_carbs_g: d.targetCarbsG,
      target_fat_g: d.targetFatG,
      goal_weight_kg: d.goalWeightKg,
      clamp_reason: d.clampReason,
    });
  };

  /** 只更新体重（weightService 专用） */
  const setWeight = (userId: number, weightKg: number): void => {
    db.prepare(
      `UPDATE user_profile SET weight_kg = ?, updated_at = datetime('now','localtime')
       WHERE user_id = ?`,
    ).run(weightKg, userId);
  };

  /** 标记派生缓存失效 */
  const markDerivedStale = (userId: number): void => {
    db.prepare(`UPDATE user_profile SET computed_at = NULL WHERE user_id = ?`).run(userId);
  };

  return { find, create, update, saveDerived, setWeight, markDerivedStale };
}

export type ProfileRepo = ReturnType<typeof createProfileRepo>;
