import type { ExerciseSeed, Part, Pattern, EquipmentType } from '../src/calc/training.js';
import type { DietFood, FoodCategory } from '../src/calc/diet.js';

/**
 * 测试夹具：生成确定性的动作库与食物池
 *
 * 刻意覆盖各种边界情况：同名不同器械、同部位不同角度、barbell 有降级链、
 * 食物有高蛋白/高碳水/高脂肪/蔬菜等不同类型。
 */

const PARTS: Part[] = [
  'chest',
  'back',
  'legs',
  'shoulders',
  'biceps',
  'triceps',
  'core',
  'full_body',
  'glutes',
];

const EQUIPMENTS: EquipmentType[] = [
  'bodyweight',
  'dumbbell',
  'barbell',
  'machine',
  'band',
  'kettlebell',
  'cardio',
];

/** 生成一个确定性的伪随机数（同一 seed 永远同一结果） */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** 生成测试用动作库 */
export function makeExercisePool(): ExerciseSeed[] {
  const rng = makeRng(42);
  const pool: ExerciseSeed[] = [];
  const patternsByPart: Record<Part, Pattern[]> = {
    chest: ['horizontal_push', 'isolation'],
    back: ['vertical_pull', 'horizontal_pull', 'isolation'],
    legs: ['squat', 'hinge', 'isolation'],
    shoulders: ['vertical_push', 'isolation'],
    biceps: ['isolation'],
    triceps: ['isolation'],
    core: ['isolation', 'rotation'],
    full_body: ['squat', 'hinge', 'horizontal_push', 'horizontal_pull'],
    glutes: ['hinge', 'isolation'],
    cardio: ['isolation'],
  };

  for (const part of PARTS) {
    const patterns = patternsByPart[part];
    for (const pattern of patterns) {
      for (const equipment of EQUIPMENTS) {
        // 只让部分组合存在，模拟真实动作库不是笛卡尔积
        if (rng() > 0.45) continue;
        // cardio 只用 cardio 器械
        if (part === 'cardio' && equipment !== 'cardio') continue;

        const difficulty: ExerciseSeed['difficulty'] =
          rng() < 0.7 ? 'beginner' : rng() < 0.8 ? 'intermediate' : 'advanced';

        const name = `${part}-${pattern}-${equipment}-${pool.length}`;

        // 构造降级链：barbell/machine 降级到同 pattern 同 part 的其他器械
        const alternatives: string[] = [];
        if (equipment === 'barbell' || equipment === 'machine') {
          for (const alt of ['dumbbell', 'bodyweight', 'band'] as EquipmentType[]) {
            const altName = `${part}-${pattern}-${alt}-`;
            const found = pool.find((p) => p.name.startsWith(altName));
            if (found) alternatives.push(found.name);
          }
        }

        pool.push({
          name,
          nameEn: null,
          part,
          subPart: pattern === 'horizontal_push' ? 'flat' : null,
          equipment,
          difficulty,
          pattern,
          sets: 3,
          reps: '8-12',
          restSec: 90,
          tempo: null,
          keyPoints: ['要点一', '要点二', '要点三'],
          mistakes: ['错误一'],
          unilateral: false,
          alternatives,
        });
      }
    }
  }

  // 补一个 cardio 动作
  pool.push({
    name: 'cardio-快走',
    nameEn: 'Brisk Walking',
    part: 'cardio',
    subPart: null,
    equipment: 'cardio',
    difficulty: 'beginner',
    pattern: 'isolation',
    sets: 1,
    reps: '20',
    restSec: 0,
    tempo: null,
    keyPoints: ['保持自然步频'],
    mistakes: [],
    unilateral: false,
    alternatives: [],
  });

  return pool;
}

/** 生成测试用食物池 */
export function makeFoodPool(): DietFood[] {
  const foods: Array<[string, FoodCategory, number, number, number, number]> = [
    // name, category, kcal, protein, carbs, fat (每 100g)
    ['鸡胸脯肉', 'protein', 133, 31.4, 0, 3.6],
    ['瘦牛肉', 'protein', 106, 20.2, 1.2, 2.3],
    ['鸡蛋', 'protein', 144, 13.3, 2.8, 8.8],
    ['豆腐(代表值)', 'protein', 82, 8.1, 1.9, 3.7],
    ['纯牛奶', 'protein', 54, 3.0, 3.4, 3.2],
    ['米饭(蒸)', 'carb', 116, 2.6, 25.9, 0.3],
    ['面条(干切面)', 'carb', 350, 11.4, 74.5, 0.5],
    ['燕麦', 'carb', 377, 15, 61, 6.7],
    ['玉米(鲜)', 'carb', 112, 4, 22.8, 1.2],
    ['马铃薯(蒸)', 'carb', 87, 1.9, 20.1, 0.2],
    ['白米饭', 'carb', 116, 2.6, 25.9, 0.3],
    ['大白菜', 'vegetable', 17, 1.5, 3.2, 0.1],
    ['西兰花', 'vegetable', 36, 4.1, 4.3, 0.6],
    ['菠菜', 'vegetable', 28, 2.6, 4.5, 0.3],
    ['黄瓜', 'vegetable', 16, 0.8, 2.9, 0.2],
    ['苹果', 'fruit', 53, 0.2, 13.5, 0.2],
    ['香蕉', 'fruit', 93, 1.4, 22, 0.2],
    ['花生(炒)', 'fat', 601, 23.8, 21.7, 44.3],
    ['色拉油', 'fat', 898, 0, 0, 99.8],
    ['五花肉', 'protein', 508, 7.7, 2.4, 53],
  ];

  return foods.map(([name, category, kcal, protein, carbs, fat], i) => ({
    id: i + 1,
    name,
    category,
    kcalPer100: kcal,
    proteinPer100: protein,
    carbsPer100: carbs,
    fatPer100: fat,
    unitHint: null,
  }));
}
