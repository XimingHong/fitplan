import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from '../connection.js';
import { applySchema } from '../migrate.js';
import { importCfct } from './import-cfct.js';
import { seedLibrary } from './seed-library.js';
import { seedUnits } from './seed-units.js';

/**
 * 种子入口：`npm run db:seed`
 *
 * 幂等 —— 重复执行结果一致，且 food.id 保持不变（历史 meal_item.food_id 不失效）。
 */

const dataDir = process.env['DATA_DIR'] ?? './data';
/** 种子数据目录（随包发布，容器里也能用） */
const SEED_DIR =
  process.env['SEED_DATA_DIR'] ?? join(dirname(fileURLToPath(import.meta.url)), 'data');

async function main(): Promise<void> {
  process.stdout.write('→ 导入 CFCT 中国食物成分表…\n');
  const db = createDb({ dataDir });

  try {
    // 幂等：先确保表结构存在，db:seed 可以独立跑
    await applySchema(db);

    const cfct = await importCfct(db, SEED_DIR);
    process.stdout.write(
      `   读取 ${cfct.downloaded} 条，新增 ${cfct.inserted}，更新 ${cfct.updated}，` +
        `跳过 ${cfct.skipped.length} 条\n`,
    );
    if (cfct.skipped.length > 0) {
      process.stdout.write(`   跳过明细：${cfct.skipped.join('、')}\n`);
    }
    process.stdout.write('   分类分布：');
    for (const [cat, n] of Object.entries(cfct.categoryCounts)) {
      process.stdout.write(` ${cat}=${n}`);
    }
    process.stdout.write('\n');
    const total = Object.values(cfct.categoryCounts).reduce((a, b) => a + b, 0);
    const otherPct = total > 0 ? (cfct.otherCount / total) * 100 : 0;
    process.stdout.write(`   other 占比 ${otherPct.toFixed(2)}%（要求 < 3%）\n`);
    if (otherPct >= 3) {
      process.stdout.write('   ⚠️  other 占比过高，CATEGORY_MAP 可能漏了分类\n');
    }

    if (cfct.failedDownloads.length > 0) {
      process.stdout.write(
        `\n   ⚠️⚠️ ${cfct.failedDownloads.length} 个分类下载失败 —— 食物库不完整！\n`,
      );
      for (const f of cfct.failedDownloads) {
        process.stdout.write(`      ${f.cat}: ${f.message.slice(0, 60)}\n`);
      }
      process.stdout.write(
        '   → 重跑 npm run db:seed 会用缓存补齐；或检查网络后删掉 data/cfct-cache 重下\n',
      );
    }

    process.stdout.write('→ 导入配方 / 快餐 / 别名 / 动作库…\n');
    const lib = await seedLibrary(db);
    process.stdout.write(
      `   补充常量 ${lib.supplements} 条，配方 ${lib.recipes} 道，快餐 ${lib.fastfood} 道，别名 ${lib.aliases} 条，` +
        `动作 ${lib.cookingMethods > 0 ? '已导入' : '未导入'}\n`,
    );

    const unitCount = seedUnits(db);
    process.stdout.write(`   份量单位 ${unitCount} 条\n`);
    if (lib.deadLinks.length > 0) {
      process.stdout.write(`   ⚠️  ${lib.deadLinks.length} 条死链（原料/别名在库里找不到）：\n`);
      for (const d of lib.deadLinks.slice(0, 20)) process.stdout.write(`      ${d}\n`);
      if (lib.deadLinks.length > 20) {
        process.stdout.write(`      ... 还有 ${lib.deadLinks.length - 20} 条\n`);
      }
    }

    const counts = {
      food: (db.prepare('SELECT COUNT(*) n FROM food WHERE user_id IS NULL').get() as { n: number })
        .n,
      alias: (db.prepare('SELECT COUNT(*) n FROM food_alias').get() as { n: number }).n,
      recipe: (db.prepare('SELECT COUNT(*) n FROM recipe').get() as { n: number }).n,
      exercise: (db.prepare('SELECT COUNT(*) n FROM exercise').get() as { n: number }).n,
    };
    process.stdout.write(
      `✅ 种子完成：food ${counts.food} / alias ${counts.alias} / recipe ${counts.recipe} / exercise ${counts.exercise}\n`,
    );

    // ⚠️ 下载失败必须让调用方知道 —— 否则"部分导入"看起来和"完整导入"一样
    if (cfct.failedDownloads.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    db.close();
  }
}

await main();
