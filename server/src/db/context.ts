import type { Db } from './connection.js';
import { createFoodRepo, type FoodRepo } from '../repository/foodRepo.js';
import { createMealRepo, type MealRepo } from '../repository/mealRepo.js';
import { createProfileRepo, type ProfileRepo } from '../repository/profileRepo.js';
import { createWeightRepo, type WeightRepo } from '../repository/weightRepo.js';
import {
  createExerciseRepo,
  createPlanRepo,
  type ExerciseRepo,
  type PlanRepo,
} from '../repository/exerciseRepo.js';
import { createPreferenceRepo, type PreferenceRepo } from '../repository/preferenceRepo.js';

/**
 * 仓储上下文：把 db 传给各个 repository
 *
 * repository 不自己开连接 —— 单用户应用一个 SQLite 连接就够了，
 * 所有仓储共享它（better-sqlite3 是同步的，没有连接池问题）。
 */
export interface Repos {
  food: FoodRepo;
  meal: MealRepo;
  profile: ProfileRepo;
  weight: WeightRepo;
  exercise: ExerciseRepo;
  plan: PlanRepo;
  preference: PreferenceRepo;
}

export function createRepos(db: Db): Repos {
  return {
    food: createFoodRepo(db),
    meal: createMealRepo(db),
    profile: createProfileRepo(db),
    weight: createWeightRepo(db),
    exercise: createExerciseRepo(db),
    plan: createPlanRepo(db),
    preference: createPreferenceRepo(db),
  };
}
