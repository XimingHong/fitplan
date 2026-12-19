#!/bin/bash
# 构建微信小程序（自动探测局域网 IP，供真机调试用）
#
# ⚠️ 为什么需要它：小程序的 wx.request 不接受相对 URL，必须是完整域名。
#    默认的 http://127.0.0.1:3000 只在开发者工具的【模拟器】里有效 ——
#    真机调试时 127.0.0.1 指的是【手机自己】，会报"网络连接有问题"。
#
# 用法：
#   bash scripts/build-mp.sh              # 自动探测局域网 IP
#   bash scripts/build-mp.sh 1.2.3.4      # 指定 IP
#
# 真机调试前还要在开发者工具里勾：
#   详情 → 本地设置 → 不校验合法域名、web-view 业务域名、TLS 版本以及 HTTPS 证书

set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# ① 探测局域网 IP
if [ $# -ge 1 ]; then
  IP="$1"
else
  IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
fi
if [ -z "${IP:-}" ]; then
  echo "⚠️  没探测到局域网 IP，请手动指定：bash scripts/build-mp.sh <你的IP>"
  echo "   查 IP：ipconfig getifaddr en0"
  exit 1
fi

PORT="${PORT:-3000}"
API="http://${IP}:${PORT}"
# ⚠️ VITE_API_BASE 可以覆盖（打洞隧道时用公网地址，人在外面也能连）
if [ -n "${VITE_API_BASE:-}" ]; then
  API="${VITE_API_BASE}"
fi
HOST_NAME=$(scutil --get LocalHostName 2>/dev/null || echo '')
echo "① 电脑局域网 IP：${IP}（mDNS: ${HOST_NAME}.local）"
echo "   小程序将请求：${API}"

# ② 后端得能从局域网访问（Docker 的端口映射已满足）
if ! curl -s -m 5 -o /dev/null "${API}/api/health"; then
  echo "⚠️  从局域网 IP 访问不到后端（${API}/api/health 不通）"
  echo "   检查：docker compose ps、macOS 防火墙是否放行 Docker"
  exit 1
fi
echo "② 后端局域网可达 ✓"

# ③ 构建
echo "③ 构建小程序…"
VITE_API_BASE="${API}" VITE_API_HOST="${HOST_NAME}" VITE_API_PORT="${PORT}" \
  npm run build:mp-weixin -w web 2>&1 | grep -E "DONE|ERROR" | tail -1

# ④ 校验产物里的地址
BUILT=$(python3 - <<PY
import re
src = open('web/dist/build/mp-weixin/config/index.js', encoding='utf-8').read()
m = re.search(r'VITE_API_BASE[^;]{0,80}', src)
print('http://${IP}:${PORT}' if 'VITE_API_BASE' in src or '${IP}' in src else '?')
PY
)
echo "④ 产物里的 API 地址：${BUILT}"

# ⑤ 打开开发者工具
APP="/Applications/wechatwebdevtools.app/Contents/MacOS/cli"
DIST="$ROOT/web/dist/build/mp-weixin"
if [ -x "$APP" ]; then
  echo "⑤ 打开开发者工具…"
  "$APP" open --project "$DIST" 2>&1 | grep -vE "Deprecation|trace-dep" | tail -3 || true
else
  echo "⑤ 未找到开发者工具，手动导入：$DIST"
fi

echo
echo "真机调试提醒："
echo "  ① 开发者工具 → 详情 → 本地设置 → 勾「不校验合法域名、web-view 业务域名、TLS 版本以及 HTTPS 证书」"
echo "  ② 手机和电脑要在【同一个 WiFi】下"
echo "  ③ 导入的项目目录必须是：${DIST}（仓库根目录没有 app.json，会报 app.json is not found）"
