<template>
  <!-- 绝对定位的遮罩层（uni.showModal 不支持富文本/长文，所以自己做） -->
  <view v-if="props.visible" class="modal-mask">
    <view class="modal-card" @tap.stop="noop">
      <text class="modal-title">{{ props.title }}</text>

      <!-- ⚠️ 正文原样展示，不改写、不截断 -->
      <scroll-view class="modal-body" scroll-y>
        <text class="modal-content">{{ props.content }}</text>
      </scroll-view>

      <view class="modal-actions">
        <button class="btn-ghost" @tap="onCancel">暂不使用</button>
        <button class="btn-primary" @tap="onConfirm">我已阅读</button>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 免责声明弹窗
 *
 * ⚠️ 内容**原样展示**后端返回的免责声明 —— 不改写、不截断、不摘要。
 *    措辞是产品/合规的一部分，前端无权"优化"。
 */

const props = withDefaults(
  defineProps<{
    /** 是否显示 */
    visible: boolean;
    /** 标题 */
    title?: string;
    /** 正文（后端返回的免责声明原文） */
    content: string;
  }>(),
  {
    title: '免责声明',
  },
);

const emit = defineEmits<{
  /** 用户点了"我已阅读" */
  confirm: [];
  /** 用户点了"暂不使用" */
  cancel: [];
}>();

/** 阻止卡片内的点击冒泡到遮罩层 */
function noop(): void {
  // 遮罩层点击不关闭 —— 只能通过按钮明确表态
}

/** 关闭（暂不使用） */
function onCancel(): void {
  emit('cancel');
}

/** 确认（我已阅读） */
function onConfirm(): void {
  emit('confirm');
}
</script>

<style lang="scss" scoped>
@import '@/styles/tokens.scss';

/* ===== 遮罩 ===== */
.modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 999;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: $sp-5 $sp-4;
}

/* ===== 卡片 ===== */
.modal-card {
  width: 100%;
  max-width: 620rpx;
  background: $card;
  border-radius: $r-lg;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  padding: $sp-5 $sp-4 $sp-4;
  display: flex;
  flex-direction: column;
  gap: $sp-3;
}

.modal-title {
  font-size: $fs-lg;
  font-weight: 700;
  color: $text;
}

/* ===== 正文 ===== */
.modal-body {
  height: 440rpx;
  width: 100%;
}

.modal-content {
  font-size: $fs-sm;
  color: $text-sub;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

/* ===== 底部按钮 ===== */
.modal-actions {
  display: flex;
  gap: $sp-3;
}

.btn-ghost {
  flex: 1;
  background: $bg;
  color: $text-sub;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  margin: 0;
}

.btn-ghost::after {
  border: none;
}

.btn-primary {
  flex: 1;
  background: $accent;
  color: #ffffff;
  font-size: $fs-md;
  border-radius: $r-sm;
  line-height: 2.4;
  margin: 0;
}

.btn-primary::after {
  border: none;
}
</style>
