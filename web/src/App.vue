<script setup lang="ts">
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app';

/**
 * App 生命周期
 *
 * ⚠️ 不用 console.log —— ESLint 规则 5 禁止它（用 pino 之类的结构化日志）。
 *    这里 App 生命周期里还没有可用的 logger 实例，先留空钩子。
 */
onLaunch(() => {
  // TODO: 初始化日志、读取本地缓存的档案
});

onShow(() => {
  // TODO: 刷新数据
});

onHide(() => {
  // TODO: 持久化临时状态
});
</script>

<style></style>
