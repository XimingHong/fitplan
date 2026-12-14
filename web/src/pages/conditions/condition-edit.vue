<template>
  <view class="page">
    <!-- ===== 顶部返回 ===== -->
    <view class="head">
      <text class="head-back" @tap="goBack">‹ 返回</text>
      <text class="head-title">{{ editId === null ? '添加运动损伤' : '编辑运动损伤' }}</text>
    </view>

    <!-- 选项加载失败 -->
    <view v-if="options.length === 0" class="card empty">
      <text class="empty-title">没能取到损伤类型</text>
      <text class="empty-desc text-sub">检查网络后重试。</text>
      <button class="btn-primary empty-btn" @tap="reload">重新加载</button>
    </view>

    <view v-else class="form-col">
      <!-- ===== ① 选择类型 ===== -->
      <view class="card section">
        <text class="section-title">① 选择类型</text>
        <view class="chip-group">
          <view
            v-for="opt in options"
            :key="opt.key"
            class="chip"
            :class="{ 'chip--on': selectedKey === opt.key }"
            @tap="selectKey(opt.key)"
          >
            <text class="chip-text">{{ opt.label }}</text>
          </view>
        </view>

        <!-- 预设类型的负荷说明 + 替代方向 -->
        <view v-if="selectedOption && !isCustom" class="info-box">
          <text class="info-title">{{ selectedOption.label }} · 训练负荷</text>
          <text class="info-text">{{ selectedOption.loadSummary }}</text>
          <text v-if="selectedOption.alternatives.length > 0" class="info-sub-title">替代方向</text>
          <text
            v-for="(alt, index) in selectedOption.alternatives"
            :key="index"
            class="info-text info-text--alt"
          >
            · {{ alt }}
          </text>
        </view>
      </view>

      <!-- ===== ② 严重程度 ===== -->
      <view class="card section">
        <text class="section-title">② 严重程度</text>
        <view class="radio-list">
          <view
            v-for="opt in severityOptions"
            :key="opt.value"
            class="radio-row"
            @tap="severity = opt.value"
          >
            <view
              class="radio-dot"
              :class="{ 'radio-dot--on': severity === opt.value }"
              :style="dotStyle(opt.value)"
            ></view>
            <text class="radio-text" :class="{ 'radio-text--on': severity === opt.value }">
              {{ opt.label }}
            </text>
          </view>
        </view>
      </view>

      <!-- ===== ③ 补充描述 ===== -->
      <view class="card section">
        <text class="section-title">③ 补充描述（选填）</text>
        <textarea
          class="desc-area"
          v-model="description"
          maxlength="300"
          placeholder="⚠️ 这里填写的是敏感健康信息，只保存在本机，不会上传、也不会写进 AI 模型的输入。如：跑步久了膝盖疼"
          placeholder-class="field-placeholder"
        />
        <text class="counter text-sub num">{{ description.length }}/300</text>
      </view>

      <!-- ===== ④ 需要避开的训练部位 ===== -->
      <view class="card section">
        <text class="section-title">
          ④ 需要避开的训练部位
          <text class="required" v-if="isCustom">（必选）</text>
        </text>
        <text v-if="isCustom" class="section-hint text-sub">
          自定义损伤至少要在下面两项里选一项，否则记录没有意义。
        </text>
        <view class="chip-group">
          <view
            v-for="part in PART_OPTIONS"
            :key="part.value"
            class="chip"
            :class="{ 'chip--on': avoidParts.includes(part.value) }"
            @tap="togglePart(part.value)"
          >
            <text class="chip-text">{{ part.label }}</text>
          </view>
        </view>
      </view>

      <!-- ===== ⑤ 需要避开的动作类型 ===== -->
      <view class="card section">
        <text class="section-title">
          ⑤ 需要避开的动作类型
          <text class="required" v-if="isCustom">（必选）</text>
        </text>
        <view class="chip-group">
          <view
            v-for="pattern in PATTERN_OPTIONS"
            :key="pattern.value"
            class="chip"
            :class="{ 'chip--on': avoidPatterns.includes(pattern.value) }"
            @tap="togglePattern(pattern.value)"
          >
            <text class="chip-text">{{ pattern.label }}</text>
          </view>
        </view>
      </view>

      <!-- ===== 隐私提示 ===== -->
      <view class="card privacy">
        <text class="privacy-title">ℹ️ 你填的内容只保存在本机</text>
        <text class="privacy-text">
          运动损伤属于敏感个人信息（健康信息），只保存在你自己的设备上，
          不会上传到任何第三方服务，也不会写入 AI 模型的输入。
          生成训练计划时，本地规则引擎会用它来避开相关动作。
        </text>
      </view>

      <!-- ===== 保存 ===== -->
      <button class="btn-primary save-btn" :disabled="saving" @tap="save">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import {
  api,
  type ConditionKey,
  type ConditionOption,
  type ConditionSeverity,
  type ConditionView,
} from '@/api';

/* global getCurrentPages */

/**
 * 新增 / 编辑运动损伤
 *
 * ⚠️ 这里填的是**敏感个人信息（健康信息）**：
 *    · 描述框的 placeholder 要说清楚"只存本机"，不能让用户误以为会上传；
 *    · 预设类型直接用后端给的 loadSummary / alternatives，前端不自己编文案。
 */

// ===== 选项 =====

/** 训练部位（自定义损伤用） */
const PART_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '腿', value: 'legs' },
  { label: '臀', value: 'glutes' },
  { label: '背', value: 'back' },
  { label: '肩', value: 'shoulders' },
  { label: '胸', value: 'chest' },
  { label: '二头', value: 'biceps' },
  { label: '三头', value: 'triceps' },
  { label: '核心', value: 'core' },
  { label: '全身', value: 'full_body' },
  { label: '有氧', value: 'cardio' },
];

/** 动作类型（自定义损伤用） */
const PATTERN_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '深蹲', value: 'squat' },
  { label: '髋铰链', value: 'hinge' },
  { label: '水平推', value: 'horizontal_push' },
  { label: '水平拉', value: 'horizontal_pull' },
  { label: '过头推', value: 'vertical_push' },
  { label: '过头拉', value: 'vertical_pull' },
  { label: '孤立', value: 'isolation' },
  { label: '旋转', value: 'rotation' },
  { label: '负重行走', value: 'carry' },
];

/** 严重程度（后端没给时兜底） */
const SEVERITY_OPTIONS: Array<{ value: ConditionSeverity; label: string }> = [
  { value: 'mild', label: '轻微' },
  { value: 'moderate', label: '中等' },
  { value: 'severe', label: '较重' },
];

// ===== 状态 =====

/** 后端返回的可选类型 */
const options = ref<ConditionOption[]>([]);

/** 选中的类型 */
const selectedKey = ref<ConditionKey | ''>('');

/** 严重程度 */
const severity = ref<ConditionSeverity>('mild');

/** 用户描述（敏感信息） */
const description = ref('');

/** 要避开的部位 */
const avoidParts = ref<string[]>([]);

/** 要避开的动作类型 */
const avoidPatterns = ref<string[]>([]);

/** 编辑时的记录 id（null = 新增） */
const editId = ref<number | null>(null);

/** 保存中 */
const saving = ref(false);

// ===== 派生数据 =====

/** 当前选中的类型选项 */
const selectedOption = computed<ConditionOption | null>(() => {
  if (!selectedKey.value) return null;
  return options.value.find((o) => o.key === selectedKey.value) ?? null;
});

/** 是否选了"自定义" */
const isCustom = computed(() => selectedKey.value === 'custom');

/** 严重程度选项（优先用后端给的） */
const severityOptions = computed<Array<{ value: ConditionSeverity; label: string }>>(() => {
  const opt = selectedOption.value;
  if (opt && opt.severityOptions.length > 0) return opt.severityOptions;
  return SEVERITY_OPTIONS;
});

/** 严重程度 → 颜色（轻=绿 / 中=橙 / 重=红） */
function severityColor(value: ConditionSeverity): string {
  if (value === 'severe') return '#e5484d';
  if (value === 'moderate') return '#f5a524';
  return '#16a34a';
}

/** 严重程度圆点的样式（选中时才上色） */
function dotStyle(value: ConditionSeverity): Record<string, string> {
  if (severity.value !== value) return {};
  const color = severityColor(value);
  return { background: color, borderColor: color };
}

// ===== 交互 =====

/** 选择类型 */
function selectKey(key: ConditionKey): void {
  selectedKey.value = key;
}

/** 切换要避开的部位 */
function togglePart(part: string): void {
  const idx = avoidParts.value.indexOf(part);
  if (idx >= 0) avoidParts.value.splice(idx, 1);
  else avoidParts.value.push(part);
}

/** 切换要避开的动作类型 */
function togglePattern(pattern: string): void {
  const idx = avoidPatterns.value.indexOf(pattern);
  if (idx >= 0) avoidPatterns.value.splice(idx, 1);
  else avoidPatterns.value.push(pattern);
}

/** 返回上一页（没有上一页就去列表页） */
function goBack(): void {
  const pages = getCurrentPages();
  if (pages.length > 1) {
    void uni.navigateBack();
  } else {
    void uni.redirectTo({ url: '/pages/conditions/conditions' });
  }
}

// ===== 数据加载 =====

/** 读取可选类型 */
async function loadOptions(): Promise<void> {
  try {
    const res = await api.conditions.options();
    options.value = Array.isArray(res.options) ? res.options : [];
  } catch {
    // api 层已弹 toast
    options.value = [];
  }
}

/** 重新加载（失败时用） */
function reload(): void {
  void loadOptions();
}

/** 编辑模式：读出已有记录并预填 */
async function loadExisting(id: number): Promise<void> {
  try {
    const res = await api.conditions.list();
    const found: ConditionView | undefined = res.conditions.find((c) => c.id === id);
    if (!found) {
      void uni.showToast({ title: '这条记录不存在了', icon: 'none' });
      return;
    }
    selectedKey.value = found.key;
    severity.value = found.severity;
    description.value = found.description ?? '';
    avoidParts.value = [...found.avoidParts];
    avoidPatterns.value = [...found.avoidPatterns];
  } catch {
    // api 层已弹 toast
  }
}

// ===== 生命周期 =====

onLoad((options) => {
  const raw: unknown = options?.['id'];
  if (typeof raw === 'string') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed > 0) {
      editId.value = parsed;
      void uni.setNavigationBarTitle({ title: '编辑运动损伤' });
      void loadExisting(parsed);
    }
  }
  if (editId.value === null) {
    void uni.setNavigationBarTitle({ title: '添加运动损伤' });
  }
  void loadOptions();
});

// ===== 保存 =====

/** 保存（新增或更新） */
async function save(): Promise<void> {
  if (saving.value) return;

  if (!selectedKey.value) {
    void uni.showToast({ title: '请选择损伤类型', icon: 'none' });
    return;
  }

  // ⚠️ 自定义损伤必须至少有一个避让条件 —— 后端会返回 400，先在前端拦住
  if (isCustom.value && avoidParts.value.length === 0 && avoidPatterns.value.length === 0) {
    void uni.showToast({
      title: '至少指定一个要避开的部位或动作类型',
      icon: 'none',
    });
    return;
  }

  const desc = description.value.trim();

  saving.value = true;
  try {
    if (editId.value === null) {
      await api.conditions.add({
        conditionKey: selectedKey.value,
        description: desc.length > 0 ? desc : null,
        severity: severity.value,
        avoidParts: [...avoidParts.value],
        avoidPatterns: [...avoidPatterns.value],
      });
    } else {
      await api.conditions.update(editId.value, {
        // ⚠️ 类型也要传 —— 用户在编辑时可能改了类型，后端要真的生效
        conditionKey: selectedKey.value,
        severity: severity.value,
        description: desc.length > 0 ? desc : null,
        avoidParts: [...avoidParts.value],
        avoidPatterns: [...avoidPatterns.value],
      });
    }
    void uni.showToast({ title: '已保存', icon: 'success' });
    setTimeout(() => {
      goBack();
    }, 600);
  } catch {
    // api 层已弹 toast
  } finally {
    saving.value = false;
  }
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

/* ===== 顶部 ===== */
.head {
  display: flex;
  align-items: center;
  gap: $sp-3;
  padding: 0 $sp-1;
}

.head-back {
  font-size: $fs-sm;
  color: $brand;
}

.head-title {
  font-size: $fs-xl;
  font-weight: 700;
  color: $text;
}

/* ===== 分区 ===== */
.form-col {
  display: flex;
  flex-direction: column;
  gap: $sp-4;
}

.section {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.section-hint {
  font-size: $fs-xs;
}

.required {
  font-size: $fs-sm;
  color: $danger;
}

/* ===== chip ===== */
.chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: $sp-2;
}

.chip {
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: $bg;
  border: 1px solid $border;
}

.chip--on {
  background: rgba(46, 125, 50, 0.1);
  border-color: $brand;
}

.chip-text {
  font-size: $fs-sm;
  color: $text-sub;
}

.chip--on .chip-text {
  color: $brand;
  font-weight: 600;
}

/* ===== 预设类型说明 ===== */
.info-box {
  display: flex;
  flex-direction: column;
  gap: $sp-1;
  padding: $sp-3;
  border-radius: $r-sm;
  background: $bg;
}

.info-title {
  font-size: $fs-sm;
  font-weight: 600;
  color: $text;
}

.info-sub-title {
  font-size: $fs-sm;
  font-weight: 600;
  color: $text;
  margin-top: $sp-2;
}

.info-text {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
}

.info-text--alt {
  line-height: 1.6;
}

/* ===== 单选 ===== */
.radio-list {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.radio-row {
  display: flex;
  align-items: center;
  gap: $sp-3;
}

.radio-dot {
  width: 32rpx;
  height: 32rpx;
  border-radius: 50%;
  border: 2rpx solid #c9ced6;
  flex-shrink: 0;
}

.radio-text {
  font-size: $fs-md;
  color: $text-sub;
}

.radio-text--on {
  color: $text;
  font-weight: 600;
}

/* ===== 描述 ===== */
.desc-area {
  width: 100%;
  height: 180rpx;
  padding: $sp-2;
  border-radius: $r-sm;
  background: $bg;
  font-size: $fs-md;
  color: $text;
  line-height: 1.6;
}

.field-placeholder {
  color: #b6bcc6;
}

.counter {
  font-size: $fs-xs;
  text-align: right;
}

/* ===== 隐私提示 ===== */
.privacy {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
  background: rgba(59, 130, 246, 0.06);
}

.privacy-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.privacy-text {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
}

/* ===== 空状态 ===== */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $sp-2;
  padding: $sp-6 $sp-4;
}

.empty-title {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.empty-desc {
  font-size: $fs-sm;
  text-align: center;
}

.empty-btn {
  margin-top: $sp-3;
  width: 60%;
}

/* ===== 按钮 ===== */
.btn-primary {
  background: $accent;
  color: #ffffff;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  width: 100%;
}

.btn-primary::after {
  border: none;
}

.btn-primary[disabled] {
  opacity: 0.6;
}
</style>
