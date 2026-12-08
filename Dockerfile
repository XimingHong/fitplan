#
# FitPlan 单镜像：Fastify 同时提供 API 与 H5 静态页
#
# 阶段说明：
#   deps    → 只装 server 的生产依赖（better-sqlite3 用官方预编译包，无需编译工具链）
#   build   → tsup 打包 server（@fit/shared 会被打进去，产物无外部引用）
#   web     → uni build 编译 H5
#   runtime → 最终镜像，非 root 运行，只带运行时需要的文件
#
# ⚠️ 刻意不装 python3/make/g++：
#    better-sqlite3 v13 在 linux-arm64/glibc 有官方预编译包（实测 7 秒装好），
#    而 deb.debian.org 在国内常常超时 —— 装工具链会让构建多花十几分钟还可能失败。
#    万一预编译包拿不到，npm install 会自动回退到源码编译并给出明确报错。

# ---------- deps：生产依赖 ----------
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY server/package.json ./package.json
RUN npm config set registry https://registry.npmmirror.com \
 && npm install --omit=dev --no-audit --no-fund \
      --fetch-retries=5 --fetch-retry-maxtimeout=120000 \
 && npm cache clean --force

# ---------- build：打包 server ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./tsconfig.base.json
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm config set registry https://registry.npmmirror.com \
 && npm ci --ignore-scripts --no-audit --no-fund \
      --fetch-retries=5 --fetch-retry-maxtimeout=120000
COPY shared/ ./shared/
COPY server/ ./server/
RUN npm run build -w server

# ---------- web：编译 H5 ----------
FROM node:24-bookworm-slim AS web-build
WORKDIR /app
COPY package*.json ./
COPY tsconfig.base.json ./tsconfig.base.json
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm config set registry https://registry.npmmirror.com \
 && npm ci --ignore-scripts --no-audit --no-fund \
      --fetch-retries=5 --fetch-retry-maxtimeout=120000
COPY shared/ ./shared/
COPY web/ ./web/
RUN npm run build -w web

# ---------- runtime ----------
FROM node:24-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    ADVICE_SOURCE=rule

# 运行时依赖（better-sqlite3 的原生模块已在 deps 阶段装好）
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json

# 服务产物（index.js + seed.js 两个入口）
COPY --from=build /app/server/dist ./server/dist
# ⚠️ schema.sql 不是 .ts，tsup 不会打包 —— 手动复制（服务启动时自举建表要用）
COPY server/src/db/schema.sql ./server/dist/db/schema.sql
# ⚠️ 种子数据（含 1.1MB 的 CFCT 全量）—— 拷进镜像后，
#    `docker exec fitplan node server/dist/db/seed/run.js` 可完全离线灌数据
# ⚠️ CACHEBUST 用于强制失效这一层 —— 否则改了种子数据后 docker build
#    可能复用旧层，镜像里的数据与仓库不一致（踩过一次）
ARG CACHEBUST=1
COPY server/src/db/seed/data/ ./server/dist/db/seed/data/

# H5 静态页（Fastify 直接托管，prefix '/'）
COPY --from=web-build /app/web/dist/build/h5 ./web/dist/build/h5

# 数据目录（SQLite + 上传文件），用 volume 挂出去
RUN mkdir -p /app/data/uploads && chown -R node:node /app/data
VOLUME ["/app/data"]

# 非 root 运行
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/dist/index.js"]
