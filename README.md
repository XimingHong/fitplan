# FitPlan

个人健身饮食记录 App。根据身高体重生成**训练计划 + 饮食计划**，**拍照识别食物**记录热量，并根据当天饮食给出**建议**。

一套代码编译出 **H5 网页版** 和 **微信小程序**。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | uni-app + Vue 3 + TypeScript + Pinia（canvas 自绘图表，不引入图表库） |
| 后端 | Fastify 5 + better-sqlite3 + sharp |
| 计算引擎 | `shared/` 纯 TS，前后端共享，零运行时依赖 |
| 数据 | SQLite（22 表）+ 中国食物成分表第 6 版（1635 条）+ 复合菜配方 49 道 + 动作库 100 个 |

## 目录结构

```
fitplan/
├── shared/          # 前后端共享的纯 TS 计算引擎（BMI/BMR/TDEE/宏量配平/训练编排/配餐/名称匹配）
├── server/          # Fastify 后端
│   ├── src/db/      # schema.sql + 迁移 + 种子导入脚本
│   ├── src/routes/  # API 路由
│   ├── src/service/ # 业务逻辑
│   ├── src/repository/  # SQL（每个查询方法首参必须是 userId）
│   └── src/providers/   # LLM / Vision provider
├── web/             # uni-app 前端
├── scripts/         # check-seed.ts（种子验收）、e2e.ts（端到端）、analyze-nutrition.ts
└── docs/            # frontend-spec.md、training-algorithm.md
```

---

## 快速开始

### 1. 安装依赖

```bash
npm install
npm run db:migrate      # 建表（幂等）
npm run db:seed         # 导入食物库/配方/别名/动作库（幂等，约 2 分钟，首次会下载 CFCT）
```

首次 `db:seed` 会从 GitHub 下载中国食物成分表的 62 个分类文件并缓存到 `data/cfct-cache/`，之后离线可用。

### 2. 配置环境变量

```bash
cp .env.example .env
```

| 变量 | 必需 | 说明 |
|---|---|---|
| `LLM_API_KEY` | 否 | MiniMax key。**只有 H5 版写建议时需要**（小程序走规则引擎，不需要） |
| `LLM_BASE_URL` | 否 | 默认 `https://api.minimaxi.com/anthropic`（注意鉴权头是 `x-api-key`） |
| `LLM_MODEL` | 否 | 默认 `MiniMax-M3` |
| `VISION_API_KEY` | **拍照识别必需** | 阿里云百炼 key |
| `VISION_MODEL` | 否 | 默认 `qwen3.8-flash`（⚠️ `qwen3-vl-flash` 已于 2026-10-10 下线） |
| `ADVICE_SOURCE` | 否 | `llm`（H5）/ `rule`（小程序，无 LLM 调用，合规友好） |
| `DATA_DIR` | 否 | 默认 `./data` |
| `PORT` | 否 | 默认 `3000` |

### 3. 开发

```bash
npm run dev:server      # 后端 :3000
npm run dev:web         # H5 :5173（vite proxy 转发 /api → :3000）
npm run dev:web -- -p mp-weixin   # 微信小程序（用微信开发者工具打开 web/dist/dev/mp-weixin）
```

### 4. 构建

```bash
npm run build:server    # tsup → server/dist
npm run build:web       # uni build → web/dist/build/h5
cd web && npx uni build -p mp-weixin   # → web/dist/build/mp-weixin
```

### 5. 质量门禁

```bash
npm run verify          # lint + typecheck + test(504) + build
npm run test:coverage   # 覆盖率（shared ≥90% 行/函数，≥80% 分支）
node scripts/check-seed.ts    # 种子数据验收（food 1635 行、无死链、分类分布）
node scripts/e2e.ts          # 端到端（17 项，含越权隔离、SVG 拒绝、缓存命中）
```

---

## 核心设计

### 数字只有一个来源

所有热量/蛋白/碳水/脂肪**全部由 `shared/calc` 计算**，LLM 只负责写文案。
LLM 返回的数字会被本地算出的值**覆盖**；候选表里找不到的建议**整条丢弃**。

`ADVICE_SOURCE=rule` 时（小程序版）**完全不调 LLM** —— 规则引擎生成的建议数字天然正确，且不含 AI 生成内容，合规友好。

### 多用户隔离

- 业务表带 `user_id`，子表靠 **JOIN 父表链**拿归属（3NF，不冗余用户列）
- 所有 repository 查询方法**第一个参数必须是 `userId`**（ESLint 自定义规则 `fitplan/require-user-id-first-param` 强制）
- `x-user-id` 头**仅开发环境生效**，生产环境忽略（否则任何人可越权读取）

### 上传安全

8 道防线：大小限制 → magic bytes → 白名单（**显式拒绝 SVG**）→ sharp 实际解码 →
`limitInputPixels` 防解压炸弹 → 服务端生成文件名 → 目录隔离 → 不回显原名。

### 食物库

- 主体来自《中国食物成分表》第 6 版（1635 条，含可食部分比例）
- 复合菜（红烧肉/宫保鸡丁…）用**配方比例**算出成品营养
- 别名 338 条 + 拼音首字母别名，名称匹配四级打分（exact/alias/contains/fuzzy）

---

## 微信小程序

个人主体即可上架（不需要营业执照、不需要微信认证）——因为小程序版**不使用 AI 生成文本**。

上架前需要：
1. 小程序备案（7–20 工作日）
2. 域名 ICP 备案 + HTTPS 证书
3. 微信后台配置 **request 与 uploadFile 两张独立白名单**

开发期在微信开发者工具勾选「不校验合法域名」即可直连 `http://localhost:3000`。

---

## 常见问题

**Q: `npm run db:seed` 下载失败？**
CFCT 源在 GitHub，国内网络可能不稳。脚本带 6 次重试，且已下载的会缓存到 `data/cfct-cache/`，重跑即可续传。

**Q: 建议里出现「加 200g 鱼露」这种奇怪食物？**
候选选择有**现实性约束**：常见食物白名单优先、调味品/浓缩品排除。相关规则见 `server/src/service/adviceService.ts`。

**Q: 识别不准？**
识别结果每一项都可编辑，且标注了「估算」。库内命中（`estimated=false`）时用的是权威营养值，未命中才用模型的估计值。
