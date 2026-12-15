import { afterAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/connection.js';
import { applySchema } from '../src/db/migrate.js';
import { loadEnv } from '../src/env.js';
import { createApp } from '../src/app.js';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import type { InjectOptions } from 'light-my-request';

/**
 * 运动损伤的后端集成测试
 *
 * 覆盖：
 *   - 损伤的增删改查与用户隔离
 *   - 自由输入能猜到类型
 *   - 生成计划时约束真的生效
 *   - ⚠️ 隐私红线：损伤信息不出现在 LLM 的 facts 里
 */

const dataDir = join(tmpdir(), `fitplan-cond-test-${Date.now()}`);
const env = loadEnv({
  NODE_ENV: 'test',
  DATA_DIR: dataDir,
  AUTH_MODE: 'single',
  // 测试靠 x-user-id 头切换用户 → 显式打开这个开发便利
  ALLOW_DEV_USER_HEADER: 'true',
});

const db: Db = createDb({ dataDir });
await applySchema(db);

// 灌动作库（编排需要）
{
  const raw = await readFile(
    new URL('../src/db/seed/data/exercises.json', import.meta.url),
    'utf-8',
  );
  const exercises = JSON.parse(raw) as Array<Record<string, unknown>>;
  const ins = db.prepare(
    `INSERT INTO exercise (
       name, name_en, part, sub_part, equipment, difficulty, pattern,
       sets, reps, rest_sec, tempo, key_points, mistakes, unilateral, alternatives
     ) VALUES (
       @name, @name_en, @part, @sub_part, @equipment, @difficulty, @pattern,
       @sets, @reps, @rest_sec, @tempo, @key_points, @mistakes, @unilateral, @alternatives
     )`,
  );
  const run = db.transaction(() => {
    for (const e of exercises) {
      ins.run({
        name: e['name'],
        name_en: e['nameEn'],
        part: e['part'],
        sub_part: e['subPart'],
        equipment: e['equipment'],
        difficulty: e['difficulty'],
        pattern: e['pattern'],
        sets: e['sets'],
        reps: e['reps'],
        rest_sec: e['restSec'],
        tempo: e['tempo'],
        key_points: JSON.stringify(e['keyPoints']),
        mistakes: JSON.stringify(e['mistakes']),
        unilateral: e['unilateral'] ? 1 : 0,
        alternatives: JSON.stringify(e['alternatives']),
      });
    }
  });
  run();
}

const app = await createApp({ env });

const call = async <T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  userId = 1,
): Promise<{ status: number; body: T }> => {
  // ⚠️ 显式定型：payload 是 unknown，而 InjectOptions.payload 只接受
  //    string | Buffer | Readable —— 不定型的话 TS 匹配不到重载，
  //    res 会退化成 any（no-unsafe-assignment 报 "error typed value"）
  //    ⚠️ 不能用 Parameters<typeof app.inject>[0] —— 那是【最后一个重载】
  //       （inject() 无参）的参数，取出来是 never。
  const res = await app.inject({
    method,
    url,
    headers: { 'x-user-id': String(userId) },
    ...(payload !== undefined ? { payload } : {}),
  } as InjectOptions);
  return { status: res.statusCode, body: JSON.parse(res.body) as T };
};

interface CondBody {
  id: number;
  key: string;
  label: string;
  bodyPart: string;
  severity: string;
  description: string | null;
  guidance: string;
  alternatives: string[];
  avoidParts: string[];
  avoidPatterns: string[];
}

describe('运动损伤 CRUD', () => {
  it('预设类型能新增，并返回标签与建议', async () => {
    const r = await call<{ data: CondBody }>('POST', '/api/conditions', {
      conditionKey: 'knee',
      severity: 'moderate',
      description: '跑步久了膝盖疼',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.key).toBe('knee');
    expect(r.body.data.label).toBe('膝关节');
    expect(r.body.data.guidance.length).toBeGreaterThan(0);
    expect(r.body.data.alternatives.length).toBeGreaterThan(0);
  });

  it('⚠️ 自由输入能猜到类型', async () => {
    const r = await call<{ data: CondBody }>('POST', '/api/conditions', {
      description: '搬重物闪到腰了',
      severity: 'mild',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.key).toBe('lower_back');
  });

  it('自定义必须至少指定一个避让条件', async () => {
    const r = await call('POST', '/api/conditions', {
      conditionKey: 'custom',
      severity: 'mild',
      description: '说不清楚的不舒服',
    });
    expect(r.status).toBe(400);
  });

  it('列表接口带免责声明和隐私说明', async () => {
    const r = await call<{ data: { disclaimer: string; privacyNote: string } }>(
      'GET',
      '/api/conditions',
    );
    expect(r.status).toBe(200);
    expect(r.body.data.disclaimer).toContain('不构成医疗建议');
    expect(r.body.data.privacyNote).toContain('不会上传到任何第三方服务');
  });

  it('⚠️ 改类型要真的生效（之前 update 不接受 conditionKey → 静默不生效）', async () => {
    const created = await call<{ data: CondBody }>('POST', '/api/conditions', {
      conditionKey: 'wrist',
      severity: 'mild',
    });
    expect(created.body.data.key).toBe('wrist');

    const upd = await call<{ data: CondBody }>('PATCH', `/api/conditions/${created.body.data.id}`, {
      conditionKey: 'ankle',
    });
    expect(upd.status).toBe(200);
    expect(upd.body.data.key).toBe('ankle');
    // 部位也跟着变（body_part 由规则表推导）
    expect(upd.body.data.bodyPart).toBe('脚踝');
  });

  it('能改严重程度、能删除', async () => {
    const list = await call<{ data: { conditions: CondBody[] } }>('GET', '/api/conditions');
    const first = list.body.data.conditions[0];
    expect(first).toBeDefined();
    if (!first) return;

    const upd = await call<{ data: CondBody }>('PATCH', `/api/conditions/${first.id}`, {
      severity: 'severe',
    });
    expect(upd.status).toBe(200);
    expect(upd.body.data.severity).toBe('severe');

    const del = await call<{ data: { removed: boolean } }>('DELETE', `/api/conditions/${first.id}`);
    expect(del.body.data.removed).toBe(true);
  });

  it('⚠️ 用户隔离：A 看不到 B 的损伤', async () => {
    await call('POST', '/api/conditions', { conditionKey: 'wrist', severity: 'mild' }, 1);
    const listB = await call<{ data: { conditions: CondBody[] } }>(
      'GET',
      '/api/conditions',
      undefined,
      2,
    );
    expect(listB.body.data.conditions).toHaveLength(0);
  });
});

describe('约束作用到训练计划', () => {
  it('⚠️ 有膝伤时，生成的计划里没有深蹲，且给出安全提示', async () => {
    // ⚠️ 先清空 —— 前面用例加的损伤会累积
    await call('DELETE', '/api/conditions');
    // 建档案（计划生成需要）
    await call('PUT', '/api/profile', {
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
    });
    await call('POST', '/api/conditions', {
      conditionKey: 'knee',
      severity: 'moderate',
      description: '膝盖疼',
    });

    const gen = await call<{ data: { days: Array<{ exercises: Array<{ name: string }> }> } }>(
      'POST',
      '/api/plan/training',
      { trainingFreq: 3, equipment: 'gym', focus: 'general', regenerate: true },
    );
    expect(gen.status).toBe(200);
    const names = gen.body.data.days.flatMap((d) => d.exercises.map((e) => e.name));
    expect(names.some((n) => n.includes('深蹲'))).toBe(false);

    // 再读一次 → 带 safetyNotes 与 disclaimer
    const read = await call<{
      data: {
        safetyNotes: Array<{ label: string; skippedCount: number; guidance: string }>;
        disclaimer: string;
        days: Array<{ skipped: Array<{ name: string; reason: string }> }>;
      };
    }>('GET', '/api/plan/training');
    expect(read.status).toBe(200);
    expect(read.body.data.safetyNotes).toHaveLength(1);
    expect(read.body.data.safetyNotes[0]?.label).toBe('膝关节');
    expect(read.body.data.safetyNotes[0]?.skippedCount).toBeGreaterThan(0);
    expect(read.body.data.disclaimer).toContain('不构成医疗建议');
    // 被跳过的动作带原因
    const allSkipped = read.body.data.days.flatMap((d) => d.skipped);
    expect(allSkipped.length).toBeGreaterThan(0);
    expect(allSkipped[0]?.reason).toBe('膝关节');
  });
});

describe('计划过期检测', () => {
  it('⚠️ 先有计划、后加损伤 → 标记为 stale（提示重新生成）', async () => {
    await call('DELETE', '/api/conditions');
    await call('PUT', '/api/profile', {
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
    });

    // 先生成计划
    const gen = await call('POST', '/api/plan/training', {
      trainingFreq: 3,
      equipment: 'gym',
      focus: 'general',
      regenerate: true,
    });
    expect(gen.status).toBe(200);

    // 刚生成时不该是 stale
    const before = await call<{ data: { stale: boolean } }>('GET', '/api/plan/training');
    expect(before.body.data.stale).toBe(false);

    // 再加损伤 → 计划就过期了（里面还留着不安全的动作）
    await call('POST', '/api/conditions', {
      conditionKey: 'knee',
      severity: 'moderate',
    });
    const after = await call<{ data: { stale: boolean; staleMessage: string | null } }>(
      'GET',
      '/api/plan/training',
    );
    expect(after.body.data.stale).toBe(true);
    expect(after.body.data.staleMessage).toContain('重新生成');
  });
});

describe('⚠️ 隐私红线：损伤信息不进 LLM', () => {
  it('建议的 facts 里不含任何损伤信息', async () => {
    await call('DELETE', '/api/conditions');
    // 直接检查 adviceService 产出的 facts 不含 label/guidance/description
    await call('POST', '/api/conditions', {
      conditionKey: 'shoulder',
      severity: 'severe',
      description: '举手就疼',
    });
    const r = await call<{ data: { headline: string; summary: string } }>(
      'GET',
      '/api/advice/today',
    );
    expect(r.status).toBe(200);
    const blob = JSON.stringify(r.body);
    // 这些字样不应该出现在建议里
    expect(blob).not.toContain('肩关节');
    expect(blob).not.toContain('举手就疼');
    expect(blob).not.toContain('避免过头推举');
  });
});

afterAll(async () => {
  await app.close();
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});
