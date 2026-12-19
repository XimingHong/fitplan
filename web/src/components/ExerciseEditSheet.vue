<template>
  <view v-if="props.visible" class="mask" @tap="onCancel">
    <view class="sheet" @tap.stop="noop">
      <!-- 标题 -->
      <view class="sheet-head">
        <text class="sheet-title">编辑动作</text>
        <text class="sheet-close" @tap="onCancel">取消</text>
      </view>

      <!-- 动作名（只读） -->
      <view class="field-row">
        <text class="field-label">动作</text>
        <text class="field-value">{{ currentName }}</text>
      </view>

      <!-- 组数 -->
      <view class="field-row">
        <text class="field-label">组数</text>
        <view class="stepper">
          <view class="step-btn" @tap="stepSets(-1)">
            <text class="step-btn-text">−</text>
          </view>
          <text class="step-value num">{{ sets }}</text>
          <view class="step-btn" @tap="stepSets(1)">
            <text class="step-btn-text">＋</text>
          </view>
        </view>
      </view>

      <!-- 次数 -->
      <view class="field-row">
        <text class="field-label">次数</text>
        <input
          class="reps-input num"
          v-model="reps"
          type="text"
          maxlength="20"
          placeholder="如 8-12"
          placeholder-class="reps-placeholder"
        />
      </view>

      <!-- 组间休息 -->
      <view class="field-row">
        <text class="field-label">组间休息</text>
        <view class="stepper">
          <view class="step-btn" @tap="stepRest(-REST_STEP)">
            <text class="step-btn-text">−</text>
          </view>
          <text class="step-value num">{{ restSec }}s</text>
          <view class="step-btn" @tap="stepRest(REST_STEP)">
            <text class="step-btn-text">＋</text>
          </view>
        </view>
      </view>

      <!-- 换一个动作 -->
      <view class="block">
        <view class="row-between block-head" @tap="toggleAlternatives">
          <text class="field-label">换一个动作</text>
          <text class="field-action">{{ alternativesOpen ? '收起 ▾' : '展开 ▸' }}</text>
        </view>

        <view v-if="alternativesOpen" class="alt-list">
          <view v-if="alternativesLoading" class="alt-empty">加载中…</view>
          <view v-else-if="alternatives.length === 0" class="alt-empty">没有其他候选动作</view>
          <view
            v-for="alt in alternatives"
            :key="alt.id"
            class="alt-item"
            :class="{ 'alt-item--on': pickedId === alt.id }"
            @tap="pickAlternative(alt)"
          >
            <view class="alt-main">
              <text class="alt-name">{{ alt.name }}</text>
              <text class="alt-meta">
                {{ partLabel(alt.part) }} · {{ alt.equipment }} · {{ alt.difficulty }}
              </text>
            </view>
            <!-- ⚠️ 同部位同模式 = 最合适的替换，标出来 -->
            <text v-if="alt.best" class="alt-best">最合适</text>
            <text v-if="alt.exists" class="alt-exists">已在这天</text>
            <text v-if="pickedId === alt.id" class="alt-picked">已选</text>
          </view>
        </view>
      </view>

      <!-- 删除（破坏性操作 → 二次确认） -->
      <view class="danger-btn" @tap="confirmRemove">
        <text class="danger-btn-text">删除这个动作</text>
      </view>

      <!-- 底部按钮 -->
      <view class="sheet-actions">
        <view class="btn-ghost" @tap="onCancel">
          <text class="btn-text">取消</text>
        </view>
        <view class="btn-primary" @tap="save">
          <text class="btn-text">{{ saving ? '保存中…' : '保存' }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { api, type PlannedDay, type PlannedExercise } from '@/api';

/**
 * 动作编辑弹层（底部面板）
 *
 * ⚠️ 数值改动只改本地状态 —— 点「保存」才落库。
 * ⚠️ 遮罩 + 底部面板用的是 position:fixed，小程序端也能用（不用 DOM API）。
 */

/** 换动作候选 */
interface Alternative {
  id: number;
  name: string;
  part: string;
  pattern: string;
  equipment: string;
  difficulty: string;
  /** 同部位 + 同模式 = 最合适的替换 */
  best: boolean;
  /** 已经在这一天里了 → 不能重复选 */
  exists: boolean;
}

const props = defineProps<{
  /** 是否显示 */
  visible: boolean;
  /** 所属训练日 */
  day: PlannedDay | null;
  /** 要编辑的动作（null = 没选中） */
  exercise: PlannedExercise | null;
}>();

const emit = defineEmits<{
  /** 关闭弹层（取消） */
  (e: 'close'): void;
  /** 保存/删除成功 —— 父页面要重新拉计划 */
  (e: 'saved'): void;
}>();

/** 组数范围 */
const SETS_MIN = 1;
const SETS_MAX = 10;

/** 休息步长（秒） */
const REST_STEP = 15;
/** 休息范围 */
const REST_MIN = 0;
const REST_MAX = 600;

// ===== 本地状态（改动先落这里，保存才入库） =====

/** 组数 */
const sets = ref(3);
/** 次数（自由文本，如 "8-12"） */
const reps = ref('8-12');
/** 组间休息（秒） */
const restSec = ref(90);
/** 换动作后选中的新动作 id（null = 没换） */
const pickedId = ref<number | null>(null);
/** 换动作后选中的新动作名 */
const pickedName = ref('');
/** 候选列表 */
const alternatives = ref<Alternative[]>([]);
/** 候选列表是否展开 */
const alternativesOpen = ref(false);
/** 候选加载中 */
const alternativesLoading = ref(false);
/** 保存中 */
const saving = ref(false);

/** 当前显示的动作名（换过动作就显示新的） */
const currentName = computed(() => pickedName.value || props.exercise?.name || '');

/** 部位中文名 */
const PART_LABELS: Record<string, string> = {
  chest: '胸',
  back: '背',
  legs: '腿',
  shoulders: '肩',
  biceps: '二头',
  triceps: '三头',
  core: '核心',
  full_body: '全身',
  cardio: '有氧',
  glutes: '臀',
  calves: '小腿',
};

function partLabel(part: string): string {
  return PART_LABELS[part] ?? part;
}

/** 把动作的当前值灌进本地状态 */
function resetFromProps(): void {
  const ex = props.exercise;
  sets.value = ex ? ex.sets : 3;
  reps.value = ex ? ex.reps : '8-12';
  restSec.value = ex ? ex.restSec : 90;
  pickedId.value = null;
  pickedName.value = '';
  alternatives.value = [];
  alternativesOpen.value = false;
  alternativesLoading.value = false;
}

// ⚠️ 打开弹层（或换了要编辑的动作）时重置本地状态
watch(
  () => ({ visible: props.visible, exercise: props.exercise }),
  (next) => {
    if (next.visible) resetFromProps();
  },
);

// ===== 步进器 =====

/** 调整组数（1–10） */
function stepSets(delta: number): void {
  const next = sets.value + delta;
  sets.value = Math.min(SETS_MAX, Math.max(SETS_MIN, next));
}

/** 调整组间休息（0–600 秒，步长 15） */
function stepRest(delta: number): void {
  const next = restSec.value + delta;
  restSec.value = Math.min(REST_MAX, Math.max(REST_MIN, next));
}

// ===== 换一个动作 =====

/** 展开/收起候选列表 */
async function toggleAlternatives(): Promise<void> {
  if (alternativesOpen.value) {
    alternativesOpen.value = false;
    return;
  }
  alternativesOpen.value = true;
  // 已经加载过就不重复请求
  if (alternatives.value.length > 0 || alternativesLoading.value) return;
  await loadAlternatives();
}

/** 拉取换动作的候选 */
async function loadAlternatives(): Promise<void> {
  const day = props.day;
  const ex = props.exercise;
  if (!day || !ex) return;

  alternativesLoading.value = true;
  try {
    const res = await api.plan.exerciseAlternatives(day.dayId, ex.id);
    const existing = day.exercises.map((e) => e.exerciseId);
    // ⚠️ 后端已经按 best 排前面，这里再排一次 —— 保证"同部位同模式"在最前
    const items = res.items
      .slice()
      .sort((a, b) => Number(b.best) - Number(a.best))
      .map((alt) => ({ ...alt, exists: existing.includes(alt.id) }));
    alternatives.value = items;
  } catch {
    // api 层已弹 toast
    alternatives.value = [];
  } finally {
    alternativesLoading.value = false;
  }
}

/** 选中一个候选动作 */
function pickAlternative(alt: Alternative): void {
  if (alt.exists) {
    void uni.showToast({ title: '这一天已经有这个动作了', icon: 'none' });
    return;
  }
  pickedId.value = alt.id;
  pickedName.value = alt.name;
  alternativesOpen.value = false;
}

// ===== 保存 / 删除 =====

/** 保存改动 */
async function save(): Promise<void> {
  if (saving.value) return;
  const day = props.day;
  const ex = props.exercise;
  if (!day || !ex) return;

  const repsText = reps.value.trim();
  if (repsText.length === 0) {
    void uni.showToast({ title: '请填写次数', icon: 'none' });
    return;
  }

  saving.value = true;
  try {
    const body: { exerciseId?: number; sets: number; reps: string; restSec: number } = {
      sets: sets.value,
      reps: repsText,
      restSec: restSec.value,
    };
    // ⚠️ 只有换了动作才带 exerciseId —— 否则会把动作改回原样
    if (pickedId.value !== null) body.exerciseId = pickedId.value;

    await api.plan.editExercise(day.dayId, ex.id, body);
    void uni.showToast({ title: '已保存', icon: 'success' });
    emit('saved');
    emit('close');
  } catch {
    // api 层已弹 toast
  } finally {
    saving.value = false;
  }
}

/** 删除前二次确认 */
function confirmRemove(): void {
  const day = props.day;
  const ex = props.exercise;
  if (!day || !ex) return;

  void uni.showModal({
    title: '删除动作',
    content: `确定从「${day.name}」里删掉「${ex.name}」吗？`,
    confirmText: '删除',
    cancelText: '取消',
    success: (res) => {
      if (!res.confirm) return;
      void doRemove(day.dayId, ex.id);
    },
  });
}

/** 调用删除接口 */
async function doRemove(dayId: number, exerciseId: number): Promise<void> {
  try {
    await api.plan.removeExercise(dayId, exerciseId);
    void uni.showToast({ title: '已删除', icon: 'success' });
    emit('saved');
    emit('close');
  } catch {
    // api 层已弹 toast
  }
}

/** 取消（关闭弹层） */
function onCancel(): void {
  emit('close');
}

/** 阻止面板内的点击冒泡到遮罩层 */
function noop(): void {
  // 遮罩层点击才关闭 —— 面板内部点击不该关
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

/* ===== 遮罩 ===== */
.mask {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 999;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
}

/* ===== 底部面板 ===== */
.sheet {
  width: 100%;
  background: $card;
  border-radius: $r-lg $r-lg 0 0;
  padding: $sp-4;
  padding-bottom: calc(#{$sp-4} + env(safe-area-inset-bottom));
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  /* ⚠️ 内容超过 82vh 时必须能滚 —— 否则底部按钮会被挤出屏幕 */
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-3;
}

.sheet-title {
  font-size: $fs-lg;
  font-weight: 700;
  color: $text;
}

.sheet-close {
  font-size: $fs-md;
  color: $text-sub;
  padding: $sp-1 $sp-2;
}

/* ===== 字段行 ===== */
.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $sp-3 0;
  border-top: 1px solid $border;
}

.field-label {
  font-size: $fs-md;
  color: $text;
  font-weight: 500;
}

.field-value {
  font-size: $fs-md;
  color: $text-sub;
  max-width: 60%;
  text-align: right;
}

.field-action {
  font-size: $fs-sm;
  color: $brand;
  padding: $sp-1 $sp-2;
}

/* ===== 步进器 ===== */
.stepper {
  display: flex;
  align-items: center;
  background: $bg;
  border-radius: $r-md;
  padding: $sp-1;
}

.step-btn {
  width: 56rpx;
  height: 56rpx;
  border-radius: $r-sm;
  background: $card;
  border: 1px solid $border;
  display: flex;
  align-items: center;
  justify-content: center;
}

.step-btn-text {
  font-size: $fs-md;
  color: $brand;
  font-weight: 600;
  line-height: 1;
}

.step-value {
  min-width: 80rpx;
  text-align: center;
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

/* ===== 次数输入 ===== */
.reps-input {
  width: 200rpx;
  height: 64rpx;
  text-align: right;
  background: $bg;
  border-radius: $r-md;
  padding: 0 $sp-3;
  font-size: $fs-md;
  color: $text;
}

.reps-placeholder {
  color: #c0c0c0;
}

/* ===== 候选动作 ===== */
.block {
  border-top: 1px solid $border;
  padding-top: $sp-3;
  margin-top: $sp-1;
}

.block-head {
  padding: $sp-2 0;
}

.alt-list {
  height: 380rpx;
  margin-top: $sp-2;
  /* ⚠️ 必须能滚动 —— 固定高度但不滚动的话，内容会溢出并
     画在下面的「删除这个动作」按钮上面 */
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.alt-item {
  display: flex;
  align-items: center;
  gap: $sp-2;
  padding: $sp-2 $sp-3;
  border-radius: $r-sm;
  background: $bg;
  margin-bottom: $sp-2;
}

.alt-item--on {
  background: rgba(46, 125, 50, 0.1);
}

.alt-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2rpx;
  min-width: 0;
}

.alt-name {
  font-size: $fs-md;
  color: $text;
}

.alt-meta {
  font-size: $fs-xs;
  color: $text-sub;
}

.alt-best {
  font-size: $fs-xs;
  color: $success;
  background: rgba(22, 163, 74, 0.12);
  border-radius: $r-sm;
  padding: 2rpx 10rpx;
  flex-shrink: 0;
}

.alt-exists {
  font-size: $fs-xs;
  color: $text-sub;
  background: #eceef1;
  border-radius: $r-sm;
  padding: 2rpx 10rpx;
  flex-shrink: 0;
}

.alt-picked {
  font-size: $fs-xs;
  color: $brand;
  flex-shrink: 0;
}

.alt-empty {
  font-size: $fs-sm;
  color: $text-sub;
  text-align: center;
  padding: $sp-4 0;
}

/* ===== 删除 ===== */
.danger-btn {
  margin-top: $sp-3;
  height: 72rpx;
  border-radius: $r-sm;
  border: 1px solid $danger;
  display: flex;
  align-items: center;
  justify-content: center;
}

.danger-btn-text {
  font-size: $fs-md;
  color: $danger;
}

/* ===== 底部按钮 ===== */
.sheet-actions {
  display: flex;
  gap: $sp-3;
  margin-top: $sp-4;
}

.btn-ghost {
  flex: 1;
  height: 80rpx;
  border-radius: $r-sm;
  background: $bg;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-ghost .btn-text {
  font-size: $fs-md;
  color: $text-sub;
}

.btn-primary {
  flex: 1;
  height: 80rpx;
  border-radius: $r-sm;
  background: $accent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-primary .btn-text {
  font-size: $fs-md;
  font-weight: 600;
  color: #ffffff;
}
</style>
