<template>
  <view class="page">
    <!-- ===== 顶部：标题 + 换一批 ===== -->
    <view class="header">
      <text class="section-title">今日建议</text>
      <view class="refresh-btn" @click="onRefresh">
        <text class="refresh-text">换一批</text>
      </view>
    </view>

    <!-- ===== 加载中 ===== -->
    <view v-if="loading" class="empty">
      <text class="empty-text">正在生成建议…</text>
    </view>

    <!-- ===== 加载失败 ===== -->
    <view v-else-if="error" class="empty">
      <text class="empty-icon">😕</text>
      <text class="empty-text">建议加载失败</text>
      <view class="retry-btn" @click="onRefresh"><text class="retry-text">重试</text></view>
    </view>

    <!-- ===== 正常内容 ===== -->
    <template v-else-if="advice">
      <!-- headline -->
      <view class="card headline-card">
        <view class="row headline-row">
          <text class="headline">{{ advice.headline }}</text>
          <!-- 来源角标：cached 不显示（缓存的是之前的结果） -->
          <text v-if="advice.source === 'llm'" class="badge badge-llm">AI 生成</text>
          <text v-else-if="advice.source === 'local_rule'" class="badge badge-rule">规则建议</text>
        </view>
      </view>

      <!-- 建议列表 -->
      <view v-if="advice.suggestions.length === 0" class="empty">
        <text class="empty-icon">👍</text>
        <text class="empty-text">今天没有需要调整的地方</text>
        <text class="empty-sub">保持当前饮食节奏</text>
      </view>

      <view v-for="(s, i) in advice.suggestions" :key="i">
        <AdviceCard :suggestion="s" :index="i" />
      </view>

      <!-- 今日缺口 -->
      <view class="card gap-card">
        <text class="gap-title">今日缺口</text>

        <view class="gap-row">
          <view class="gap-item">
            <text class="gap-label">热量</text>
            <text class="gap-value num" :class="gapClass(advice.gaps.kcal)">
              {{ signed(advice.gaps.kcal) }}
            </text>
            <text class="gap-unit">kcal</text>
          </view>
          <view class="gap-item">
            <text class="gap-label">蛋白</text>
            <text class="gap-value num" :class="gapClass(advice.gaps.proteinG)">
              {{ signed(advice.gaps.proteinG, 1) }}
            </text>
            <text class="gap-unit">g</text>
          </view>
        </view>

        <view class="gap-row">
          <view class="gap-item">
            <text class="gap-label">碳水</text>
            <text class="gap-value num" :class="gapClass(advice.gaps.carbsG)">
              {{ signed(advice.gaps.carbsG, 1) }}
            </text>
            <text class="gap-unit">g</text>
          </view>
          <view class="gap-item">
            <text class="gap-label">脂肪</text>
            <text class="gap-value num" :class="gapClass(advice.gaps.fatG)">
              {{ signed(advice.gaps.fatG, 1) }}
            </text>
            <text class="gap-unit">g</text>
          </view>
        </view>

        <!-- 缺口可视化条 -->
        <view class="gap-bars">
          <view class="gap-bar-row">
            <text class="gap-bar-label">热量</text>
            <view class="gap-bar-track">
              <!-- ⚠️ style 必须绑字符串（微信小程序不支持对象形式的 :style） -->
              <view class="gap-bar-fill" :style="`width:${gapBarWidth(advice.gaps.kcal)}`"></view>
            </view>
          </view>
          <view class="gap-bar-row">
            <text class="gap-bar-label">蛋白</text>
            <view class="gap-bar-track">
              <view
                class="gap-bar-fill"
                :style="`width:${gapBarWidthProtein(advice.gaps.proteinG)}`"
              ></view>
            </view>
          </view>
        </view>

        <!-- 摘要 -->
        <view v-if="advice.summary" class="summary-box">
          <text class="summary-text">{{ advice.summary }}</text>
        </view>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { api, type AdviceResult } from '@/api';
import AdviceCard from '@/components/AdviceCard.vue';

/**
 * 建议页 —— 今日饮食建议 + 缺口可视化
 *
 * ⚠️ `source === 'cached'` 时**不显示**「AI 生成」角标 ——
 *    缓存的是之前生成的结果，不是本次现生成的。
 */

const advice = ref<AdviceResult | null>(null);
const loading = ref(false);
const error = ref(false);

const GAP_REF = { kcal: 2000, proteinG: 120, carbsG: 250, fatG: 70 };

/** 加载今日建议 */
async function loadAdvice(): Promise<void> {
  loading.value = true;
  error.value = false;
  try {
    advice.value = await api.advice.today();
  } catch {
    error.value = true;
    advice.value = null;
  } finally {
    loading.value = false;
  }
}

/** 换一批（重新生成） */
async function onRefresh(): Promise<void> {
  loading.value = true;
  error.value = false;
  try {
    advice.value = await api.advice.refresh();
    if (advice.value) void uni.showToast({ title: '已更新建议', icon: 'none' });
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}

/** 带符号数值，digits 控制小数位 */
function signed(v: number, digits = 0): string {
  const factor = 10 ** digits;
  const r = Math.round(v * factor) / factor;
  const text = Number.isInteger(r) ? String(r) : r.toFixed(digits);
  return r > 0 ? `+${text}` : text;
}

/** 缺口配色：负数（还差）用 warning */
function gapClass(v: number): string {
  if (v < 0) return 'gap-neg';
  if (v > 0) return 'gap-pos';
  return 'gap-zero';
}

/** 缺口条宽度（按参考值归一化） */
function gapBarWidth(v: number): string {
  const ref = GAP_REF.kcal;
  const pct = Math.min(100, (Math.abs(v) / ref) * 100);
  return `${pct.toFixed(1)}%`;
}

/** 蛋白缺口条宽度 */
function gapBarWidthProtein(v: number): string {
  const pct = Math.min(100, (Math.abs(v) / GAP_REF.proteinG) * 100);
  return `${pct.toFixed(1)}%`;
}

// tabBar 页面：返回时刷新
onShow(() => {
  void loadAdvice();
});
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

.page {
  min-height: 100vh;
  background: $bg;
  padding: $sp-4;
}

/* ===== 顶部 ===== */
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $sp-3;
}

.refresh-btn {
  padding: $sp-1 $sp-3;
  border-radius: 999px;
  border: 1px solid $border;
  background: $card;
}

.refresh-text {
  font-size: $fs-sm;
  color: $brand;
}

/* ===== headline ===== */
.headline-card {
  margin-bottom: $sp-3;
}

.headline-row {
  align-items: flex-start;
  flex-wrap: wrap;
}

.headline {
  font-size: $fs-lg;
  font-weight: 600;
  color: $text;
  flex: 1;
  min-width: 0;
  margin-right: $sp-2;
}

.badge {
  font-size: $fs-xs;
  padding: 2px 10px;
  border-radius: $r-sm;
  flex-shrink: 0;
}

.badge-llm {
  color: $info;
  background: rgba(59, 130, 246, 0.12);
}

.badge-rule {
  color: $text-sub;
  background: $bg;
}

/* ===== 缺口 ===== */
.gap-card {
  margin-top: $sp-2;
}

.gap-title {
  font-size: $fs-md;
  font-weight: 600;
  color: $text;
  margin-bottom: $sp-3;
}

.gap-row {
  display: flex;
  margin-bottom: $sp-2;
}

.gap-item {
  flex: 1;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
}

.gap-label {
  font-size: $fs-sm;
  color: $text-sub;
  margin-right: $sp-2;
}

.gap-value {
  font-size: $fs-lg;
  font-weight: 600;
}

.gap-value.gap-neg {
  color: $warning;
}

.gap-value.gap-pos {
  color: $danger;
}

.gap-value.gap-zero {
  color: $success;
}

.gap-unit {
  font-size: $fs-xs;
  color: $text-sub;
  margin-left: 4rpx;
}

/* 缺口条 */
.gap-bars {
  margin-top: $sp-3;
}

.gap-bar-row {
  display: flex;
  align-items: center;
  margin-bottom: $sp-2;
}

.gap-bar-label {
  width: 80rpx;
  font-size: $fs-xs;
  color: $text-sub;
}

.gap-bar-track {
  flex: 1;
  height: 12rpx;
  background: $bg;
  border-radius: 999px;
  overflow: hidden;
}

.gap-bar-fill {
  height: 100%;
  background: $warning;
  border-radius: 999px;
}

/* 摘要 */
.summary-box {
  margin-top: $sp-3;
  padding-top: $sp-3;
  border-top: 1px solid $border;
}

.summary-text {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.6;
}

/* ===== 空状态 ===== */
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 0;
}

.empty-icon {
  font-size: 64rpx;
  margin-bottom: $sp-3;
}

.empty-text {
  font-size: $fs-md;
  color: $text-sub;
}

.empty-sub {
  font-size: $fs-sm;
  color: $text-sub;
  margin-top: $sp-1;
}

.retry-btn {
  margin-top: $sp-3;
  padding: $sp-1 $sp-4;
  border-radius: 999px;
  background: $brand;
}

.retry-text {
  font-size: $fs-sm;
  color: #fff;
}
</style>
