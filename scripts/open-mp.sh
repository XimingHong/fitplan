#!/bin/bash
# 构建小程序并用微信开发者工具打开
#
# 用法：bash scripts/open-mp.sh
#
# ⚠️ 首次使用需要你在开发者工具里做两件事（都是一次性的）：
#   ① 扫码登录（工具右上角）
#   ② 工具 → 设置 → 安全设置 → 「服务端口」开启
#      —— 开启后本脚本就能自动打开项目、并用 cli 做自动化联调

set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DIST="$ROOT/web/dist/build/mp-weixin"
APP="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"

echo "① 构建小程序产物…"
npm run build:mp-weixin -w web 2>&1 | grep -E "DONE|ERROR|error:" || true

if [ ! -d "$DIST" ]; then
  echo "构建失败：$DIST 不存在"
  exit 1
fi
echo "   产物：$DIST"
du -sh "$DIST" | awk '{print "   体积："$1"（上限 2MB）"}'

echo
echo "② 校验产物…"
bash "$ROOT/scripts/check-mp.sh" "$DIST" "${BASE:-http://localhost:3000}" | tail -20

echo
if [ ! -x "$APP" ]; then
  echo "③ 未找到微信开发者工具（$APP）"
  echo "   请先安装：https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html"
  exit 1
fi

echo "③ 用开发者工具打开项目…"
if "$APP" open --project "$DIST" 2>&1 | grep -q "service port disabled"; then
  echo "   ⚠️ 服务端口未开启 —— 请在开发者工具里："
  echo "      工具 → 设置 → 安全设置 → 服务端口 → 开启"
  echo "   然后重新运行本脚本。"
  echo
  echo "   （也可以手动：开发者工具 → 导入项目 → 选 $DIST）"
  exit 1
fi

echo "   ✅ 已打开"
echo
echo "模拟器里如果请求失败，检查："
echo "  详情 → 本地设置 → 勾选「不校验合法域名、web-view 业务域名、TLS 版本以及 HTTPS 证书」"
echo "  后端要跑着：curl -s http://localhost:3000/api/health"
