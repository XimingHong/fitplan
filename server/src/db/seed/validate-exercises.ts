import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 动作库校验（M2 交付物）
 *
 * 校验 exercises.json 是否满足 §6.1 的全部硬性覆盖要求。
 * ⚠️ 这不是"跑一下看看"，而是**守门人** —— 动作库不合格会直接导致
 *    训练计划编排出残缺的训练日（home 用户降级不下去、槽位空缺）。
 */

const here = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(here, 'data', 'exercises.json');

const PARTS = [
  'chest',
  'back',
  'legs',
  'shoulders',
  'biceps',
  'triceps',
  'core',
  'full_body',
  'cardio',
  'glutes',
] as const;

const EQUIPMENTS = [
  'bodyweight',
  'dumbbell',
  'barbell',
  'machine',
  'band',
  'kettlebell',
  'cardio',
] as const;

const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const;

const PATTERNS = [
  'squat',
  'hinge',
  'horizontal_push',
  'horizontal_pull',
  'vertical_push',
  'vertical_pull',
  'isolation',
  'rotation',
  'carry',
] as const;

/** 允许用 barbell 的 pattern */
const BARBELL_PATTERNS: readonly string[] = [
  'squat',
  'hinge',
  'horizontal_push',
  'horizontal_pull',
  'vertical_pull',
];

/** 允许用 barbell 的 part */
const BARBELL_PARTS: readonly string[] = ['chest', 'back', 'legs', 'glutes', 'shoulders'];

/** cardio 必须覆盖的项目 */
const CARDIO_REQUIRED = ['快走', '慢跑', '骑行', '跳绳', '椭圆机', '划船机', '爬楼梯'];

interface ExerciseRow {
  name: string;
  nameEn: string | null;
  part: string;
  subPart: string | null;
  equipment: string;
  difficulty: string;
  pattern: string;
  sets: number;
  reps: string;
  restSec: number;
  tempo: string | null;
  keyPoints: string[];
  mistakes: string[];
  unilateral: boolean;
  alternatives: string[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  stats: {
    total: number;
    byPart: Record<string, number>;
    byEquipment: Record<string, number>;
    byDifficulty: Record<string, number>;
    byPattern: Record<string, number>;
    unilateral: number;
  };
}

/** 校验动作库 */
export function validateExercises(rows: ExerciseRow[]): ValidationResult {
  const errors: string[] = [];
  const names = new Set<string>();
  const byName = new Map<string, ExerciseRow>();

  const byPart: Record<string, number> = {};
  const byEquipment: Record<string, number> = {};
  const byDifficulty: Record<string, number> = {};
  const byPattern: Record<string, number> = {};
  let unilateral = 0;

  // ① 枚举合法性
  for (const r of rows) {
    if (!PARTS.includes(r.part as (typeof PARTS)[number])) {
      errors.push(`枚举非法：part="${r.part}"（${r.name}）`);
    }
    if (!EQUIPMENTS.includes(r.equipment as (typeof EQUIPMENTS)[number])) {
      errors.push(`枚举非法：equipment="${r.equipment}"（${r.name}）`);
    }
    if (!DIFFICULTIES.includes(r.difficulty as (typeof DIFFICULTIES)[number])) {
      errors.push(`枚举非法：difficulty="${r.difficulty}"（${r.name}）`);
    }
    if (!PATTERNS.includes(r.pattern as (typeof PATTERNS)[number])) {
      errors.push(`枚举非法：pattern="${r.pattern}"（${r.name}）`);
    }
    if (typeof r.unilateral !== 'boolean') {
      errors.push(`unilateral 必须是布尔值（${r.name}）`);
    }
    if (!Array.isArray(r.keyPoints) || r.keyPoints.length < 3 || r.keyPoints.length > 5) {
      errors.push(`keyPoints 应为 3–5 条（${r.name}，实际 ${r.keyPoints?.length}）`);
    }
    if (!Array.isArray(r.mistakes) || r.mistakes.length < 2 || r.mistakes.length > 4) {
      errors.push(`mistakes 应为 2–4 条（${r.name}，实际 ${r.mistakes?.length}）`);
    }
    if (names.has(r.name)) errors.push(`name 重复：${r.name}`);
    names.add(r.name);
    byName.set(r.name, r);

    byPart[r.part] = (byPart[r.part] ?? 0) + 1;
    byEquipment[r.equipment] = (byEquipment[r.equipment] ?? 0) + 1;
    byDifficulty[r.difficulty] = (byDifficulty[r.difficulty] ?? 0) + 1;
    byPattern[r.pattern] = (byPattern[r.pattern] ?? 0) + 1;
    if (r.unilateral) unilateral++;
  }

  // ② 每个部位 ≥2 bodyweight 且 ≥2 dumbbell（cardio 除外）
  for (const part of PARTS) {
    if (part === 'cardio') continue;
    const partRows = rows.filter((r) => r.part === part);
    const bw = partRows.filter((r) => r.equipment === 'bodyweight').length;
    const db = partRows.filter((r) => r.equipment === 'dumbbell').length;
    if (bw < 2) errors.push(`${part} 的 bodyweight 动作不足 2 个（实际 ${bw}）`);
    if (db < 2) errors.push(`${part} 的 dumbbell 动作不足 2 个（实际 ${db}）`);
  }

  // ③ barbell 只用在允许的 pattern / part 上，且这 5 个 pattern 各 ≥1
  for (const r of rows) {
    if (r.equipment !== 'barbell') continue;
    if (!BARBELL_PATTERNS.includes(r.pattern)) {
      errors.push(`barbell 用在了不允许的 pattern 上：${r.name}（${r.pattern}）`);
    }
    if (!BARBELL_PARTS.includes(r.part)) {
      errors.push(`barbell 用在了不允许的 part 上：${r.name}（${r.part}）`);
    }
  }
  for (const p of BARBELL_PATTERNS) {
    const n = rows.filter((r) => r.equipment === 'barbell' && r.pattern === p).length;
    if (n < 1) errors.push(`pattern="${p}" 缺少 barbell 动作`);
  }

  // ④ cardio 覆盖 7 项
  for (const required of CARDIO_REQUIRED) {
    if (!rows.some((r) => r.name.includes(required) && r.part === 'cardio')) {
      errors.push(`cardio 缺少「${required}」`);
    }
  }

  // ⑤ alternatives 引用有效、无自引用
  for (const r of rows) {
    if (r.alternatives.includes(r.name)) {
      errors.push(`alternatives 自引用：${r.name}`);
    }
    for (const alt of r.alternatives) {
      if (!names.has(alt)) errors.push(`alternatives 指向不存在的动作：${r.name} → ${alt}`);
    }
    if (r.alternatives.length < 1 || r.alternatives.length > 3) {
      errors.push(`alternatives 长度应为 1–3（${r.name}，实际 ${r.alternatives.length}）`);
    }
  }

  // ⑥ barbell/machine 动作必须有【同 pattern 同 part】的轻器械替代
  //    —— 这是 home 用户能降级下去的前提（§6.3 规则 3）
  for (const r of rows) {
    if (r.equipment !== 'barbell' && r.equipment !== 'machine') continue;
    const hasFallback = r.alternatives.some((altName) => {
      const alt = byName.get(altName);
      return (
        alt !== undefined &&
        ['bodyweight', 'dumbbell', 'band'].includes(alt.equipment) &&
        alt.pattern === r.pattern &&
        alt.part === r.part
      );
    });
    if (!hasFallback) {
      errors.push(`缺少同 pattern 同 part 的轻器械替代：${r.name}（${r.part}/${r.pattern}）`);
    }
  }

  // ⑦ 数量与配额
  const expected: Record<string, number> = {
    chest: 12,
    back: 14,
    legs: 14,
    shoulders: 11,
    biceps: 8,
    triceps: 8,
    core: 9,
    full_body: 9,
    glutes: 7,
    cardio: 8,
  };
  for (const [part, n] of Object.entries(expected)) {
    const actual = byPart[part] ?? 0;
    if (actual !== n) errors.push(`${part} 应为 ${n} 个，实际 ${actual} 个`);
  }
  if (rows.length !== 100) errors.push(`总计应为 100 个动作，实际 ${rows.length} 个`);

  // ⑧ 难度分布
  const beginner = byDifficulty['beginner'] ?? 0;
  const intermediate = byDifficulty['intermediate'] ?? 0;
  const advanced = byDifficulty['advanced'] ?? 0;
  if (beginner < 60 || beginner > 78) errors.push(`beginner 数量异常：${beginner}（期望 ≈70）`);
  if (intermediate < 15 || intermediate > 30) {
    errors.push(`intermediate 数量异常：${intermediate}（期望 ≈22）`);
  }
  if (advanced < 4 || advanced > 14) errors.push(`advanced 数量异常：${advanced}（期望 ≈8）`);

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      total: rows.length,
      byPart,
      byEquipment,
      byDifficulty,
      byPattern,
      unilateral,
    },
  };
}

/** 读取并校验 */
export async function validateExercisesFile(file = DATA_FILE): Promise<ValidationResult> {
  const text = await readFile(file, 'utf-8');
  const rows = JSON.parse(text) as ExerciseRow[];
  return validateExercises(rows);
}

// 允许直接执行
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const result = await validateExercisesFile();
  const s = result.stats;
  process.stdout.write('动作库校验\n');
  process.stdout.write(`  总数 ${s.total}\n`);
  process.stdout.write(`  部位 ${JSON.stringify(s.byPart)}\n`);
  process.stdout.write(`  器械 ${JSON.stringify(s.byEquipment)}\n`);
  process.stdout.write(`  难度 ${JSON.stringify(s.byDifficulty)}\n`);
  process.stdout.write(`  模式 ${JSON.stringify(s.byPattern)}\n`);
  process.stdout.write(`  单侧动作 ${s.unilateral}\n`);
  if (result.ok) {
    process.stdout.write('✅ 全部校验通过\n');
  } else {
    process.stdout.write(`❌ ${result.errors.length} 项不通过：\n`);
    for (const e of result.errors) process.stdout.write(`   - ${e}\n`);
    process.exitCode = 1;
  }
}
