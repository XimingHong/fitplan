# FitPlan 前端开发规格（M4）

所有页面/组件都必须遵守这份规格。**不要修改本文件以外的基础设施文件**（`api/`、`stores/`、`utils/`、`config/`、`styles/`）。

## 技术栈与约定

- uni-app + Vue 3 `<script setup lang="ts">` + TypeScript strict
- 样式用 `rpx` 单位；颜色/间距从 `@/styles/tokens.scss` 引入（用 `@import`）
- 数字用 `.num` class（tabular-nums）
- ⚠️ **不要用 `console.log`**（ESLint 禁）
- ⚠️ **不要用 `any`**（ESLint 禁）
- ⚠️ `onLoad`/`onShow` 等 uni 生命周期从 `@dcloudio/uni-app` 导入
- 条件编译用注释块：
  ```vue
  <!-- #ifdef MP-WEIXIN -->
  wx.someApi()
  <!-- #endif -->
  ```
- 图片用 `<image mode="aspectFill">`；小程序端 `<image>` 需要显式宽高

## 可用的基础设施（直接用，不要重写）

### `@/api` —— 类型化 API
```ts
import { api, type ProfileView, type Targets, type ProfileInput,
         type TrainingPlanView, type PlannedDay, type FoodItem, type FoodSearchResult,
         type MealView, type MealListResult, type MealItemView, type DailySummary,
         type RecognizedItem, type RecognizePhotoResult, type AdviceResult,
         type AdviceSuggestion, type WeightPoint, type HealthInfo, type FoodUnit } from '@/api';

await api.profile.get();        // ProfileView
await api.profile.save(input);  // ProfileInput
await api.plan.targets();
await api.plan.training();      // TrainingPlanView | null
await api.plan.generate({ trainingFreq, equipment, focus, regenerate });
await api.plan.diet();
await api.foods.search(q, limit?);   // FoodSearchResult
await api.foods.detail(id);          // FoodItem & { units: FoodUnit[] }
await api.foods.recent(limit?);
await api.meals.list(date);       // MealListResult
await api.meals.summary(date);    // DailySummary
await api.meals.create({...});    // { id }
await api.meals.remove(id);
await api.recognize.photo(filePath); // RecognizePhotoResult
await api.recognize.text(text);    // { items, model }
await api.advice.today(isTrainingDay?);   // AdviceResult
await api.advice.refresh(isTrainingDay?);
await api.weight.list(from?, to?);       // { items: WeightPoint[] }
await api.weight.record({ weightKg, date? });
await api.weight.remove(date);
await api.health();
```
请求失败会自动弹 toast（`api/request.ts` 里已处理），业务代码不用自己 catch 弹窗。

### `@/stores/profile`
```ts
import { useProfileStore } from '@/stores/profile';
const store = useProfileStore();
store.profile      // Profile | null
store.targets      // Targets | null
store.hasProfile   // boolean
store.targetKcal   // number
await store.load()
await store.save(input)
await store.refreshTargets()
```

### `@/utils/media`
```ts
import { pickImage, takePhoto } from '@/utils/media';
const picked = await takePhoto();       // { path, name, size } | null
const any = await pickImage();         // 可选相机/相册
```

### `@/utils/date`
```ts
import { today, toDateString, parseDate, shiftDate, displayDate, relativeDate } from '@/utils/date';
```

### `@/styles/tokens.scss`
提供 `$brand $accent $bg $card $text $text-sub $border $protein $carb $fat $success $warning $danger $info`、间距 `$sp-1..$sp-6`、圆角 `$r-sm $r-md $r-lg`、阴影 `$shadow`、字号 `$fs-xs..$fs-2xl`。
另外有 `.card` `.row` `.row-between` `.col` `.text-sub` `.section-title` `.num` 通用类。

## 页面清单（8 个）

| 路径 | tabBar | 说明 |
|---|---|---|
| `pages/index/index` | 首页 | 今日热量环 + 宏量条 + 今日训练卡片 + 快速录入按钮 |
| `pages/plan/plan` | 计划 | 分段切换：训练计划 / 饮食计划 |
| `pages/record/record` | 记录 | 餐次时间线 + 底部汇总条 + 两个录入入口 |
| `pages/advice/advice` | 建议 | 今日建议卡片 + 缺口可视化 |
| `pages/profile/profile` | 我的 | 档案设置 + 体重趋势折线 + 配置自检 |
| `pages/workout/workout` | — | 训练页：逐组录入 |
| `pages/recognize/recognize` | — | 识别结果确认页 |
| `pages/food-search/food-search` | — | 手动搜索 + 份量选择 |

## 关键交互约定

1. **识别结果页**：接收上一步传来的 items（通过 `uni.setStorageSync('pending_items', ...)` 或页面参数），显示每个条目的菜名（可点改）、克数（可改）、估算角标；合计 kcal/蛋白；底部"保存到 [早/午/晚/加餐]"。
2. **餐次保存后**：回到记录页并刷新。
3. **训练页**：从训练计划进入，逐个动作显示"上次重量×次数"，逐组输入重量和次数，结束训练时提交。
4. **档案页**：修改体重后要调 `api.weight.record()`（**不要**用 `api.profile.save()` 改体重 —— 后端规定体重只能走 weight 接口）。
5. **所有 tabBar 页面**：`onShow` 时刷新数据（因为可能在别的页改了数据）。

## 组件清单（放 `web/src/components/`）

| 组件 | props | 说明 |
|---|---|---|
| `CalorieRing.vue` | `value: number`, `target: number`, `size?: number` | canvas 自绘热量环（**不要用 uCharts**），环心显示已摄入/目标 |
| `MacroBars.vue` | `protein: number`, `carb: number`, `fat: number`, `targets: {proteinG,carbsG,fatG}` | 三条宏量进度条 |
| `WeightChart.vue` | `points: WeightPoint[]`, `targetWeight?: number` | canvas 自绘折线（不引入图表库），有目标体重虚线 |
| `PlanDayCard.vue` | `day: PlannedDay` | 训练日卡片：动作列表 + 组次 + 要领可展开 |
| `AdviceCard.vue` | `suggestion: AdviceSuggestion`, `index: number` | 单条建议卡片（type 决定颜色/图标） |
| `MealItemRow.vue` | `item: MealItemView`, `editable?: boolean` | 餐次条目行（克数可点改） |

## canvas 自绘注意

- 用 `uni.createCanvasContext(canvasId, this)`（Vue3 里 `getCurrentInstance()`）
- canvas 尺寸用 `uni.getSystemInfoSync().windowWidth` + `uni.upx2px()` 计算，**不要写死 rpx**
- 小程序端 canvas 是最高层级，会盖住 `view`/`text` —— 图表内不要放可交互元素
