import type { Db } from '../connection.js';

/**
 * 份量单位种子（food_unit 表）
 *
 * ⚠️ 为什么需要：手动录入时要能选「1碗 / 1个 / 1罐」，
 *    而不是每次都手填克数。单位数据来自常识（一只鸡蛋约 50g，一碗米饭约 150g）。
 *
 * 数据来源：按【具体食物名】优先匹配（准确），匹配不到再按【分类】给默认单位。
 */

export interface UnitSeed {
  foodId: number;
  unitName: string;
  grams: number;
  /** food_unit.is_default 是 INTEGER（0/1） */
  isDefault: number;
}

/** 按具体食物名精确指定的份量（最准，优先用） */
const BY_NAME: Record<string, Array<[string, number]>> = {
  鸡蛋: [['个', 50]],
  鸡蛋白: [['个', 33]],
  鸡胸脯肉: [
    ['块', 120],
    ['份', 150],
  ],
  鸡腿: [['只', 120]],
  鸡翅: [['只', 50]],
  苹果: [['个', 200]],
  香蕉: [['根', 120]],
  橙: [['个', 200]],
  米饭: [
    ['碗', 150],
    ['份', 200],
  ],
  粳米饭: [['碗', 150]],
  籼米饭: [['碗', 150]],
  粥: [['碗', 300]],
  挂面: [['份', 100]],
  馒头: [['个', 100]],
  面包: [['片', 35]],
  牛奶: [
    ['杯', 250],
    ['盒', 250],
  ],
  纯牛奶: [
    ['杯', 250],
    ['盒', 250],
  ],
  酸奶: [
    ['杯', 150],
    ['盒', 100],
  ],
  豆浆: [['杯', 300]],
  豆腐: [['块', 100]],
  豆腐干: [['块', 30]],
  可乐: [
    ['罐', 330],
    ['瓶', 500],
  ],
  啤酒: [
    ['罐', 330],
    ['瓶', 500],
  ],
  一次性纸杯: [['杯', 200]],
  白粥: [['碗', 300]],
};

/** 按分类给的默认单位（兜底） */
const BY_CATEGORY: Record<string, Array<[string, number]>> = {
  protein: [['份', 100]],
  carb: [
    ['碗', 150],
    ['份', 100],
  ],
  vegetable: [['份', 200]],
  fruit: [
    ['个', 200],
    ['份', 150],
  ],
  fat: [['勺', 10]],
  other: [['份', 100]],
};

/**
 * 去掉所有括号内容，得到"核心名"
 *
 * ⚠️ CFCT 的名字带括号后缀：「纯牛奶（代表值，全脂）」「鸡蛋（代表值）」「米饭（蒸）」
 *    直接用原名匹配不上，要先剥掉括号内容。
 */
function coreName(name: string): string {
  return name
    .replace(/[（(［【[]([^）)］】\]]*)[）)］】\]]/g, '')
    .replace(/[（(［【[]/g, '')
    .replace(/[）)］】\]]/g, '')
    .trim();
}

/**
 * 生成份量单位
 *
 * @param foods food 表的行
 */
export function buildUnitSeeds(
  foods: Array<{ id: number; name: string; category: string }>,
): UnitSeed[] {
  const out: UnitSeed[] = [];

  for (const food of foods) {
    // 原名优先，其次去括号的核心名
    const byName = BY_NAME[food.name] ?? BY_NAME[coreName(food.name)];
    const units = byName ?? BY_CATEGORY[food.category] ?? BY_CATEGORY['other'];
    if (!units) continue;

    units.forEach(([unitName, grams], i) => {
      out.push({
        foodId: food.id,
        unitName,
        grams,
        isDefault: i === 0 ? 1 : 0,
      });
    });
  }

  return out;
}

/** 写入 food_unit（幂等） */
export function seedUnits(db: Db): number {
  const foods = db
    .prepare('SELECT id, name, category FROM food WHERE user_id IS NULL')
    .all() as Array<{ id: number; name: string; category: string }>;

  const seeds = buildUnitSeeds(foods);

  const insert = db.prepare(
    `INSERT INTO food_unit (food_id, unit_name, grams, is_default)
     VALUES (@food_id, @unit_name, @grams, @is_default)
     ON CONFLICT(food_id, unit_name) DO UPDATE SET grams = excluded.grams, is_default = excluded.is_default`,
  );

  const run = db.transaction(() => {
    for (const s of seeds) {
      insert.run({
        food_id: s.foodId,
        unit_name: s.unitName,
        grams: s.grams,
        is_default: s.isDefault,
      });
    }
  });
  run();

  return seeds.length;
}
