<script setup lang="ts">
import { onLaunch, onShow, onHide } from '@dcloudio/uni-app';
import { ensureLogin } from '@/utils/auth';

/**
 * App 生命周期
 *
 * ⚠️ 不用 console.log —— ESLint 规则 5 禁止它（用 pino 之类的结构化日志）。
 */
onLaunch(() => {
  // 微信小程序：wx.login → code → 换 token
  // ⚠️ 不能 await —— onLaunch 里 await 会阻塞首屏渲染。
  //    token 拿不到也不影响单用户模式（后端会落到默认用户）。
  void ensureLogin();
});

onShow(() => {
  // TODO: 刷新数据
});

onHide(() => {
  // TODO: 持久化临时状态
});
</script>

<style></style>
