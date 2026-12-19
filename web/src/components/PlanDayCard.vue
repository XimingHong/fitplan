<template>
  <view class="day-card card">
    <!-- 头部：周几 + 训练日名 + 重点部位 -->
    <view class="day-head">
      <view class="day-title-wrap">
        <text class="day-week num">{{ weekLabel }}</text>
        <text class="day-name">{{ day.name }}</text>
      </view>
      <text v-if="focusText" class="day-focus">{{ focusText }}</text>
    </view>

    <!-- 备注（如"热身 6 分钟"） -->
    <text v-if="day.positionNote" class="day-note text-sub">{{ day.positionNote }}</text>

    <!-- 动作列表 -->
    <view v-if="day.exercises.length > 0" class="ex-list">
      <view v-for="(ex, index) in day.exercises" :key="ex.id" class="ex-item">
        <view class="ex-row" @tap="toggleKeyPoints(index)">
          <text class="ex-index num">{{ index + 1 }}</text>
          <view class="ex-main">
            <text class="ex-name">{{ ex.name }}</text>
            <text class="ex-meta num">
              {{ ex.sets }}×{{ ex.reps }} · {{ ex.restSec }}s
              <text v-if="ex.weightKg !== null" class="ex-weight">· {{ ex.weightKg }}kg</text>
            </text>
          </view>
          <!-- 编辑按钮（比 ▸ 箭头更明确）—— 不触发展开要领 -->
          <view class="ex-edit" @tap.stop="emitEdit(ex)">
            <text class="ex-edit-text">编辑</text>
          </view>
          <text class="ex-arrow" :class="{ 'ex-arrow--open': expandedIndex === index }">▸</text>
        </view>

        <!-- 动作要领（点击展开） -->
        <view v-if="expandedIndex === index" class="key-points">
          <text v-for="(point, pi) in keyPointsOf(ex)" :key="pi" class="key-point">
            · {{ point }}
          </text>
          <text v-if="keyPointsOf(ex).length === 0" class="key-point key-point--empty">
            暂无动作要领
          </text>
        </view>
      </view>
    </view>

    <!-- 空状态 -->
    <view v-else class="ex-empty text-sub">这天还没有动作，加一个吧</view>

    <!-- 添加动作 -->
    <view class="add-btn" @tap="emitAdd">
      <text class="add-btn-text">＋ 添加动作</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { PlannedDay, PlannedExercise } from '@/api';

/**
 * 训练日卡片
 *
 * 展示一天的所有动作（组数/次数/组间休息），要领可点击展开。
 * ⚠️ 点动作行 = 展开要领；点「编辑」= 打开编辑弹层（两者互不影响）。
 */

const props = defineProps<{
  /** 训练日 */
  day: PlannedDay;
}>();

const emit = defineEmits<{
  /** 点「编辑」—— 父页面打开编辑弹层 */
  (e: 'edit-exercise', payload: { dayId: number; exercise: PlannedExercise }): void;
  /** 点「添加动作」—— 父页面打开添加弹层 */
  (e: 'add-exercise', payload: { dayId: number }): void;
}>();

/** 当前展开要领的动作序号（-1 = 都收起） */
const expandedIndex = ref(-1);

/** 星期标签（dayIndex 从 0 开始，对应周一） */
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

const weekLabel = computed(() => {
  const idx = props.day.dayIndex;
  if (idx < 0 || idx >= WEEK_LABELS.length) return '第 ' + String(idx + 1) + ' 天';
  return '周' + (WEEK_LABELS[idx] ?? '');
});

/** 重点部位的中文展示 */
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

const focusText = computed(() => props.day.focusParts.map((p) => PART_LABELS[p] ?? p).join('/'));

/** 展开/收起某个动作的要领 */
function toggleKeyPoints(index: number): void {
  expandedIndex.value = expandedIndex.value === index ? -1 : index;
}

/** 点「编辑」—— 把 dayId 一起抛出去，父页面才知道改的是哪一天 */
function emitEdit(ex: PlannedExercise): void {
  emit('edit-exercise', { dayId: props.day.dayId, exercise: ex });
}

/** 点「添加动作」 */
function emitAdd(): void {
  emit('add-exercise', { dayId: props.day.dayId });
}

/**
 * 解析动作要领
 *
 * ⚠️ 后端把要领数组用「；」拼成了字符串（keyPoints.join('；')），
 *    这里按分隔符拆开；已经是数组时也能兼容。
 */
function keyPointsOf(ex: PlannedExercise): string[] {
  const raw = ex.keyPoints;
  if (!raw) return [];
  return raw
    .split('；')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.day-card {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.day-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.day-title-wrap {
  display: flex;
  align-items: baseline;
  gap: $sp-2;
}

.day-week {
  font-size: $fs-lg;
  font-weight: 700;
  color: $brand;
}

.day-name {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
}

.day-focus {
  font-size: $fs-sm;
  color: $text-sub;
  padding: 4px 12px;
  border-radius: $r-sm;
  background: rgba(46, 125, 50, 0.08);
}

.day-note {
  font-size: $fs-xs;
}

.ex-list {
  display: flex;
  flex-direction: column;
  margin-top: $sp-2;
}

.ex-item {
  border-top: 1px solid $border;
  padding-top: $sp-3;
  margin-top: $sp-3;
}

.ex-item:first-child {
  border-top: none;
  padding-top: 0;
  margin-top: $sp-1;
}

.ex-row {
  display: flex;
  align-items: center;
  gap: $sp-3;
}

.ex-index {
  width: 40px;
  height: 40px;
  line-height: 40px;
  text-align: center;
  border-radius: 50%;
  background: rgba(46, 125, 50, 0.1);
  color: $brand;
  font-size: $fs-sm;
  font-weight: 600;
  flex-shrink: 0;
}

.ex-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ex-name {
  font-size: $fs-md;
  color: $text;
  font-weight: 500;
}

.ex-meta {
  font-size: $fs-xs;
  color: $text-sub;
}

.ex-weight {
  color: $brand;
}

.ex-arrow {
  font-size: $fs-md;
  color: $text-sub;
  transition: transform 0.2s ease;
}

.ex-arrow--open {
  transform: rotate(90deg);
}

/* ===== 编辑按钮 ===== */
.ex-edit {
  flex-shrink: 0;
  height: 48rpx;
  padding: 0 $sp-2;
  border-radius: $r-sm;
  border: 1px solid $border;
  background: $bg;
  display: flex;
  align-items: center;
}

.ex-edit-text {
  font-size: $fs-xs;
  color: $brand;
}

.key-points {
  margin-top: $sp-2;
  padding: $sp-3;
  background: $bg;
  border-radius: $r-sm;
  display: flex;
  flex-direction: column;
  gap: $sp-1;
}

.key-point {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.5;
}

.key-point--empty {
  font-style: italic;
}

.ex-empty {
  font-size: $fs-sm;
  padding: $sp-4 0;
  text-align: center;
}

/* ===== 添加动作 ===== */
.add-btn {
  margin-top: $sp-3;
  height: 72rpx;
  border-radius: $r-sm;
  border: 1px dashed $brand;
  display: flex;
  align-items: center;
  justify-content: center;
}

.add-btn-text {
  font-size: $fs-sm;
  color: $brand;
}
</style>
