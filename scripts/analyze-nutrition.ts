import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 分析全库的营养自洽偏差分布
 *
 * 用来给验收检查定一个"有依据"的容差，而不是拍脑袋。
 */

const dataDir = process.env['DATA_DIR'] ?? './data';
const dbPath = resolve(dataDir, 'fitplan.db');
if (!existsSync(dbPath)) {
  process.stderr.write(`找不到数据库：${dbPath}\n`);
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true });

const rows = db
  .prepare(
    `SELECT name, kcal, protein_g, carbs_g, fat_g, fiber_g FROM food
     WHERE user_id IS NULL AND kcal > 0`,
  )
  .all() as Array<{
  name: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
}>;

interface Dev {
  name: string;
  kcal: number;
  calc: number;
  absDiff: number;
  pct: number;
}

const devs: Dev[] = [];
for (const f of rows) {
  const carbsNoFiber = Math.max(0, f.carbs_g - (f.fiber_g ?? 0));
  const calc = f.protein_g * 4 + carbsNoFiber * 4 + f.fat_g * 9;
  devs.push({
    name: f.name,
    kcal: f.kcal,
    calc: Number(calc.toFixed(1)),
    absDiff: Math.abs(calc - f.kcal),
    pct: f.kcal > 0 ? (Math.abs(calc - f.kcal) / f.kcal) * 100 : 0,
  });
}

devs.sort((a, b) => b.pct - a.pct);

const pctSorted = devs.map((d) => d.pct).sort((a, b) => a - b);
const absSorted = devs.map((d) => d.absDiff).sort((a, b) => a - b);
const q = (arr: number[], p: number): number =>
  arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] ?? 0;

process.stdout.write(`样本 ${devs.length} 条\n`);
process.stdout.write(
  `绝对偏差  p50=${q(absSorted, 0.5).toFixed(1)}  p90=${q(absSorted, 0.9).toFixed(1)}  ` +
    `p95=${q(absSorted, 0.95).toFixed(1)}  p99=${q(absSorted, 0.99).toFixed(1)}  max=${absSorted[absSorted.length - 1]?.toFixed(1)}\n`,
);
process.stdout.write(
  `相对偏差  p50=${q(pctSorted, 0.5).toFixed(1)}%  p90=${q(pctSorted, 0.9).toFixed(1)}%  ` +
    `p95=${q(pctSorted, 0.95).toFixed(1)}%  p99=${q(pctSorted, 0.99).toFixed(1)}%  max=${pctSorted[pctSorted.length - 1]?.toFixed(1)}%\n`,
);
process.stdout.write('\n偏差最大的 10 条：\n');
for (const d of devs.slice(0, 10)) {
  process.stdout.write(
    `  ${d.name.padEnd(28)} kcal=${String(d.kcal).padStart(6)}  反推=${String(d.calc).padStart(6)}  ` +
      `偏差 ${d.absDiff.toFixed(1)} (${d.pct.toFixed(1)}%)\n`,
  );
}

const within = (absTol: number, pctTol: number): number =>
  devs.filter((d) => d.absDiff <= absTol || d.pct <= pctTol).length;

process.stdout.write('\n不同容差下的通过率：\n');
for (const [absTol, pctTol] of [
  [3, 10],
  [8, 20],
  [12, 25],
  [20, 30],
] as const) {
  const n = within(absTol, pctTol);
  process.stdout.write(
    `  容差 max(${absTol}kcal, ${pctTol}%) → ${n}/${devs.length} (${((n / devs.length) * 100).toFixed(1)}%)\n`,
  );
}

db.close();
