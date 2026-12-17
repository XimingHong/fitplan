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
      <text class="section-hint">
        用来给组数封顶 —— 练得短就少排几组，不会出现"练 30 分钟却排 5 组大重量"。
      </text>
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

    <!-- ===== 训练经验 ===== -->
    <view class="card section">
      <text class="section-title">我练了多久</text>
      <text class="section-hint">
        用来决定计划里能用多难的动作。只有你自己知道 —— 这个 App 猜不出来。
      </text>
      <view class="radio-list">
        <view
          v-for="opt in EXPERIENCE_OPTIONS"
          :key="opt.value"
          class="radio-row"
          @tap="form.experience = opt.value"
        >
          <view
            class="radio-dot"
            :class="{ 'radio-dot--on': form.experience === opt.value }"
          ></view>
          <view class="radio-body">
            <text class="radio-text" :class="{ 'radio-text--on': form.experience === opt.value }">
              {{ opt.label }}
            </text>
            <text class="radio-desc">{{ opt.desc }}</text>
          </view>
        </view>
      </view>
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
          <view class="radio-body">
            <text class="radio-text" :class="{ 'radio-text--on': form.intensity === opt.value }">
              {{ opt.label }}
            </text>
            <!-- ⚠️ 强度必须给说明 —— 用户不知道"有挑战"意味着什么 -->
            <text class="radio-desc">{{ opt.desc }}</text>
          </view>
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
  type ExperienceLevel,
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

/**
 * 训练经验（单选）
 *
 * ⚠️ 难度上限的基础档由它决定 —— 之前是从"最早体重记录距今天数"推断的，
 *    那个只能反映"什么时候开始用这个 App"，反映不了"练了多久"。
 */
const EXPERIENCE_OPTIONS: Array<{ label: string; desc: string; value: ExperienceLevel }> = [
  {
    label: '不确定',
    desc: '让 App 按你的记录自动判断（记体重满一年会当作有基础）',
    value: 'auto',
  },
  {
    label: '刚开始练',
    desc: '不到 3 个月 —— 计划只用入门动作，先把动作学对',
    value: 'newcomer',
  },
  {
    label: '练了几个月',
    desc: '3 个月到 1 年 —— 可以用中等难度动作',
    value: 'few_months',
  },
  {
    label: '练了一年以上的',
    desc: '可以上大重量复合动作，进阶动作才会排进来',
    value: 'year_plus',
  },
];

/**
 * 强度（单选）
 *
 * ⚠️ 每档都要带【说明】—— 用户不知道"有挑战"具体是什么强度。
 *    desc 说明的是这个强度会【怎么影响计划】，不是空泛的口号。
 */
const INTENSITY_OPTIONS: Array<{ label: string; desc: string; value: IntensityPref }> = [
  {
    label: '轻松',
    desc: '只用入门难度动作，组数少、休息长，适合刚开始或恢复期',
    value: 'light',
  },
  {
    label: '中等',
    desc: '标准训练量，动作难度适中，日常训练按这个来',
    value: 'moderate',
  },
  {
    label: '有挑战',
    desc: '允许进阶难度动作，优先安排大重量复合动作，组间休息更久',
    value: 'challenging',
  },
];

/**
 * 训练时间（单选）
 *
 * ⚠️ 5 档 —— 实际训练的人里，中午（午休/饭前）和下午（下班到傍晚）很常见，
 *    只有"早上/晚上"两个选项会逼用户乱选。
 * ⚠️ desc 说明的是这个时段会【怎么影响计划】（真生效，不是摆设）。
 */
const TIME_OPTIONS: Array<{ label: string; desc: string; value: TimePref }> = [
  { label: '不挑时间', desc: '按你方便的来，计划不做额外调整', value: 'any' },
  { label: '早上', desc: '身体没热开，热身会多安排 3 分钟', value: 'morning' },
  { label: '中午', desc: '午休或饭前练，强度不做限制', value: 'noon' },
  { label: '下午', desc: '下班到傍晚，一天里状态最好的时候', value: 'afternoon' },
  { label: '晚上', desc: '临睡前练会避开高强度动作，不影响睡眠', value: 'evening' },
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
  experience: ExperienceLevel;
  cardioMinutes: number;
}

const form = reactive<PreferenceForm>({
  preferredTypes: [],
  avoidTypes: [],
  sessionMinutes: 45,
  intensity: 'moderate',
  preferredTime: 'any',
  experience: 'auto',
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
      experience: form.experience,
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

.radio-body {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.radio-desc {
  font-size: $fs-xs;
  color: $text-sub;
  margin-top: 4rpx;
  line-height: 1.5;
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
