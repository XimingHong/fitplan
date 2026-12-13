<template>
  <view class="page">
    <!-- ===== 我喜欢练 ===== -->
    <view class="card section">
      <text class="section-title">我喜欢练</text>
      <text class="section-hint text-sub">可以多选，也可以一项都不选</text>
      <view class="chip-group">
        <view
          v-for="opt in PREF_TYPE_OPTIONS"
          :key="opt.value"
          class="chip"
          :class="{ 'chip--on': form.preferredTypes.includes(opt.value) }"
          @tap="togglePreferred(opt.value)"
        >
          <text class="chip-text">{{ opt.label }}</text>
        </view>
      </view>
    </view>

    <!-- ===== 我不太想练 ===== -->
    <view class="card section">
      <text class="section-title">我不太想练</text>
      <text class="section-hint text-sub">可以多选，也可以一项都不选</text>
      <view class="chip-group">
        <view
          v-for="opt in PREF_TYPE_OPTIONS"
          :key="opt.value"
          class="chip"
          :class="{ 'chip--on': form.avoidTypes.includes(opt.value) }"
          @tap="toggleAvoid(opt.value)"
        >
          <text class="chip-text">{{ opt.label }}</text>
        </view>
      </view>
    </view>

    <!-- ===== 每次练多久 ===== -->
    <view class="card section">
      <text class="section-title">每次练多久</text>
      <view class="chip-group">
        <view
          v-for="minutes in sessionOptions"
          :key="minutes"
          class="chip"
          :class="{ 'chip--on': form.sessionMinutes === minutes }"
          @tap="form.sessionMinutes = minutes"
        >
          <text class="chip-text num">{{ minutes }}</text>
        </view>
      </view>
      <text class="unit-hint text-sub">分钟 / 次</text>
    </view>

    <!-- ===== 强度 ===== -->
    <view class="card section">
      <text class="section-title">强度</text>
      <view class="radio-list">
        <view
          v-for="opt in INTENSITY_OPTIONS"
          :key="opt.value"
          class="radio-row"
          @tap="form.intensity = opt.value"
        >
          <view class="radio-dot" :class="{ 'radio-dot--on': form.intensity === opt.value }"></view>
          <text class="radio-text" :class="{ 'radio-text--on': form.intensity === opt.value }">
            {{ opt.label }}
          </text>
        </view>
      </view>
    </view>

    <!-- ===== 训练时间 ===== -->
    <view class="card section">
      <text class="section-title">训练时间</text>
      <view class="radio-list">
        <view
          v-for="opt in TIME_OPTIONS"
          :key="opt.value"
          class="radio-row"
          @tap="form.preferredTime = opt.value"
        >
          <view
            class="radio-dot"
            :class="{ 'radio-dot--on': form.preferredTime === opt.value }"
          ></view>
          <text class="radio-text" :class="{ 'radio-text--on': form.preferredTime === opt.value }">
            {{ opt.label }}
          </text>
        </view>
      </view>
    </view>

    <!-- ===== 额外有氧 ===== -->
    <view class="card section">
      <text class="section-title">额外有氧</text>
      <view class="row">
        <input
          class="num-input num"
          type="number"
          v-model="cardioText"
          placeholder="0"
          placeholder-class="field-placeholder"
        />
        <text class="unit-hint text-sub">分钟 / 次</text>
      </view>
    </view>

    <!-- ===== 备注 ===== -->
    <view class="card section">
      <text class="section-title">备注</text>
      <textarea
        class="notes-area"
        v-model="notesText"
        maxlength="500"
        placeholder="想补充点什么都行，比如「最近换工作了，晚上才能练」"
        placeholder-class="field-placeholder"
      />
      <text class="counter text-sub num">{{ notesText.length }}/500</text>
    </view>

    <!-- ===== 隐私说明（后端原文，原样展示）===== -->
    <view v-if="privacyNote" class="card privacy">
      <text class="privacy-title">ℹ️ 隐私说明</text>
      <text class="privacy-text">{{ privacyNote }}</text>
    </view>

    <!-- ===== 保存 ===== -->
    <button class="btn-primary save-btn" :disabled="saving" @tap="save">
      {{ saving ? '保存中…' : '保存偏好' }}
    </button>
  </view>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import {
  api,
  type ExercisePreference,
  type IntensityPref,
  type PrefType,
  type TimePref,
} from '@/api';

/**
 * 锻炼偏好设置页
 *
 * ⚠️ 偏好 ≠ 损伤：偏好是"我想怎么练"，可以进 LLM；
 *    损伤是"我不能怎么练"，永远不进 LLM（见 conditions 页）。
 */

// ===== 选项 =====

/** 训练类型（多选） */
const PREF_TYPE_OPTIONS: Array<{ label: string; value: PrefType }> = [
  { label: '力量', value: 'strength' },
  { label: '有氧', value: 'cardio' },
  { label: '活动度', value: 'mobility' },
  { label: '核心', value: 'core' },
  { label: 'HIIT', value: 'hiit' },
  { label: '拉伸', value: 'stretching' },
];

/** 单次训练时长（单选，分钟） */
const SESSION_MINUTE_OPTIONS = [30, 45, 60, 90];

/** 强度（单选） */
const INTENSITY_OPTIONS: Array<{ label: string; value: IntensityPref }> = [
  { label: '轻松', value: 'light' },
  { label: '中等', value: 'moderate' },
  { label: '有挑战', value: 'challenging' },
];

/** 训练时间（单选） */
const TIME_OPTIONS: Array<{ label: string; value: TimePref }> = [
  { label: '不挑', value: 'any' },
  { label: '早上', value: 'morning' },
  { label: '晚上', value: 'evening' },
];

// ===== 状态 =====

/**
 * 表单状态
 *
 * ⚠️ 备注单独放（notesText）—— 接口类型里 notes 是 `string | null | undefined`，
 *    放进 reactive 表单会让每个使用点都要判空。
 */
interface PreferenceForm {
  preferredTypes: PrefType[];
  avoidTypes: PrefType[];
  sessionMinutes: number;
  intensity: IntensityPref;
  preferredTime: TimePref;
  cardioMinutes: number;
}

const form = reactive<PreferenceForm>({
  preferredTypes: [],
  avoidTypes: [],
  sessionMinutes: 45,
  intensity: 'moderate',
  preferredTime: 'any',
  cardioMinutes: 0,
});

/** 备注 */
const notesText = ref('');

/** 隐私说明（后端返回的原文，原样展示） */
const privacyNote = ref('');

/** 额外有氧分钟（用字符串绑定，避免 input 直接绑 number） */
const cardioText = ref('0');

/** 保存中 */
const saving = ref(false);

// ===== 派生数据 =====

/**
 * 时长选项
 *
 * ⚠️ 后端允许 10~180 分钟，用户存过的值可能不在预设里 —— 那就把它补进去，
 *    否则回显时用户会看到"选中的是 40 分钟但哪个都没亮"。
 */
const sessionOptions = computed<number[]>(() => {
  const current = form.sessionMinutes;
  if (SESSION_MINUTE_OPTIONS.includes(current)) return SESSION_MINUTE_OPTIONS;
  return [...SESSION_MINUTE_OPTIONS, current].sort((a, b) => a - b);
});

// ===== 交互 =====

/** 切换"我喜欢练" */
function togglePreferred(type: PrefType): void {
  const idx = form.preferredTypes.indexOf(type);
  if (idx >= 0) form.preferredTypes.splice(idx, 1);
  else form.preferredTypes.push(type);
}

/** 切换"我不太想练" */
function toggleAvoid(type: PrefType): void {
  const idx = form.avoidTypes.indexOf(type);
  if (idx >= 0) form.avoidTypes.splice(idx, 1);
  else form.avoidTypes.push(type);
}

// ===== 数据加载 =====

/** 读取当前偏好 */
async function loadPreference(): Promise<void> {
  try {
    const res = await api.preferences.get();
    const p = res.preference;
    form.preferredTypes = [...p.preferredTypes];
    form.avoidTypes = [...p.avoidTypes];
    form.sessionMinutes = p.sessionMinutes;
    form.intensity = p.intensity;
    form.preferredTime = p.preferredTime;
    form.cardioMinutes = p.cardioMinutes;
    notesText.value = p.notes ?? '';
    cardioText.value = String(p.cardioMinutes);
    privacyNote.value = res.privacyNote;
  } catch {
    // api 层已弹 toast —— 保留默认值
  }
}

onLoad(() => {
  void loadPreference();
});

// ===== 保存 =====

/** 保存偏好 */
async function save(): Promise<void> {
  if (saving.value) return;

  const cardio = Number.parseInt(cardioText.value.trim(), 10);
  if (!Number.isFinite(cardio) || cardio < 0 || cardio > 60) {
    void uni.showToast({ title: '额外有氧需在 0-60 分钟之间', icon: 'none' });
    return;
  }

  const notes = notesText.value.trim();

  saving.value = true;
  try {
    const body: ExercisePreference = {
      preferredTypes: [...form.preferredTypes],
      avoidTypes: [...form.avoidTypes],
      sessionMinutes: form.sessionMinutes,
      intensity: form.intensity,
      preferredTime: form.preferredTime,
      cardioMinutes: cardio,
      notes: notes.length > 0 ? notes : null,
    };
    const res = await api.preferences.save(body);
    const p = res.preference;
    form.preferredTypes = [...p.preferredTypes];
    form.avoidTypes = [...p.avoidTypes];
    form.sessionMinutes = p.sessionMinutes;
    form.intensity = p.intensity;
    form.preferredTime = p.preferredTime;
    form.cardioMinutes = p.cardioMinutes;
    notesText.value = p.notes ?? '';
    cardioText.value = String(p.cardioMinutes);
    void uni.showToast({ title: '偏好已保存', icon: 'success' });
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

/* ===== 分区 ===== */
.section {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.section-hint {
  font-size: $fs-xs;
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

.radio-dot--on {
  background: $brand;
  border-color: $brand;
}

.radio-text {
  font-size: $fs-md;
  color: $text-sub;
}

.radio-text--on {
  color: $text;
  font-weight: 600;
}

/* ===== 输入 ===== */
.num-input {
  width: 180rpx;
  height: 64rpx;
  padding: 0 $sp-2;
  border-radius: $r-sm;
  background: $bg;
  font-size: $fs-md;
  color: $text;
}

.field-placeholder {
  color: #b6bcc6;
}

.unit-hint {
  font-size: $fs-sm;
  margin-left: $sp-2;
}

.notes-area {
  width: 100%;
  height: 160rpx;
  padding: $sp-2;
  border-radius: $r-sm;
  background: $bg;
  font-size: $fs-md;
  color: $text;
  line-height: 1.6;
}

.counter {
  font-size: $fs-xs;
  text-align: right;
}

/* ===== 隐私说明 ===== */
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
  white-space: pre-wrap;
  word-break: break-word;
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
