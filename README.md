# FitPlan

个人健身饮食记录 App。根据身高体重生成**训练计划 + 饮食计划**，**手动录入饮食**记录热量，并根据当天饮食给出**建议**。

一套代码编译出 **H5 网页版** 和 **微信小程序**。

---

## 技术栈

| 层       | 选型                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------ |
| 前端     | uni-app + Vue 3 + TypeScript + Pinia（canvas 自绘图表，不引入图表库）                                  |
| 后端     | Fastify 5 + better-sqlite3                                                                             |
| 计算引擎 | `shared/` 纯 TS，前后端共享，零运行时依赖                                                              |
| 数据     | SQLite（22 表）+ 中国食物成分表第 6 版（1635 条）+ 复合菜配方 49 道 + 动作库 100 个 + 份量单位 2180 条 |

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

| 变量            | 必需 | 说明                                                                  |
| --------------- | ---- | --------------------------------------------------------------------- |
| `LLM_API_KEY`   | 否   | MiniMax key。**只有 H5 版写建议时需要**（小程序走规则引擎，不需要）   |
| `LLM_BASE_URL`  | 否   | 默认 `https://api.minimaxi.com/anthropic`（注意鉴权头是 `x-api-key`） |
| `LLM_MODEL`     | 否   | 默认 `MiniMax-M3`                                                     |
| `ADVICE_SOURCE` | 否   | `llm`（H5）/ `rule`（小程序，无 LLM 调用，合规友好）                  |
| `DATA_DIR`      | 否   | 默认 `./data`                                                         |
| `PORT`          | 否   | 默认 `3000`                                                           |

> 本地开发用 `dotenv` 读 `.env`（`server/src/index.ts` 顶部 `import 'dotenv/config'`）。
> `.env` 已在 `.gitignore` 里，**不会被提交**。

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

### 5. Docker 部署（推荐）

镜像里同时装了 API 和 H5 静态页，**单容器**搞定：

```bash
docker compose up -d --build              # 构建并启动（:3000）
docker compose exec fitplan node server/dist/db/seed/run.js   # 灌食物库（离线，约 10 秒）
open http://localhost:3000
```

数据持久化在 named volume `fitplan_fitplan-data`，重启不丢。

**镜像特点**：

- **自举建表** —— 服务启动时自动建好 22 张表，不需要单独跑迁移
- **离线灌库** —— 1.1MB 的 CFCT 全量数据烘进了镜像，`db:seed` 不需要联网
- **非 root 运行** —— 镜像里用 `node` 用户
- **自带健康检查** —— `HEALTHCHECK` 打 `/api/health`

**国内网络注意**（实测踩过的坑）：

- `Dockerfile` 里 npm 用 `registry.npmmirror.com` + 5 次重试（直连 npmjs 偶发 ECONNRESET）
- **不装编译工具链** —— better-sqlite3 v13 在 linux-arm64/glibc 有官方预编译包（7 秒装好），
  而 `deb.debian.org` 在国内常常超时，装工具链会让构建多花十几分钟还可能失败
- 基础镜像拉不下来时，用镜像站拉取后打本地标签：
  ```bash
  docker pull docker.m.daocloud.io/library/node:24-bookworm-slim
  docker tag docker.m.daocloud.io/library/node:24-bookworm-slim node:24-bookworm-slim
  docker build --pull=false -t fitplan:local .
  ```

**建议来源**（`.env` 或 compose 环境变量）：

```bash
ADVICE_SOURCE=rule   # 规则引擎：不调 LLM、不花钱、离线可用
ADVICE_SOURCE=llm    # LLM 写文案；LLM 挂了会自动降级回 rule
```

### 6. 小程序：跑在微信开发者工具里

```bash
bash scripts/build-mp.sh       # 构建 + 自动探测局域网 IP + 打开开发者工具（真机调试用这个）
bash scripts/check-mp.sh       # 只做产物验收（9 项，不需要 GUI）
```

> ⚠️ **真机调试必须用 `build-mp.sh`**，它会把 API 地址设成电脑的局域网 IP。
> 默认的 `http://127.0.0.1:3000` 只在**开发者工具的模拟器**里有效（模拟器跑在电脑上）；
> 真机上 `127.0.0.1` 指的是**手机自己**，会报"网络连接有问题"。

> ⚠️ **导入的项目目录必须是 `web/dist/build/mp-weixin`**（那里才有 app.json）。
> 误导入仓库根目录会报 `app.json: app.json is not found in the project root directory`。

**首次使用需要你做两件事**（都是一次性的）：

1. **扫码登录** —— 开发者工具右上角，用你的微信扫一下
2. **开启服务端口** —— 工具 → 设置 → 安全设置 → 「服务端口」→ 开启
   （开启后 `scripts/open-mp.sh` 才能自动打开项目；不开也能手动「导入项目」）

**模拟器里请求失败时**：详情 → 本地设置 → 勾选
「不校验合法域名、web-view 业务域名、TLS 版本以及 HTTPS 证书」。

**后端要跑着**：`docker compose up -d`（小程序默认连 `http://127.0.0.1:3000`）。

> ⚠️ **小程序的 API base 必须是完整域名** —— `wx.request` 不接受相对 URL。
> 所以小程序构建时走条件编译，把默认值设成 `http://127.0.0.1:3000`
> （`web/src/config/index.ts` 里的 `#ifdef MP-WEIXIN`）。
> 真机预览/发布时改成已备案的 HTTPS 域名。

### 7. 质量门禁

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

### 运动损伤避让与隐私

用户可以设置**锻炼偏好**和**自定义运动损伤/功能损伤**，训练计划会自动避让并给替代方案。

**隐私设计（这条是硬约束）**：

- 运动损伤属**敏感个人信息（健康信息）** → 只存本地 SQLite，**绝不进 LLM 的输入**，绝不进日志
- 带损伤的建议一律由**本地规则引擎**生成（`ADVICE_SOURCE=rule`）
- 锻炼偏好不是敏感信息，可以进 LLM
- 提供**逐项删除 + 一键清空**入口（`DELETE /api/conditions`）
- 免责文案由后端统一返回，前端原样展示；措辞刻意避开「诊断/治疗/疗效」（那是医疗器械的监管范畴）

**免责**：训练建议只做保守筛选，不构成医疗建议、诊断或康复方案，也不能替代医生或康复师的专业评估。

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
3. 微信后台配置 **request 白名单**（不再需要 uploadFile —— 没有文件上传了）

开发期在微信开发者工具勾选「不校验合法域名」即可直连 `http://localhost:3000`。

---

## 常见问题

**Q: `npm run db:seed` 下载失败？**
CFCT 源在 GitHub，国内网络可能不稳。脚本带 6 次重试，且已下载的会缓存到 `data/cfct-cache/`，重跑即可续传。

**Q: 建议里出现「加 200g 鱼露」这种奇怪食物？**
候选选择有**现实性约束**：常见食物白名单优先、调味品/浓缩品排除。相关规则见 `server/src/service/adviceService.ts`。

**Q: 份量怎么选？**
`food_unit` 表预置了常见份量（1碗米饭 150g / 1个鸡蛋 50g / 1罐可乐 330g …），共 2180 条。也可以直接手输克数。

**Q: 为什么 CFCT 的能量校验要用「纤维 2 kcal/g」？**
CFCT 的口径是「可消化碳水 4 + 膳食纤维 2 + 脂肪 9」kcal/g。按纤维 0 kcal 算只有 82% 的条目能对上，用 2 kcal/g 能到 95%。详见 `scripts/check-seed.ts` 的注释。
