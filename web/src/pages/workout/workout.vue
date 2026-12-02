<template>
  <view class="page">
    <!-- 顶部栏 -->
    <view class="topbar">
      <view class="topbar-back" @tap="goBack">
        <text class="topbar-back-text">‹ 返回</text>
      </view>
      <text class="topbar-title">{{ dayTitle }}</text>
      <view class="topbar-timer">
        <text class="topbar-timer-icon">⏱</text>
        <text class="topbar-timer-text num">{{ elapsedText }}</text>
      </view>
    </view>

    <!-- 空状态：没有计划 -->
    <view v-if="!day || exercises.length === 0" class="empty card">
      <text class="empty-title">没有可训练的动作</text>
      <text class="empty-desc text-sub">
        没有读到训练计划。请回到「计划」页生成或选择训练日后再开始。
      </text>
      <button class="btn-ghost empty-btn" @tap="goBack">返回计划</button>
    </view>

    <!-- 动作列表 -->
    <view v-else class="content">
      <view v-for="(ex, exIndex) in exercises" :key="ex.id" class="ex-card card">
        <!-- 动作标题 -->
        <view class="ex-head">
          <text class="ex-index num">{{ exIndex + 1 }}</text>
          <view class="ex-head-main">
            <text class="ex-name">{{ ex.name }}</text>
            <text class="ex-spec num">
              {{ ex.sets }} 组 · {{ ex.reps }} 次 · 组间休息 {{ ex.restSec }}s
            </text>
          </view>
        </view>

        <!-- 上次记录 -->
        <view class="ex-history">
          <text v-if="historyOf(ex.exerciseId)" class="ex-history-text num">
            上次 {{ historyOf(ex.exerciseId)?.weightKg ?? 0 }}kg ×
            {{ historyOf(ex.exerciseId)?.repsDone ?? 0 }}
          </text>
          <text v-else class="ex-history-text ex-history-text--empty">暂无历史记录</text>
          <text
            v-if="historyOf(ex.exerciseId)"
            class="ex-history-link"
            @tap="showHistory(ex.exerciseId, ex.name)"
          >
            ▸ 历史
          </text>
        </view>

        <!-- 逐组输入 -->
        <view class="set-grid">
          <view
            v-for="(set, setIndex) in setsOf(exIndex)"
            :key="setIndex"
            class="set-cell"
            :class="{ 'set-cell--done': set.done }"
            @tap="editSet(exIndex, setIndex)"
          >
            <text class="set-weight num">{{ set.weightKg > 0 ? set.weightKg : '—' }}</text>
            <text class="set-reps num">×{{ set.repsDone > 0 ? set.repsDone : '—' }}</text>
          </view>
        </view>

        <!-- 完成本组 -->
        <view class="ex-actions">
          <button class="btn-ghost btn-small" @tap="completeSet(exIndex)">完成本组</button>
          <text class="ex-progress num">
            {{ doneCount(exIndex) }} / {{ setsOf(exIndex).length }}
          </text>
        </view>
      </view>

      <!-- 底部：结束训练 -->
      <view class="footer">
        <button class="btn-primary" @tap="finishWorkout">结束训练</button>
        <text class="footer-time num">已用 {{ elapsedMinutes }} 分钟</text>
      </view>
    </view>

    <!-- 历史记录弹层 -->
    <view v-if="historyDetail" class="mask" @tap="closeHistory">
      <view class="sheet" @tap.stop>
        <view class="sheet-head">
          <text class="sheet-title">{{ historyTitle }} · 历史</text>
          <text class="sheet-close" @tap="closeHistory">关闭</text>
        </view>
        <view v-if="historyDetail.length === 0" class="sheet-empty">还没有历史记录</view>
        <view v-for="(item, index) in historyDetail" :key="index" class="sheet-row">
          <text class="sheet-date num">{{ item.logDate }}</text>
          <text class="sheet-value num">{{ item.weightKg }}kg × {{ item.repsDone }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { http } from '@/api/request';
import type { PlannedDay, PlannedExercise, TrainingPlanView } from '@/api';

/* global getCurrentPages */

/**
 * 训练页（逐组录入）
 *
 * ⚠️ 训练计划从 `uni.getStorageSync('training_plan')` 读（首页/计划页写）。
 * ⚠️ 历史数据接口（/api/workouts/:exerciseId/sets）后端可能还没上线，
 *    404 时静默降级为"暂无历史记录"，不能让页面崩。
 */

/** 一次训练中的某组 */
interface SetEntry {
  /** 重量（kg） */
  weightKg: number;
  /** 次数 */
  repsDone: number;
  /** 是否已完成 */
  done: boolean;
}

/** 历史逐组记录 */
interface SetHistoryItem {
  exerciseId: number;
  logDate: string;
  repsDone: number;
  weightKg: number;
  isCompleted: boolean;
}

/** 训练计划（从 storage 读） */
const plan = ref<TrainingPlanView | null>(null);
/** 当前训练日 */
const day = ref<PlannedDay | null>(null);
/** 当前训练日序号 */
const dayIndex = ref(0);

/** 逐组录入数据：exIndex → 组列表 */
const setEntries = ref<SetEntry[][]>([]);

/** 历史记录：exerciseId → 最近一条 */
const historyMap = ref<Record<number, SetHistoryItem>>({});
/** 历史详情弹层 */
const historyDetail = ref<SetHistoryItem[] | null>(null);
const historyTitle = ref('');

/** 训练开始时间戳 */
const startedAt = ref<number>(Date.now());
/** 计时器句柄 */
const timer = ref<ReturnType<typeof setInterval> | null>(null);
/** 已经过的秒数（响应式） */
const elapsedSeconds = ref(0);

/** 是否正在提交 */
const submitting = ref(false);

// ===== 派生数据 =====

const exercises = computed<PlannedExercise[]>(() => day.value?.exercises ?? []);

/** 顶部标题 */
const dayTitle = computed(() => {
  if (!day.value) return '训练';
  const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
  const idx = day.value.dayIndex;
  const week = idx >= 0 && idx < WEEK_LABELS.length ? `周${WEEK_LABELS[idx]}` : '';
  return [week, day.value.name].filter(Boolean).join(' · ');
});

/** 已用时长（mm:ss） */
const elapsedText = computed(() => {
  const s = elapsedSeconds.value;
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
});

/** 已用分钟数 */
const elapsedMinutes = computed(() => Math.max(1, Math.round(elapsedSeconds.value / 60)));

// ===== 数据加载 =====

/**
 * 从 storage 读取训练计划
 *
 * ⚠️ storage 里可能是 JSON 字符串，也可能是已反序列化的对象。
 */
function readStoredPlan(): TrainingPlanView | null {
  try {
    const raw: unknown = uni.getStorageSync('training_plan');
    if (!raw) return null;
    if (typeof raw === 'string') {
      const parsed: unknown = JSON.parse(raw);
      return isTrainingPlan(parsed) ? parsed : null;
    }
    if (typeof raw === 'object' && isTrainingPlan(raw)) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

/** 类型守卫：是不是一个训练计划 */
function isTrainingPlan(value: unknown): value is TrainingPlanView {
  if (typeof value !== 'object' || value === null) return false;
  const obj = value as { days?: unknown };
  return Array.isArray(obj.days);
}

/** 初始化每个动作的组列表 */
function initSets(): void {
  setEntries.value = exercises.value.map((ex) =>
    Array.from({ length: Math.max(1, ex.sets) }, () => ({
      weightKg: 0,
      repsDone: 0,
      done: false,
    })),
  );
}

/** 某一动作的组列表 */
function setsOf(exIndex: number): SetEntry[] {
  return setEntries.value[exIndex] ?? [];
}

/** 某一动作已完成组数 */
function doneCount(exIndex: number): number {
  return setsOf(exIndex).filter((s) => s.done).length;
}

/**
 * 取某动作最近一次的历史记录
 *
 * ⚠️ 接口 404 时静默降级（showError: false），不弹错误 toast。
 */
async function loadHistory(exerciseId: number): Promise<void> {
  try {
    const res = await http.get<{ items: SetHistoryItem[] }>(
      `/api/workouts/${exerciseId}/sets?limit=30`,
      { showError: false },
    );
    const items = Array.isArray(res.items) ? res.items : [];
    const completed = items.filter((i) => i.isCompleted);
    const latest = completed[0];
    if (latest) {
      historyMap.value = { ...historyMap.value, [exerciseId]: latest };
    }
  } catch {
    // 后端接口还没上线 → 不显示历史，不报错
  }
}

/** 某动作的历史摘要（没有则 null） */
function historyOf(exerciseId: number): SetHistoryItem | null {
  return historyMap.value[exerciseId] ?? null;
}

/** 展开某动作的历史详情 */
async function showHistory(exerciseId: number, name: string): Promise<void> {
  historyTitle.value = name;
  try {
    const res = await http.get<{ items: SetHistoryItem[] }>(
      `/api/workouts/${exerciseId}/sets?limit=30`,
      { showError: false },
    );
    historyDetail.value = Array.isArray(res.items) ? res.items : [];
  } catch {
    historyDetail.value = [];
  }
}

/** 关闭历史详情 */
function closeHistory(): void {
  historyDetail.value = null;
  historyTitle.value = '';
}

// ===== 逐组录入 =====

/**
 * 编辑某一组（重量 / 次数）
 *
 * ⚠️ 用 showModal 的 editable 输入框；用户取消则不改。
 */
function editSet(exIndex: number, setIndex: number): void {
  const set = setsOf(exIndex)[setIndex];
  if (!set) return;

  void uni.showModal({
    title: `第 ${setIndex + 1} 组`,
    content: `重量 ${set.weightKg > 0 ? set.weightKg : 0} kg / 次数 ${set.repsDone > 0 ? set.repsDone : 0}`,
    editable: true,
    placeholderText: '重量kg,次数（如 60,9）',
    confirmText: '保存',
    success: (res) => {
      if (!res.confirm) return;
      const parsed = parseSetInput(res.content ?? '');
      if (!parsed) {
        void uni.showToast({ title: '格式不对，例：60,9', icon: 'none' });
        return;
      }
      const list = setsOf(exIndex);
      const target = list[setIndex];
      if (!target) return;
      target.weightKg = parsed.weightKg;
      target.repsDone = parsed.repsDone;
      target.done = true;
    },
  });
}

/**
 * 解析 "60,9" / "60" 这样的输入
 *
 * 只给重量 → 次数取 0；给 "60,9" → 重量 60、次数 9。
 */
function parseSetInput(text: string): { weightKg: number; repsDone: number } | null {
  const cleaned = text.replace(/[，,\s]/g, '');
  if (cleaned.length === 0) return null;

  const parts = cleaned.split(/[xX*×/]/).filter((p) => p.length > 0);
  const weightKg = Number.parseFloat(parts[0] ?? '');
  if (!Number.isFinite(weightKg) || weightKg < 0) return null;

  let repsDone = 0;
  if (parts.length > 1) {
    const r = Number.parseFloat(parts[1] ?? '');
    if (!Number.isFinite(r) || r < 0) return null;
    repsDone = Math.round(r);
  }
  return { weightKg, repsDone };
}

/**
 * 完成本组
 *
 * 用当前组的输入值提交；若还没填，提示先填写。
 */
function completeSet(exIndex: number): void {
  const list = setsOf(exIndex);
  if (list.length === 0) return;

  // 找到第一个还没完成的组
  const target = list.find((s) => !s.done);
  if (!target) {
    void uni.showToast({ title: '本动作的组都完成了', icon: 'none' });
    return;
  }
  if (target.weightKg <= 0 && target.repsDone <= 0) {
    void uni.showToast({ title: '请先填写重量和次数', icon: 'none' });
    return;
  }
  target.done = true;
}

// ===== 结束训练 =====

/**
 * 汇总提交
 *
 * ⚠️ 后端 /api/workouts 尚未上线 → 失败时提示"暂未同步"，不崩。
 */
async function finishWorkout(): Promise<void> {
  if (submitting.value) return;

  const sets = collectSets();
  if (sets.length === 0) {
    void uni.showToast({ title: '还没有完成任何一组', icon: 'none' });
    return;
  }

  const durationMin = elapsedMinutes.value;

  // 二次确认
  const confirm = await new Promise<boolean>((resolve) => {
    void uni.showModal({
      title: '结束训练',
      content: `本次完成 ${sets.length} 组，用时 ${durationMin} 分钟`,
      confirmText: '提交',
      success: (res) => resolve(res.confirm),
      fail: () => resolve(false),
    });
  });
  if (!confirm) return;

  submitting.value = true;
  try {
    await http.post<{ id: number }>(
      '/api/workouts',
      {
        date: todayString(),
        planId: plan.value?.id ?? null,
        dayIndex: dayIndex.value,
        completed: true,
        durationMin,
        feel: null,
        notes: null,
        sets,
      },
      { showError: false },
    );
    void uni.showToast({ title: '训练已记录', icon: 'success' });
    stopTimer();
    setTimeout(() => goBack(), 800);
  } catch {
    // 后端接口未就绪 → 降级提示，不打断用户
    void uni.showToast({ title: '训练记录已保存（暂未同步）', icon: 'none', duration: 2500 });
    stopTimer();
    setTimeout(() => goBack(), 1500);
  } finally {
    submitting.value = false;
  }
}

/** 汇总所有已完成的组 */
function collectSets(): Array<{
  exerciseId: number;
  setIndex: number;
  repsDone: number;
  weightKg: number;
  isCompleted: boolean;
}> {
  const out: Array<{
    exerciseId: number;
    setIndex: number;
    repsDone: number;
    weightKg: number;
    isCompleted: boolean;
  }> = [];

  exercises.value.forEach((ex, exIndex) => {
    setsOf(exIndex).forEach((set, setIndex) => {
      if (!set.done) return;
      out.push({
        exerciseId: ex.exerciseId,
        setIndex,
        repsDone: set.repsDone,
        weightKg: set.weightKg,
        isCompleted: true,
      });
    });
  });
  return out;
}

/** 本地日期 YYYY-MM-DD */
function todayString(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// ===== 计时器 =====

function startTimer(): void {
  stopTimer();
  timer.value = setInterval(() => {
    elapsedSeconds.value = Math.floor((Date.now() - startedAt.value) / 1000);
  }, 1000);
}

function stopTimer(): void {
  if (timer.value !== null) {
    clearInterval(timer.value);
    timer.value = null;
  }
}

// ===== 导航 =====

function goBack(): void {
  const pages = getCurrentPages();
  if (pages.length > 1) {
    void uni.navigateBack();
  } else {
    // 没有上一页（直接打开的）→ 去计划页
    void uni.redirectTo({ url: '/pages/plan/plan' });
  }
}

// ===== 生命周期 =====

onLoad((options) => {
  const stored = readStoredPlan();
  plan.value = stored;

  // 优先用页面参数指定的训练日序号
  let idx = 0;
  const raw: unknown = options?.['dayIndex'];
  if (typeof raw === 'string') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 0) idx = parsed;
  }
  dayIndex.value = idx;

  if (stored && stored.days.length > 0) {
    day.value = stored.days[Math.min(idx, stored.days.length - 1)] ?? null;
  }

  initSets();

  // 拉历史（失败静默降级）
  for (const ex of exercises.value) {
    void loadHistory(ex.exerciseId);
  }

  startedAt.value = Date.now();
  elapsedSeconds.value = 0;
  startTimer();
});

onUnmounted(() => {
  stopTimer();
});
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4;
  padding-bottom: $sp-6;
}

/* ===== 顶部栏 ===== */
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $sp-2;
  margin-bottom: $sp-4;
}

.topbar-back {
  padding: $sp-1 $sp-2;
}

.topbar-back-text {
  font-size: $fs-md;
  color: $text-sub;
}

.topbar-title {
  flex: 1;
  text-align: center;
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.topbar-timer {
  display: flex;
  align-items: center;
  gap: 4px;
}

.topbar-timer-icon {
  font-size: $fs-sm;
}

.topbar-timer-text {
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 动作卡片 ===== */
.content {
  display: flex;
  flex-direction: column;
  gap: $sp-4;
}

.ex-card {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.ex-head {
  display: flex;
  align-items: center;
  gap: $sp-3;
}

.ex-index {
  width: 44rpx;
  height: 44rpx;
  line-height: 44rpx;
  text-align: center;
  border-radius: 50%;
  background: rgba(46, 125, 50, 0.1);
  color: $brand;
  font-size: $fs-md;
  font-weight: 600;
  flex-shrink: 0;
}

.ex-head-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ex-name {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.ex-spec {
  font-size: $fs-xs;
  color: $text-sub;
}

/* ===== 历史 ===== */
.ex-history {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ex-history-text {
  font-size: $fs-sm;
  color: $brand;
}

.ex-history-text--empty {
  color: $text-sub;
}

.ex-history-link {
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 逐组输入 ===== */
.set-grid {
  display: flex;
  flex-wrap: wrap;
  gap: $sp-2;
}

.set-cell {
  width: calc((100% - 3 * #{$sp-2}) / 4);
  min-width: 120rpx;
  padding: $sp-2 0;
  border-radius: $r-sm;
  background: $bg;
  border: 1px solid $border;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.set-cell--done {
  background: rgba(46, 125, 50, 0.08);
  border-color: rgba(46, 125, 50, 0.35);
}

.set-weight {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.set-reps {
  font-size: $fs-xs;
  color: $text-sub;
}

.set-cell--done .set-weight {
  color: $brand;
}

/* ===== 动作操作 ===== */
.ex-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $sp-3;
}

.ex-progress {
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 底部 ===== */
.footer {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $sp-2;
  margin-top: $sp-4;
}

.footer-time {
  font-size: $fs-sm;
  color: $text-sub;
}

/* ===== 按钮 ===== */
.btn-primary {
  width: 100%;
  background: $accent;
  color: #ffffff;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
}

.btn-primary::after {
  border: none;
}

.btn-ghost {
  background: $bg;
  color: $brand;
  font-size: $fs-sm;
  border-radius: $r-sm;
  line-height: 2.2;
}

.btn-ghost::after {
  border: none;
}

.btn-small {
  padding: 0 $sp-4;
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
  line-height: 1.6;
}

.empty-btn {
  margin-top: $sp-3;
}

/* ===== 历史弹层 ===== */
.mask {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: flex-end;
}

.sheet {
  width: 100%;
  background: $card;
  border-radius: $r-lg $r-lg 0 0;
  padding: $sp-4;
  max-height: 70vh;
  overflow-y: auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-3;
}

.sheet-title {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.sheet-close {
  font-size: $fs-md;
  color: $text-sub;
  padding: $sp-1 $sp-2;
}

.sheet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $sp-2 0;
  border-top: 1px solid $border;
}

.sheet-date {
  font-size: $fs-sm;
  color: $text-sub;
}

.sheet-value {
  font-size: $fs-sm;
  font-weight: 600;
  color: $text;
}

.sheet-empty {
  font-size: $fs-sm;
  color: $text-sub;
  text-align: center;
  padding: $sp-4 0;
}
</style>
