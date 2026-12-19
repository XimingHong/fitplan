<template>
  <view class="page">
    <!-- ===== 档案表单 ===== -->
    <view class="card form-card">
      <text class="section-title">我的档案</text>

      <!-- 还没建档时的提示 -->
      <view v-if="!hasProfile" class="form-hint">
        <text class="form-hint-text">
          还没有档案。填好下面的信息并保存，就能开始生成训练计划和饮食计划。
        </text>
      </view>

      <!-- 身高 -->
      <view class="field">
        <text class="field-label">身高</text>
        <view class="field-control">
          <input
            class="field-input num"
            type="digit"
            v-model="heightText"
            placeholder="175"
            placeholder-class="field-placeholder"
          />
          <text class="field-unit">cm</text>
        </view>
      </view>

      <!-- 体重（只读展示，改体重走 weight 接口） -->
      <view class="field">
        <text class="field-label">体重</text>
        <view class="field-control">
          <text class="field-static num">{{ weightText }} kg</text>
          <text class="field-action" @tap="openRecordWeight">记录体重</text>
        </view>
      </view>

      <!-- 年龄 -->
      <view class="field">
        <text class="field-label">年龄</text>
        <view class="field-control">
          <input
            class="field-input num"
            type="number"
            v-model="ageText"
            placeholder="30"
            placeholder-class="field-placeholder"
          />
          <text class="field-unit">岁</text>
        </view>
      </view>

      <!-- 性别 -->
      <view class="field">
        <text class="field-label">性别</text>
        <view class="field-control">
          <view class="seg">
            <view
              v-for="opt in SEX_OPTIONS"
              :key="opt.value"
              class="seg-item"
              :class="{ 'seg-item--on': form.sex === opt.value }"
              @tap="form.sex = opt.value"
            >
              <text class="seg-text">{{ opt.label }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 目标 -->
      <view class="field">
        <text class="field-label">目标</text>
        <view class="field-control">
          <view class="seg">
            <view
              v-for="opt in GOAL_OPTIONS"
              :key="opt.value"
              class="seg-item"
              :class="{ 'seg-item--on': form.goal === opt.value }"
              @tap="form.goal = opt.value"
            >
              <text class="seg-text">{{ opt.label }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 活动水平 -->
      <view class="field">
        <text class="field-label">活动水平</text>
        <view class="field-control">
          <picker :range="ACTIVITY_LABELS" :value="activityIndex" @change="onActivityChange">
            <view class="picker-value">
              <text class="picker-text">{{ activityLabel }}</text>
              <text class="picker-arrow">▾</text>
            </view>
          </picker>
        </view>
        <!-- ⚠️ 说明必须显示：这个值直接决定 TDEE 和目标热量，选错热量目标就全错了 -->
        <text v-if="activityDesc" class="field-hint">{{ activityDesc }}</text>
      </view>

      <!-- 每周训练次数 -->
      <view class="field field--column">
        <view class="row-between">
          <text class="field-label">每周训练</text>
          <text class="field-value num">{{ form.trainingFreq }} 次</text>
        </view>
        <view class="freq-row">
          <view
            v-for="n in FREQ_MAX"
            :key="n"
            class="freq-dot"
            :class="{ 'freq-dot--on': n <= form.trainingFreq }"
            @tap="form.trainingFreq = n"
          ></view>
        </view>
      </view>

      <!-- 器械 -->
      <view class="field">
        <text class="field-label">器械</text>
        <view class="field-control">
          <view class="seg">
            <view
              v-for="opt in EQUIPMENT_OPTIONS"
              :key="opt.value"
              class="seg-item"
              :class="{ 'seg-item--on': form.equipment === opt.value }"
              @tap="form.equipment = opt.value"
            >
              <text class="seg-text">{{ opt.label }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- 训练重点 -->
      <view class="field">
        <text class="field-label">训练重点</text>
        <view class="field-control">
          <picker :range="FOCUS_LABELS" :value="focusIndex" @change="onFocusChange">
            <view class="picker-value">
              <text class="picker-text">{{ focusLabel }}</text>
              <text class="picker-arrow">▾</text>
            </view>
          </picker>
        </view>
      </view>

      <!-- 目标体重 -->
      <view class="field">
        <text class="field-label">目标体重</text>
        <view class="field-control">
          <input
            class="field-input num"
            type="digit"
            v-model="targetWeightText"
            placeholder="选填"
            placeholder-class="field-placeholder"
          />
          <text class="field-unit">kg</text>
        </view>
      </view>

      <button class="btn-primary save-btn" :disabled="saving" @tap="saveProfile">
        {{ saving ? '保存中…' : '保存档案' }}
      </button>
    </view>

    <!-- ===== 体重趋势 ===== -->
    <view class="card chart-card">
      <view class="row-between">
        <text class="section-title">体重趋势</text>
        <text v-if="weightPoints.length > 0" class="chart-count num">
          {{ weightPoints.length }} 条记录
        </text>
      </view>
      <WeightChart :points="weightPoints" :target-weight="targetWeight" />

      <!-- 进度 -->
      <view v-if="targetWeight !== null && progressPercent !== null" class="progress-box">
        <view class="row-between">
          <text class="progress-label">目标体重 {{ targetWeight }}kg</text>
          <text class="progress-value num">已达成 {{ progressPercent }}%</text>
        </view>
        <view class="progress-track">
          <view class="progress-fill" :style="`width:${Math.min(progressPercent, 100)}%`"></view>
        </view>
      </view>
      <view v-else-if="targetWeight === null" class="progress-hint text-sub">
        填写目标体重后，可以看到达成进度。
      </view>

      <button class="btn-ghost record-btn" @tap="openRecordWeight">记录体重</button>
    </view>

    <!-- ===== 训练偏好 / 运动损伤 入口 ===== -->
    <view class="card entries-card">
      <text class="section-title">训练设置</text>

      <!-- 两个入口 -->
      <view class="entry-row" @tap="openPreferences">
        <view class="entry-main">
          <text class="entry-name">锻炼偏好</text>
          <text class="entry-desc">喜欢练什么、每次练多久、什么强度</text>
        </view>
        <text class="entry-arrow">›</text>
      </view>

      <view class="entry-row" @tap="openConditions">
        <view class="entry-main">
          <text class="entry-name">运动损伤</text>
          <text class="entry-desc">记录需要注意的部位，训练计划会自动避开</text>
        </view>
        <text class="entry-arrow">›</text>
      </view>

      <!-- 免责声明说明区（后端返回的原文，原样展示） -->
      <view v-if="conditionsDisclaimer" class="disclaimer-box">
        <text class="disclaimer-title">⚠️ 免责声明</text>
        <text class="disclaimer-text">{{ conditionsDisclaimer }}</text>
        <view class="disclaimer-more" @tap="openDisclaimer">
          <text class="disclaimer-more-text">查看完整说明</text>
        </view>
      </view>

      <!-- 隐私说明（后端返回的原文，原样展示） -->
      <view v-if="conditionsPrivacyNote" class="privacy-box">
        <text class="privacy-title">ℹ️ 隐私说明</text>
        <text class="privacy-text">{{ conditionsPrivacyNote }}</text>
      </view>
    </view>

    <!-- 免责声明弹窗 -->
    <DisclaimerModal
      :visible="disclaimerVisible"
      title="运动损伤免责声明"
      :content="conditionsDisclaimer"
      @confirm="closeDisclaimer"
      @cancel="closeDisclaimer"
    />

    <!-- ===== 配置自检 ===== -->
    <view class="card health-card">
      <view class="row-between">
        <text class="section-title">配置自检</text>
        <text v-if="health" class="health-env num">{{ health.env }}</text>
      </view>

      <view v-if="!health" class="health-empty text-sub">正在检查…</view>
      <view v-else class="health-list">
        <view v-for="row in healthRows" :key="row.key" class="health-row">
          <text class="health-name">{{ row.name }}</text>
          <text class="health-value" :class="row.ok ? 'health-value--ok' : 'health-value--warn'">
            {{ row.value }}
          </text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { api, type HealthInfo, type Profile, type WeightPoint } from '@/api';
import type { ActivityLevel, Equipment, Focus, Goal, Sex } from '@fit/shared';
import { useProfileStore } from '@/stores/profile';
import { today } from '@/utils/date';
import WeightChart from '@/components/WeightChart.vue';
import DisclaimerModal from '@/components/DisclaimerModal.vue';

/**
 * 我的页
 *
 * ⚠️ 体重只能走 `api.weight.record()` —— 后端规定体重是唯一真相源，
 *    `api.profile.save()` 不应该用来改体重（虽然它也接受 weightKg，
 *    但我们只在建档时用它，其余一律走 weight 接口）。
 */

// ===== 选项 =====

const SEX_OPTIONS: Array<{ label: string; value: Sex }> = [
  { label: '男', value: 'male' },
  { label: '女', value: 'female' },
];

const GOAL_OPTIONS: Array<{ label: string; value: Goal }> = [
  { label: '减脂', value: 'cut' },
  { label: '维持', value: 'maintain' },
  { label: '增肌', value: 'bulk' },
];

/**
 * 活动水平
 *
 * ⚠️ 必须给说明 —— 用户分不清"轻度活动"和"中度活动"到底差多少，
 *    而这个值直接决定 TDEE 和目标热量（选错了热量目标就全错了）。
 */
const ACTIVITY_OPTIONS: Array<{ label: string; desc: string; value: ActivityLevel }> = [
  {
    label: '久坐',
    desc: '几乎不运动，日常以坐着为主（办公室、久坐工作）',
    value: 'sedentary',
  },
  {
    label: '轻度活动',
    desc: '每周动一两次，比如散步、做点家务',
    value: 'light',
  },
  {
    label: '中度活动',
    desc: '每周规律训练 3 次左右，这是最常见的档位',
    value: 'moderate',
  },
  {
    label: '高强度活动',
    desc: '每周训练 4–5 次，体力活或高量训练',
    value: 'high',
  },
  {
    label: '专业运动',
    desc: '每天训练或体力劳动为主（运动员、教练）',
    value: 'athlete',
  },
];

/** 当前活动水平的说明（picker 下方展示） */
const activityDesc = computed(
  () => ACTIVITY_OPTIONS.find((o) => o.value === form.activityLevel)?.desc ?? '',
);

const EQUIPMENT_OPTIONS: Array<{ label: string; value: Equipment }> = [
  { label: '家里', value: 'home' },
  { label: '健身房', value: 'gym' },
];

const FOCUS_OPTIONS: Array<{ label: string; value: Focus }> = [
  { label: '综合', value: 'general' },
  { label: '力量', value: 'strength' },
  { label: '增肌', value: 'hypertrophy' },
  { label: '减脂', value: 'fatloss' },
];

/** 每周训练次数上限（可选 0~6） */
const FREQ_MAX = 6;

/** 活动水平/训练重点的 picker 文案 */
const ACTIVITY_LABELS = ACTIVITY_OPTIONS.map((o) => o.label);
const FOCUS_LABELS = FOCUS_OPTIONS.map((o) => o.label);

/** 训练偏好的本地存储 key（focus 不在档案表里，单独存） */
const PREFS_KEY = 'training_prefs';

// ===== 状态 =====

const store = useProfileStore();

/** 表单字段 */
interface ProfileForm {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number | null;
  activityLevel: ActivityLevel;
  goal: Goal;
  trainingFreq: number;
  equipment: Equipment;
  bmiStandard: 'cn' | 'who';
  focus: Focus;
}

/** 表单状态 */
const form = reactive<ProfileForm>({
  sex: 'male',
  age: 30,
  heightCm: 175,
  weightKg: 70,
  targetWeightKg: null,
  activityLevel: 'sedentary',
  goal: 'maintain',
  trainingFreq: 3,
  equipment: 'home',
  bmiStandard: 'cn',
  focus: 'general',
});

/** 文本输入绑定（避免 input 直接绑 number） */
const heightText = ref('175');
const ageText = ref('30');
const targetWeightText = ref('');

/** 是否已有档案（决定体重显示方式） */
const hasProfile = ref(false);

/** 体重记录 */
const weightPoints = ref<WeightPoint[]>([]);

/** 健康检查 */
const health = ref<HealthInfo | null>(null);

/** 运动损伤免责声明（后端返回的原文，原样展示） */
const conditionsDisclaimer = ref('');

/** 运动损伤隐私说明（后端返回的原文，原样展示） */
const conditionsPrivacyNote = ref('');

/** 免责声明弹窗是否显示 */
const disclaimerVisible = ref(false);

/** 保存中 */
const saving = ref(false);

// ===== 派生数据 =====

/** 当前体重（档案里的缓存值） */
const weightText = computed(() => {
  const w = form.weightKg;
  return Number.isFinite(w) ? (Number.isInteger(w) ? w : w.toFixed(1)) : '—';
});

/** 目标体重（表单里没填则取档案的） */
const targetWeight = computed<number | null>(() => {
  const t = targetWeightText.value.trim();
  if (t.length > 0) {
    const parsed = Number.parseFloat(t);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return form.targetWeightKg;
});

/** 活动水平 picker 的当前下标 */
const activityIndex = computed(() => {
  const idx = ACTIVITY_OPTIONS.findIndex((o) => o.value === form.activityLevel);
  return idx < 0 ? 0 : idx;
});

const activityLabel = computed(() => ACTIVITY_OPTIONS[activityIndex.value]?.label ?? '久坐');

/** 训练重点 picker 的当前下标 */
const focusIndex = computed(() => {
  const idx = FOCUS_OPTIONS.findIndex((o) => o.value === form.focus);
  return idx < 0 ? 0 : idx;
});

const focusLabel = computed(() => FOCUS_OPTIONS[focusIndex.value]?.label ?? '综合');

/**
 * 达成进度百分比
 *
 * 从起始体重（最早一条记录）走到目标体重的完成度。
 * 减脂（起始 > 目标）时是"减掉的比例"，增肌反之。
 */
const progressPercent = computed<number | null>(() => {
  const target = targetWeight.value;
  if (target === null || weightPoints.value.length === 0) return null;

  const first = weightPoints.value[0];
  const latest = weightPoints.value[weightPoints.value.length - 1];
  if (!first || !latest) return null;

  const start = first.weightKg;
  const total = start - target;
  // 起始体重 == 目标体重 → 没法算进度
  if (Math.abs(total) < 0.01) return 100;

  const done = start - latest.weightKg;
  const percent = Math.round((done / total) * 100);
  return Math.max(0, Math.min(100, percent));
});

/** 配置自检的每一行 */
interface HealthRow {
  key: string;
  name: string;
  value: string;
  ok: boolean;
}

const healthRows = computed<HealthRow[]>(() => {
  const h = health.value;
  if (!h) return [];
  const services = h.services ?? {};

  const rows: HealthRow[] = [];

  const database = services['database'];
  rows.push({
    key: 'database',
    name: '数据库',
    value: database === 'ok' ? '✓ 正常' : '异常',
    ok: database === 'ok',
  });

  const foodLibrary = services['foodLibrary'];
  rows.push({
    key: 'food',
    name: '食物库',
    value: foodLibrary === 'ok' ? '✓ 已就绪' : foodLibrary === 'empty' ? '未导入' : '异常',
    ok: foodLibrary === 'ok',
  });

  const exerciseLibrary = services['exerciseLibrary'];
  rows.push({
    key: 'exercise',
    name: '动作库',
    value: exerciseLibrary === 'ok' ? '✓ 已就绪' : exerciseLibrary === 'empty' ? '未导入' : '异常',
    ok: exerciseLibrary === 'ok',
  });

  const vision = services['vision'];
  rows.push({
    key: 'vision',
    name: '视觉模型',
    value: vision === 'configured' ? '✓ 已配置' : '未配置',
    ok: vision === 'configured',
  });

  const llm = services['llm'];
  rows.push({
    key: 'llm',
    name: '文本模型',
    value: llm === 'configured' ? '✓ 已配置' : '未配置',
    ok: llm === 'configured',
  });

  const adviceSource = services['adviceSource'];
  rows.push({
    key: 'advice',
    name: '建议来源',
    value: adviceSource === 'llm' ? '大模型' : adviceSource === 'cached' ? '缓存' : '规则',
    ok: true,
  });

  return rows;
});

// ===== 数据加载 =====

/** 把档案灌进表单 */
function fillForm(profile: Profile): void {
  form.sex = profile.sex;
  form.age = profile.age;
  form.heightCm = profile.heightCm;
  form.weightKg = profile.weightKg;
  form.targetWeightKg = profile.targetWeightKg;
  form.activityLevel = profile.activityLevel;
  form.goal = profile.goal;
  form.trainingFreq = profile.trainingFreq;
  form.equipment = profile.equipment;
  form.bmiStandard = profile.bmiStandard;

  heightText.value = String(profile.heightCm);
  ageText.value = String(profile.age);
  targetWeightText.value = profile.targetWeightKg === null ? '' : String(profile.targetWeightKg);
}

/** 读取本地保存的训练重点（focus 不在档案表里） */
function loadFocusPref(): void {
  try {
    const raw: unknown = uni.getStorageSync(PREFS_KEY);
    if (!raw) return;
    const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { focus?: string };
    const found = FOCUS_OPTIONS.find((o) => o.value === obj.focus);
    if (found) form.focus = found.value;
  } catch {
    // 存储损坏 → 用默认值
    form.focus = 'general';
  }
}

/** 加载档案 */
async function loadProfile(): Promise<void> {
  try {
    const view = await api.profile.get();
    hasProfile.value = true;
    fillForm(view.profile);
  } catch {
    // 没有档案 —— 保留默认值
    hasProfile.value = false;
  }
}

/** 加载体重记录 */
async function loadWeights(): Promise<void> {
  try {
    const res = await api.weight.list();
    weightPoints.value = Array.isArray(res.items) ? res.items : [];
  } catch {
    weightPoints.value = [];
  }
}

/** 加载配置自检 */
async function loadHealth(): Promise<void> {
  try {
    health.value = await api.health();
  } catch {
    health.value = null;
  }
}

/**
 * 加载运动损伤的免责声明 + 隐私说明
 *
 * ⚠️ 两段文案都是后端返回的**原文** —— 前端只负责展示，不改写、不摘要。
 */
async function loadConditionsInfo(): Promise<void> {
  try {
    const res = await api.conditions.list();
    conditionsDisclaimer.value = res.disclaimer;
    conditionsPrivacyNote.value = res.privacyNote;
  } catch {
    conditionsDisclaimer.value = '';
    conditionsPrivacyNote.value = '';
  }
}

/** tabBar 页面：每次显示都刷新 */
onShow(() => {
  loadFocusPref();
  void loadProfile();
  void loadWeights();
  void loadHealth();
  void loadConditionsInfo();
});

// ===== 交互 =====

/** 活动水平选择 */
function onActivityChange(event: { detail: { value: number | string } }): void {
  const idx = Number.parseInt(String(event.detail.value), 10);
  const opt = ACTIVITY_OPTIONS[idx];
  if (opt) form.activityLevel = opt.value;
}

/** 训练重点选择 */
function onFocusChange(event: { detail: { value: number | string } }): void {
  const idx = Number.parseInt(String(event.detail.value), 10);
  const opt = FOCUS_OPTIONS[idx];
  if (opt) form.focus = opt.value;
}

/** 保存训练重点（focus 不在档案表里 → 存本地，计划页生成计划时读它） */
function saveFocusPref(): void {
  try {
    void uni.setStorageSync(PREFS_KEY, { focus: form.focus });
  } catch {
    // 存不了就算了，不影响保存档案
  }
}

/**
 * 保存档案
 *
 * ⚠️ 体重不在这里改 —— 体重只能走 `api.weight.record()`。
 *    建档时 profile.save 会顺带写一条体重记录；已有档案时传当前体重即可。
 */
async function saveProfile(): Promise<void> {
  if (saving.value) return;

  const heightCm = Number.parseFloat(heightText.value);
  const age = Number.parseInt(ageText.value, 10);
  const targetRaw = targetWeightText.value.trim();
  const targetWeightKg = targetRaw.length > 0 ? Number.parseFloat(targetRaw) : null;

  if (!Number.isFinite(heightCm) || heightCm < 100 || heightCm > 250) {
    void uni.showToast({ title: '身高需在 100-250cm 之间', icon: 'none' });
    return;
  }
  if (!Number.isInteger(age) || age < 10 || age > 100) {
    void uni.showToast({ title: '年龄需在 10-100 岁之间', icon: 'none' });
    return;
  }
  if (targetWeightKg !== null && (!Number.isFinite(targetWeightKg) || targetWeightKg <= 0)) {
    void uni.showToast({ title: '目标体重不合法', icon: 'none' });
    return;
  }

  saving.value = true;
  try {
    const view = await api.profile.save({
      sex: form.sex,
      age,
      heightCm,
      weightKg: form.weightKg,
      targetWeightKg,
      activityLevel: form.activityLevel,
      goal: form.goal,
      trainingFreq: form.trainingFreq,
      equipment: form.equipment,
      bmiStandard: form.bmiStandard,
    });
    fillForm(view.profile);
    saveFocusPref();
    await store.load();
    void uni.showToast({ title: '档案已保存', icon: 'success' });
  } catch {
    // api 层已弹 toast
  } finally {
    saving.value = false;
  }
}

/**
 * 记录体重
 *
 * ⚠️ 必须走 `api.weight.record()`（体重的唯一写入口）。
 */
function openRecordWeight(): void {
  const current = form.weightKg > 0 ? String(form.weightKg) : '';
  void uni.showModal({
    title: '记录体重',
    content: current,
    editable: true,
    placeholderText: '体重 kg',
    confirmText: '记录',
    success: (res) => {
      if (!res.confirm) return;
      const text = (res.content ?? '').trim();
      const weightKg = Number.parseFloat(text.replace(/[^\d.]/g, ''));
      if (!Number.isFinite(weightKg) || weightKg <= 0 || weightKg > 500) {
        void uni.showToast({ title: '请输入有效的体重', icon: 'none' });
        return;
      }
      void recordWeight(weightKg);
    },
  });
}

/** 调用 weight 接口记录体重（今天的记录） */
async function recordWeight(weightKg: number): Promise<void> {
  try {
    await api.weight.record({ weightKg, date: today() });
    form.weightKg = weightKg;
    await store.refreshTargets();
    await loadWeights();
    await loadProfile();
    void uni.showToast({ title: '体重已记录', icon: 'success' });
  } catch {
    // api 层已弹 toast
  }
}

// ===== 训练设置入口 =====

/** 去锻炼偏好页 */
function openPreferences(): void {
  void uni.navigateTo({ url: '/pages/preferences/preferences' });
}

/** 去运动损伤页 */
function openConditions(): void {
  void uni.navigateTo({ url: '/pages/conditions/conditions' });
}

/** 打开免责声明弹窗 */
function openDisclaimer(): void {
  disclaimerVisible.value = true;
}

/** 关闭免责声明弹窗 */
function closeDisclaimer(): void {
  disclaimerVisible.value = false;
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4;
  padding-bottom: $sp-6;
  display: flex;
  flex-direction: column;
  gap: $sp-4;
}

/* ===== 档案表单 ===== */
.form-card {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $sp-3;
  min-height: 64rpx;
}

/* ===== 建档提示 ===== */
.form-hint {
  padding: $sp-3;
  border-radius: $r-sm;
  background: rgba(46, 125, 50, 0.08);
}

.form-hint-text {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.6;
}

.field--column {
  flex-direction: column;
  align-items: stretch;
  gap: $sp-2;
}

.field-label {
  font-size: $fs-md;
  color: $text;
  flex-shrink: 0;
}

.field-control {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: $sp-2;
  flex: 1;
  min-width: 0;
}

.field-input {
  width: 180rpx;
  text-align: right;
  font-size: $fs-md;
  color: $text;
}

.field-placeholder {
  color: #b6bcc6;
}

.field-unit {
  font-size: $fs-sm;
  color: $text-sub;
}

.field-static {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.field-value {
  font-size: $fs-sm;
  color: $text-sub;
}

.field-action {
  font-size: $fs-sm;
  color: $brand;
  padding: $sp-1 $sp-2;
}

/* ===== 分段选择 ===== */
.seg {
  display: flex;
  background: $bg;
  border-radius: $r-sm;
  padding: 3px;
}

.seg-item {
  padding: 8rpx 20rpx;
  border-radius: $r-sm;
}

.seg-item--on {
  background: $card;
  box-shadow: $shadow;
}

.seg-text {
  font-size: $fs-sm;
  color: $text-sub;
}

.seg-item--on .seg-text {
  color: $text;
  font-weight: 600;
}

/* ===== picker ===== */
.field-hint {
  display: block;
  font-size: $fs-xs;
  color: $text-sub;
  line-height: 1.5;
  margin-top: 8rpx;
}

.picker-value {
  display: flex;
  align-items: center;
  gap: $sp-1;
  padding: $sp-1 $sp-2;
}

.picker-text {
  font-size: $fs-md;
  color: $text;
}

.picker-arrow {
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 每周训练次数 ===== */
.freq-row {
  display: flex;
  gap: $sp-3;
}

.freq-dot {
  width: 40rpx;
  height: 40rpx;
  border-radius: 50%;
  background: #eceef1;
}

.freq-dot--on {
  background: $brand;
}

/* ===== 按钮 ===== */
.btn-primary {
  background: $accent;
  color: #ffffff;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  margin-top: $sp-2;
}

.btn-primary::after {
  border: none;
}

.btn-primary[disabled] {
  opacity: 0.6;
}

.btn-ghost {
  background: $bg;
  color: $brand;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.2;
  margin-top: $sp-3;
}

.btn-ghost::after {
  border: none;
}

.save-btn {
  width: 100%;
}

/* ===== 体重趋势 ===== */
.chart-card {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.chart-count {
  font-size: $fs-xs;
  color: $text-sub;
}

.progress-box {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.progress-label {
  font-size: $fs-sm;
  color: $text-sub;
}

.progress-value {
  font-size: $fs-sm;
  font-weight: 600;
  color: $brand;
}

.progress-track {
  height: 12px;
  border-radius: $r-sm;
  background: #eceef1;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: $r-sm;
  background: $brand;
}

.progress-hint {
  font-size: $fs-xs;
}

.record-btn {
  width: 100%;
  margin-top: 0;
}

/* ===== 训练设置入口 ===== */
.entries-card {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.entry-row {
  display: flex;
  align-items: center;
  gap: $sp-3;
  padding: $sp-3 0;
  border-top: 1px solid $border;
}

.entry-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.entry-name {
  font-size: $fs-md;
  color: $text;
  font-weight: 500;
}

.entry-desc {
  font-size: $fs-xs;
  color: $text-sub;
}

.entry-arrow {
  font-size: $fs-xl;
  color: $text-sub;
}

/* ===== 免责声明说明区 ===== */
.disclaimer-box {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
  margin-top: $sp-2;
  padding: $sp-3;
  border-radius: $r-sm;
  background: rgba(245, 165, 36, 0.08);
}

.disclaimer-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

/* ⚠️ 免责声明原文 —— 原样展示，不改写 */
.disclaimer-text {
  font-size: $fs-xs;
  color: $text-sub;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.disclaimer-more {
  align-self: flex-start;
  padding: $sp-1 $sp-2;
}

.disclaimer-more-text {
  font-size: $fs-xs;
  color: $brand;
}

/* ===== 隐私说明 ===== */
.privacy-box {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
  margin-top: $sp-2;
  padding: $sp-3;
  border-radius: $r-sm;
  background: rgba(59, 130, 246, 0.06);
}

.privacy-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.privacy-text {
  font-size: $fs-xs;
  color: $text-sub;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

/* ===== 配置自检 ===== */
.health-card {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.health-env {
  font-size: $fs-xs;
  color: $text-sub;
}

.health-empty {
  font-size: $fs-sm;
  text-align: center;
  padding: $sp-4 0;
}

.health-list {
  display: flex;
  flex-direction: column;
}

.health-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $sp-3 0;
  border-top: 1px solid $border;
}

.health-row:first-child {
  border-top: none;
}

.health-name {
  font-size: $fs-md;
  color: $text;
}

.health-value {
  font-size: $fs-sm;
}

.health-value--ok {
  color: $success;
}

.health-value--warn {
  color: $warning;
}
</style>
