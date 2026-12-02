import { createApp } from '../server/src/app.js';
import { loadEnv } from '../server/src/env.js';

const app = await createApp({
  env: loadEnv({ ...process.env, NODE_ENV: 'test', DATA_DIR: './data' }),
});
const call = async (method: string, url: string, payload?: unknown) => {
  const res = await app.inject({ method: method as 'GET', url, ...(payload ? { payload } : {}) });
  let body: any = null;
  try {
    body = JSON.parse(res.body);
  } catch {
    body = res.body;
  }
  return { status: res.statusCode, body };
};
const show = (label: string, r: { status: number; body: any }) => {
  const ok = r.status === 200 || r.status === 201;
  console.log(`${ok ? '✅' : '❌'} ${label} [${r.status}] ${JSON.stringify(r.body).slice(0, 260)}`);
  return r.body;
};

// ① 建档
show(
  '① PUT /api/profile（建档 70kg/175cm/30岁/减脂/3练）',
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
    focus: 'general',
  }),
);

// ② 读档案 + 目标
const p = show('② GET /api/profile', await call('GET', '/api/profile'));
console.log(
  '   BMR =',
  p?.data?.targets?.bmr,
  ' TDEE =',
  p?.data?.targets?.tdee,
  ' 目标热量 =',
  p?.data?.targets?.targetKcal,
  ' 蛋白 =',
  p?.data?.targets?.targetProteinG,
);

// ③ 生成训练计划
const plan = show(
  '③ POST /api/plan/training',
  await call('POST', '/api/plan/training', {
    trainingFreq: 3,
    equipment: 'gym',
    focus: 'general',
    regenerate: true,
  }),
);
console.log(
  '   训练日:',
  plan?.data?.days?.map((d: any) => `${d.name}(${d.exercises.length}个动作)`).join(' '),
);

// ④ 读训练计划
show('④ GET /api/plan/training', await call('GET', '/api/plan/training'));

// ⑤ 搜索食物
const f = show('⑤ GET /api/foods?q=鸡胸', await call('GET', '/api/foods?q=%E9%B8%A1%E8%83%B8'));
console.log(
  '   命中:',
  f?.data?.items
    ?.slice(0, 3)
    .map((x: any) => x.name)
    .join(' '),
);

// ⑥ 记一餐
const chicken = f?.data?.items?.[0];
show(
  '⑥ POST /api/meals',
  await call('POST', '/api/meals', {
    date: '2026-11-30',
    slot: 'lunch',
    name: '',
    source: 'manual',
    note: null,
    items: [
      {
        foodId: chicken?.id ?? null,
        displayName: chicken?.name ?? '鸡胸脯肉',
        weightG: 150,
        kcal: Math.round((chicken?.kcal ?? 133) * 1.5),
        proteinG: Math.round((chicken?.proteinG ?? 31.4) * 1.5),
        carbsG: 0,
        fatG: Math.round((chicken?.fatG ?? 3.6) * 1.5),
        estimated: false,
      },
    ],
  }),
);

// ⑦ 当日汇总
show('⑦ GET /api/meals/summary', await call('GET', '/api/meals/summary?date=2026-11-30'));

// ⑧ 记体重
show(
  '⑧ PUT /api/weight（70 → 69.5）',
  await call('PUT', '/api/weight', { weightKg: 69.5, date: '2026-12-01' }),
);

// ⑨ 体重趋势
show('⑨ GET /api/weight', await call('GET', '/api/weight'));

// ⑩ 越权检查：用 x-user-id=2 读 user 1 的餐次
const other = await app.inject({
  method: 'GET',
  url: '/api/meals?date=2026-11-30',
  headers: { 'x-user-id': '2' },
});
console.log(
  `${other.statusCode === 200 ? '✅' : '❌'} ⑩ 越权隔离：user 2 读到的餐次数 = ${JSON.parse(other.body).data.meals.length}（应为 0）`,
);

// ⑪ 今日建议（规则分支，不需要 API key）
const adv = show('⑪ GET /api/advice/today', await call('GET', '/api/advice/today'));
console.log(
  '   headline:',
  adv?.data?.headline,
  '| 建议数:',
  adv?.data?.suggestions?.length,
  '| source:',
  adv?.data?.source,
);
console.log('   首条:', adv?.data?.suggestions?.[0]?.content);

// ⑫ 建议缓存命中（第二次请求应返回 cached）
const adv2 = show(
  '⑫ GET /api/advice/today（第二次，命中缓存）',
  await call('GET', '/api/advice/today'),
);
console.log('   source:', adv2?.data?.source, '（应为 cached）');

// ⑬ 自然语言识别（需要 LLM key，未配置时应返回 503 而不是挂起）
const txt = await call('POST', '/api/recognize/text', { text: '两个鸡蛋一碗粥' });
console.log(
  `${txt.status === 503 ? '✅' : '❌'} ⑬ POST /api/recognize/text（未配 key）[${txt.status}] ${JSON.stringify(txt.body).slice(0, 120)}`,
);

// ⑭ 上传安全：SVG 必须被拒
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
const svgRes = await app.inject({
  method: 'POST',
  url: '/api/recognize/photo',
  headers: { 'content-type': 'image/svg+xml' },
  payload: svg,
});
console.log(
  `${svgRes.statusCode === 415 ? '✅' : '❌'} ⑭ 上传 SVG 被拒 [${svgRes.statusCode}] ${svgRes.body.slice(0, 100)}`,
);

// ⑮ 训练打卡 + 逐组记录
const exList = await call('GET', '/api/exercises?limit=1');
const exId = (exList.body?.data?.items?.[0] as { id?: number } | undefined)?.id ?? 1;
const logRes = show(
  '⑮ POST /api/workouts（记录 1 动作 2 组）',
  await call('POST', '/api/workouts', {
    date: '2026-12-02',
    completed: true,
    durationMin: 42,
    sets: [
      { exerciseId: exId, setIndex: 0, repsDone: 10, weightKg: 60, isCompleted: true },
      { exerciseId: exId, setIndex: 1, repsDone: 9, weightKg: 60, isCompleted: true },
    ],
  }),
);
const logId = logRes.body?.data?.id;

// ⑯ 读历史
show('⑯ GET /api/workouts/:exerciseId/sets', await call('GET', `/api/workouts/${exId}/sets`));

// ⑰ 进阶建议
show('⑰ GET /api/progression/:exerciseId', await call('GET', `/api/progression/${exId}`));

await app.close();
