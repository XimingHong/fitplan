<template>
  <view class="page">
    <!-- ===== 标题栏 ===== -->
    <view class="row-between page-head">
      <text class="page-title">运动损伤</text>
      <view class="add-btn" @tap="openAdd">
        <text class="add-btn-text">+ 添加</text>
      </view>
    </view>

    <!-- ===== 免责提示（后端原文，折叠展示）===== -->
    <view v-if="disclaimer" class="card disclaimer">
      <view class="disclaimer-head" @tap="disclaimerOpen = !disclaimerOpen">
        <text class="disclaimer-title">⚠️ 免责提示</text>
        <text class="disclaimer-arrow" :class="{ 'disclaimer-arrow--open': disclaimerOpen }">
          ▸
        </text>
      </view>
      <text v-if="disclaimerOpen" class="disclaimer-text">{{ disclaimer }}</text>
      <view v-else class="disclaimer-more text-sub">点击查看完整说明</view>
    </view>

    <!-- ===== 列表 ===== -->
    <view v-if="loading" class="card empty">
      <text class="empty-desc text-sub">正在加载…</text>
    </view>

    <view v-else-if="conditions.length === 0" class="card empty">
      <text class="empty-title">还没有记录运动损伤</text>
      <text class="empty-desc text-sub">
        记录你需要注意的部位，生成训练计划时会自动避开相关动作。
      </text>
      <button class="btn-primary empty-btn" @tap="openAdd">添加损伤</button>
    </view>

    <view v-else class="list">
      <view v-for="cond in conditions" :key="cond.id" class="card cond-card">
        <!-- 头部：名称 + 严重程度 + 删除 -->
        <view class="cond-head">
          <text class="cond-label" @tap="openEdit(cond.id)">{{ cond.label }}</text>
          <text class="sev-badge" :class="severityClass(cond.severity)">
            {{ cond.severityLabel }}
          </text>
          <view class="remove-btn" @tap.stop="confirmRemove(cond)">
            <text class="remove-btn-text">×</text>
          </view>
        </view>

        <!-- 用户自述 -->
        <text v-if="cond.description" class="cond-desc">{{ cond.description }}</text>

        <!-- 训练建议（折叠） -->
        <view class="section-row" @tap="toggleSection(cond.id, 'guidance')">
          <text
            class="section-arrow"
            :class="{ 'section-arrow--open': isExpanded(cond.id, 'guidance') }"
          >
            ▸
          </text>
          <text class="section-text">训练建议</text>
        </view>
        <text v-if="isExpanded(cond.id, 'guidance')" class="section-body">{{ cond.guidance }}</text>

        <!-- 替代方向（折叠） -->
        <view class="section-row" @tap="toggleSection(cond.id, 'alternatives')">
          <text
            class="section-arrow"
            :class="{ 'section-arrow--open': isExpanded(cond.id, 'alternatives') }"
          >
            ▸
          </text>
          <text class="section-text">替代方向</text>
        </view>
        <view v-if="isExpanded(cond.id, 'alternatives')" class="section-body">
          <text v-for="(alt, index) in cond.alternatives" :key="index" class="alt-item">
            · {{ alt }}
          </text>
          <text v-if="cond.alternatives.length === 0" class="alt-item alt-item--empty">暂无</text>
        </view>

        <!-- 避开的部位 / 动作（折叠，有内容才显示） -->
        <view v-if="hasAvoid(cond)" class="section-row" @tap="toggleSection(cond.id, 'avoid')">
          <text
            class="section-arrow"
            :class="{ 'section-arrow--open': isExpanded(cond.id, 'avoid') }"
          >
            ▸
          </text>
          <text class="section-text">需要避开的部位 / 动作</text>
        </view>
        <view v-if="hasAvoid(cond) && isExpanded(cond.id, 'avoid')" class="section-body">
          <text class="alt-item">部位：{{ partLabels(cond.avoidParts) }}</text>
          <text class="alt-item">动作：{{ patternLabels(cond.avoidPatterns) }}</text>
        </view>
      </view>
    </view>

    <!-- ===== 清空全部 ===== -->
    <button v-if="conditions.length > 0" class="btn-danger clear-btn" @tap="confirmClearAll">
      清空全部记录
    </button>

    <!-- ===== 隐私说明（后端原文，原样展示）===== -->
    <view v-if="privacyNote" class="card privacy">
      <text class="privacy-title">ℹ️ 隐私说明</text>
      <text class="privacy-text">{{ privacyNote }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { api, type ConditionSeverity, type ConditionView } from '@/api';

/**
 * 运动损伤列表页
 *
 * ⚠️ 这里的每一条都是**敏感个人信息（健康信息）**：
 *    免责声明与隐私说明一律原样展示后端返回的原文，不改写。
 *    「清空全部记录」必须二次确认 —— 这是隐私指引要求的删除入口。
 */

/** 训练部位 → 中文 */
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
};

/** 动作模式 → 中文 */
const PATTERN_LABELS: Record<string, string> = {
  squat: '深蹲',
  hinge: '髋铰链',
  horizontal_push: '水平推',
  horizontal_pull: '水平拉',
  vertical_push: '过头推',
  vertical_pull: '过头拉',
  isolation: '孤立',
  rotation: '旋转',
  carry: '负重行走',
};

// ===== 状态 =====

/** 损伤列表 */
const conditions = ref<ConditionView[]>([]);

/** 免责声明（后端原文） */
const disclaimer = ref('');

/** 隐私说明（后端原文） */
const privacyNote = ref('');

/** 免责提示是否展开 */
const disclaimerOpen = ref(false);

/** 正在加载 */
const loading = ref(true);

/** 展开的段落（key = `${id}:${section}`） */
const expandedKeys = ref<string[]>([]);

// ===== 派生数据 =====

/** 严重程度 → 样式类（轻=绿 / 中=橙 / 重=红） */
function severityClass(severity: ConditionSeverity): string {
  if (severity === 'severe') return 'sev-badge--severe';
  if (severity === 'moderate') return 'sev-badge--moderate';
  return 'sev-badge--mild';
}

/** 是否设置了要避开的部位 / 动作 */
function hasAvoid(cond: ConditionView): boolean {
  return cond.avoidParts.length > 0 || cond.avoidPatterns.length > 0;
}

/** 部位 key 列表 → 中文 */
function partLabels(keys: string[]): string {
  if (keys.length === 0) return '无';
  return keys.map((k) => PART_LABELS[k] ?? k).join('、');
}

/** 动作模式 key 列表 → 中文 */
function patternLabels(keys: string[]): string {
  if (keys.length === 0) return '无';
  return keys.map((k) => PATTERN_LABELS[k] ?? k).join('、');
}

/** 某段落是否展开 */
function isExpanded(id: number, section: string): boolean {
  return expandedKeys.value.includes(`${id}:${section}`);
}

/** 展开 / 收起某个段落 */
function toggleSection(id: number, section: string): void {
  const key = `${id}:${section}`;
  const idx = expandedKeys.value.indexOf(key);
  if (idx >= 0) expandedKeys.value.splice(idx, 1);
  else expandedKeys.value.push(key);
}

// ===== 数据加载 =====

/** 读取损伤列表 + 免责声明 + 隐私说明 */
async function loadConditions(): Promise<void> {
  loading.value = true;
  try {
    const res = await api.conditions.list();
    conditions.value = Array.isArray(res.conditions) ? res.conditions : [];
    disclaimer.value = res.disclaimer;
    privacyNote.value = res.privacyNote;
  } catch {
    // api 层已弹 toast —— 保留空列表
    conditions.value = [];
  } finally {
    loading.value = false;
  }
}

onLoad(() => {
  void loadConditions();
});

// ===== 交互 =====

/** 去新增页 */
function openAdd(): void {
  void uni.navigateTo({ url: '/pages/conditions/condition-edit' });
}

/** 去编辑页 */
function openEdit(id: number): void {
  void uni.navigateTo({ url: `/pages/conditions/condition-edit?id=${id}` });
}

/** 删除单条（二次确认） */
function confirmRemove(cond: ConditionView): void {
  void uni.showModal({
    title: '删除记录',
    content: `确定删除「${cond.label}」这条运动损伤记录吗？`,
    confirmText: '删除',
    cancelText: '取消',
    success: (res) => {
      if (!res.confirm) return;
      void removeCondition(cond.id);
    },
  });
}

/** 调用删除接口 */
async function removeCondition(id: number): Promise<void> {
  try {
    await api.conditions.remove(id);
    conditions.value = conditions.value.filter((c) => c.id !== id);
    expandedKeys.value = expandedKeys.value.filter((k) => !k.startsWith(`${id}:`));
    void uni.showToast({ title: '已删除', icon: 'success' });
  } catch {
    // api 层已弹 toast
  }
}

/** 清空全部记录（⚠️ 必须二次确认） */
function confirmClearAll(): void {
  void uni.showModal({
    title: '清空全部记录',
    content: '确定要删除全部运动损伤记录吗？删除后无法恢复，相关训练避让规则也会一起失效。',
    confirmText: '清空',
    cancelText: '取消',
    success: (res) => {
      if (!res.confirm) return;
      void clearAll();
    },
  });
}

/** 调用清空接口 */
async function clearAll(): Promise<void> {
  try {
    const res = await api.conditions.clearAll();
    conditions.value = [];
    expandedKeys.value = [];
    void uni.showToast({ title: `已清空 ${res.deleted} 条记录`, icon: 'success' });
  } catch {
    // api 层已弹 toast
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

/* ===== 标题栏 ===== */
.page-head {
  padding: 0 $sp-1;
}

.page-title {
  font-size: $fs-xl;
  font-weight: 700;
  color: $text;
}

.add-btn {
  padding: 8rpx 24rpx;
  border-radius: 999rpx;
  background: rgba(46, 125, 50, 0.1);
}

.add-btn-text {
  font-size: $fs-sm;
  color: $brand;
  font-weight: 600;
}

/* ===== 免责提示 ===== */
.disclaimer {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
  background: rgba(245, 165, 36, 0.08);
}

.disclaimer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.disclaimer-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
}

.disclaimer-arrow {
  font-size: $fs-md;
  color: $text-sub;
  transition: transform 0.2s ease;
}

.disclaimer-arrow--open {
  transform: rotate(90deg);
}

.disclaimer-more {
  font-size: $fs-xs;
}

/* ⚠️ 免责声明原文 —— 原样展示，不改写 */
.disclaimer-text {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

/* ===== 列表 ===== */
.list {
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.cond-card {
  display: flex;
  flex-direction: column;
  gap: $sp-2;
}

.cond-head {
  display: flex;
  align-items: center;
  gap: $sp-2;
}

.cond-label {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
  flex: 1;
}

/* 严重程度：轻=绿 / 中=橙 / 重=红 */
.sev-badge {
  font-size: $fs-xs;
  padding: 2rpx 16rpx;
  border-radius: 999rpx;
}

.sev-badge--mild {
  color: $success;
  background: rgba(22, 163, 74, 0.12);
}

.sev-badge--moderate {
  color: $warning;
  background: rgba(245, 165, 36, 0.14);
}

.sev-badge--severe {
  color: $danger;
  background: rgba(229, 72, 77, 0.12);
}

.remove-btn {
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
  background: $bg;
  display: flex;
  align-items: center;
  justify-content: center;
}

.remove-btn-text {
  font-size: $fs-lg;
  color: $text-sub;
  line-height: 1;
}

.cond-desc {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.6;
  padding: $sp-2;
  border-radius: $r-sm;
  background: $bg;
}

/* ===== 折叠段落 ===== */
.section-row {
  display: flex;
  align-items: center;
  gap: $sp-2;
  padding-top: $sp-1;
}

.section-arrow {
  font-size: $fs-sm;
  color: $text-sub;
  transition: transform 0.2s ease;
}

.section-arrow--open {
  transform: rotate(90deg);
}

.section-text {
  font-size: $fs-sm;
  color: $text;
}

.section-body {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
  padding: $sp-2 $sp-3;
  border-radius: $r-sm;
  background: $bg;
  white-space: pre-wrap;
  word-break: break-word;
}

.alt-item {
  display: block;
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
}

.alt-item--empty {
  font-style: italic;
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
  width: 60%;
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
}

.btn-primary::after {
  border: none;
}

.btn-danger {
  background: $card;
  color: $danger;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  border: 1px solid rgba(229, 72, 77, 0.35);
}

.btn-danger::after {
  border: none;
}

.clear-btn {
  width: 100%;
}
</style>
