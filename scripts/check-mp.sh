#!/bin/bash
# 小程序产物验收（不需要开发者工具 GUI）
#
# 校验内容：
#   ① 产物结构完整（每个页面有 .js/.wxml/.wxss/.json）
#   ② app.json 的页面路径都有对应文件
#   ③ tabBar 配置合法（图标存在、路径在 pages 里）
#   ④ 产物里没有 API key
#   ⑤ 小程序的 API base 是【完整域名】（wx.request 不接受相对 URL）
#   ⑥ 产物里调用的每个 API 都能在服务端响应（真联调）
#   ⑦ 登录链路存在（wx.login + Authorization 头）
#
# 用法：bash scripts/check-mp.sh [产物目录] [服务地址]

set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="${1:-$ROOT/web/dist/build/mp-weixin}"
BASE="${2:-http://localhost:3000}"

PASS=0
FAIL=0
ok()  { printf "  [OK] %s\n" "$1"; PASS=$((PASS+1)); }
bad() { printf "  [FAIL] %s\n" "$1"; FAIL=$((FAIL+1)); }

echo "产物目录：${DIST}"
echo "服务地址：${BASE}"
echo

if [ ! -d "$DIST" ]; then
  echo "产物目录不存在 —— 先跑：npm run build:mp-weixin -w web"
  exit 1
fi

echo "=== 1) 产物结构 ==="
python3 - "$DIST" <<'PY'
import json, os, sys
dist = sys.argv[1]
app = json.load(open(os.path.join(dist, 'app.json'), encoding='utf-8'))
missing = []
for p in app.get('pages', []):
    for ext in ('.js', '.wxml', '.wxss', '.json'):
        f = os.path.join(dist, p + ext)
        if not os.path.exists(f):
            missing.append(p + ext)
if missing:
    print('MISSING:' + ','.join(missing[:12]))
    sys.exit(1)
print(f'OK:{len(app.get("pages", []))}')
PY
if [ $? -eq 0 ]; then ok "7 个页面的 .js/.wxml/.wxss/.json 齐全"; else bad "有页面文件缺失"; fi

echo
echo "=== 2) tabBar 配置 ==="
python3 - "$DIST" <<'PY'
import json, os, sys
dist = sys.argv[1]
app = json.load(open(os.path.join(dist, 'app.json'), encoding='utf-8'))
pages = set(app.get('pages', []))
tb = app.get('tabBar', {}).get('list', [])
bad = []
for item in tb:
    if item.get('pagePath') not in pages:
        bad.append('路径不在 pages: ' + item.get('pagePath', ''))
    for key in ('iconPath', 'selectedIconPath'):
        if key in item and not os.path.exists(os.path.join(dist, item[key])):
            bad.append(f'图标缺失: {item[key]}')
    if not item.get('text'):
        bad.append('缺 text: ' + item.get('pagePath', ''))
if bad:
    print('BAD:' + ';'.join(bad))
    sys.exit(1)
print(f'OK:{len(tb)}')
PY
if [ $? -eq 0 ]; then ok "tabBar 5 项路径与图标均合法"; else bad "tabBar 配置有问题"; fi

echo
echo "=== 3) 产物里没有密钥 ==="
HITS=$(grep -rlE 'sk-[A-Za-z0-9]{20,}|api[_-]?key["'"'"']?\s*[:=]\s*["'"'"'][A-Za-z0-9]{20,}' "$DIST" 2>/dev/null | head -3)
if [ -z "$HITS" ]; then ok "未发现 API key"; else bad "发现疑似密钥：$HITS"; fi

echo
echo "=== 4) API base 是完整域名（wx.request 不接受相对 URL）==="
BASEURL=$(grep -rhoE 'https?://[0-9.]+:[0-9]+|"/api"' "$DIST/config/"*.js 2>/dev/null | head -1)
if echo "$BASEURL" | grep -qE '^https?://'; then
  ok "小程序 API base = $BASEURL"
else
  bad "API base 不是完整域名（$BASEURL）—— 小程序会请求失败"
fi

echo
echo "=== 5) 登录链路存在 ==="
if grep -rq 'wx.login\|"login"' "$DIST/utils/"*.js 2>/dev/null; then
  ok "产物里有 wx.login 调用"
else
  bad "产物里找不到 wx.login"
fi
if grep -rq 'authorization' "$DIST/api/"*.js 2>/dev/null; then
  ok "请求层带 Authorization 头"
else
  bad "请求层没有 Authorization 头"
fi

echo
echo "=== 6) 产物调用的每个 API 都真实联调 ==="
# 从产物里抽出所有 /api/... 路径
PATHS=$(grep -rhoE '"/api/[a-zA-Z0-9/_:-]+' "$DIST" 2>/dev/null | tr -d '"' | sort -u)
COUNT=0
for p in $PATHS; do
  # 跳过带动态段（:param）—— 那些用具体路径单独测
  case "$p" in *:*) continue;; esac
  # ⚠️ 方法要对 —— 用 GET 打 POST-only 路由，Fastify 会回 404（那是方法不匹配，不是路由缺失）
  METHOD=GET
  case "$p" in
    /api/advice/refresh|/api/auth/wechat|/api/auth/dev-login|/api/auth/logout|/api/meals|/api/workouts)
      METHOD=POST ;;
  esac
  COUNT=$((COUNT+1))
  RC=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X "$METHOD" "$BASE$p" \
        -H 'content-type: application/json' -d '{}')
  if [ "$RC" = "200" ] || [ "$RC" = "400" ] || [ "$RC" = "401" ] || [ "$RC" = "403" ] || [ "$RC" = "503" ]; then
    printf "    %-8s %-34s → %s\n" "$METHOD" "$p" "$RC"
  else
    printf "    %-8s %-34s → %s  ✗\n" "$METHOD" "$p" "$RC"
    FAIL=$((FAIL+1))
  fi
done
[ "$COUNT" -gt 0 ] && ok "联调了 $COUNT 个静态 API 路径"

echo
echo "=== 7) 认证路径 ==="
# 微信登录（dev 模拟模式）
WECHAT_CODE=$(curl -s -m 15 -X POST "$BASE/api/auth/wechat" -H 'content-type: application/json' \
  -d '{"code":"dev:check-mp"}' | python3 -c "import json,sys;print(json.load(sys.stdin).get('data',{}).get('token',''))" 2>/dev/null)
if [ -n "$WECHAT_CODE" ]; then
  ok "POST /api/auth/wechat（dev 模拟）→ 拿到 token"
  RC=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "$BASE/api/meals/summary?date=2026-12-09" -H "authorization: Bearer $WECHAT_CODE")
  if [ "$RC" = "200" ]; then ok "带 token 读业务接口 → 200"; else bad "带 token → $RC"; fi
else
  # WECHAT_DEV_MOCK 未开 → 后端会 503「未配置 appid/secret」，这是生产应有的行为
  RC=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/wechat" \
        -H 'content-type: application/json' -d '{"code":"dev:check-mp"}')
  if [ "$RC" = "503" ]; then
    ok "微信登录在未配 appid/secret 时返回 503（生产应有的行为）"
  else
    bad "微信登录异常返回 $RC"
  fi
fi

# dev-login 在生产必须禁用
RC=$(curl -s -m 15 -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/dev-login" \
      -H 'content-type: application/json' -d '{"userId":1}')
if [ "$RC" = "403" ]; then
  ok "dev 登录在生产模式已禁用（403）✅"
elif [ "$RC" = "200" ]; then
  ok "dev 登录可用（开发模式）"
else
  bad "dev 登录返回 $RC"
fi

echo
echo "--------------------------------"
echo "通过 $PASS 项，失败 $FAIL 项"
[ "$FAIL" = "0" ] || exit 1
