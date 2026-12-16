#!/bin/bash
# 多用户 + 微信登录 的容器内端到端验证
#
# ⚠️ 需要 WECHAT_DEV_MOCK=true 才能跑微信登录（dev:<openid> 后门），
#    该开关在生产必须为 false。

B=${BASE:-http://localhost:3000}
PASS=0
FAIL=0
ok()  { printf "  [OK] %s\n" "$1"; PASS=$((PASS+1)); }
bad() { printf "  [FAIL] %s\n" "$1"; FAIL=$((FAIL+1)); }

http_code() { curl -s -m 20 -o /dev/null -w '%{http_code}' "$@"; }

# 从 JSON 里按点号路径取值：data.token / data.userId / data.kcal
# ⚠️ 用 python3 -c 而不是 heredoc —— heredoc 会占用 stdin，和管道喂进来的 JSON 冲突
JGET_PY='import json,sys
try: d=json.load(sys.stdin)
except Exception: print(""); raise SystemExit
for k in sys.argv[1].split("."):
    if not k: continue
    if isinstance(d,list): d=d[int(k)]
    elif isinstance(d,dict): d=d.get(k)
    else: d=None
    if d is None: break
print(d if d is not None else "")'

jget() { python3 -c "$JGET_PY" "$1" 2>/dev/null; }

# 数数组长度
JLEN_PY='import json,sys
try: d=json.load(sys.stdin)
except Exception: print(0); raise SystemExit
v=d
for k in sys.argv[1].split("."):
    if not k: continue
    if isinstance(v,list): v=v[int(k)]
    elif isinstance(v,dict): v=v.get(k)
    else: v=None
    if v is None: break
print(len(v) if isinstance(v,list) else 0)'

jlen() { python3 -c "$JLEN_PY" "$1" 2>/dev/null; }

cd "$(dirname "$0")/.." || exit 1

# 每次运行用唯一 openid → 每次都是全新用户 → 不会跨次运行累积数据
RUN_ID=$(date +%s)
OID_A="openid-alice-${RUN_ID}"
OID_B="openid-bob-${RUN_ID}"

echo "=== 1) 单用户模式（AUTH_MODE=single）：无 token 也能用 ==="
docker compose stop fitplan >/dev/null 2>&1
docker compose up -d >/dev/null 2>&1
sleep 8
rc=$(http_code "$B/api/meals/summary?date=2026-12-09")
if [ "$rc" = "200" ]; then ok "无 token -> 200（落到默认用户）"; else bad "无 token -> ${rc}（期望 200）"; fi

echo
echo "=== 2) 切到多用户模式（AUTH_MODE=multi）==="
docker compose stop fitplan >/dev/null 2>&1
AUTH_MODE=multi WECHAT_DEV_MOCK=true docker compose up -d >/dev/null 2>&1
sleep 8
rc=$(http_code "$B/api/meals/summary?date=2026-12-09")
if [ "$rc" = "401" ]; then ok "无 token -> 401（不再落到默认用户）"; else bad "无 token -> ${rc}（期望 401）"; fi

echo
echo "=== 3) 微信登录（dev 模式 code=dev:<openid>）==="
R1=$(curl -s -m 20 -X POST "$B/api/auth/wechat" -H 'content-type: application/json' -d "{\"code\":\"dev:${OID_A}\"}")
T1=$(echo "$R1" | jget data.token)
U1=$(echo "$R1" | jget data.userId)
if [ -n "$T1" ]; then ok "用户A 登录成功（userId=$U1, token 长度 ${#T1}）"; else bad "用户A 登录失败: $R1"; fi

R2=$(curl -s -m 20 -X POST "$B/api/auth/wechat" -H 'content-type: application/json' -d "{\"code\":\"dev:${OID_B}\"}")
T2=$(echo "$R2" | jget data.token)
U2=$(echo "$R2" | jget data.userId)

if [ -n "$U1" ] && [ -n "$U2" ] && [ "$U1" != "$U2" ]; then ok "不同 openid -> 不同 userId（$U1 != ${U2}）"; else bad "两个 openid 撞到同一用户"; fi

echo
echo "=== 4) 登录幂等：同一 openid 再登 -> 同一 user，新 token ==="
R3=$(curl -s -m 20 -X POST "$B/api/auth/wechat" -H 'content-type: application/json' -d "{\"code\":\"dev:${OID_A}\"}")
U3=$(echo "$R3" | jget data.userId)
T3=$(echo "$R3" | jget data.token)
if [ -n "$U3" ] && [ "$U1" = "$U3" ]; then ok "同一 openid -> 同一 userId"; else bad "同一 openid 换成了不同 userId"; fi
if [ -n "$T3" ] && [ "$T1" != "$T3" ]; then ok "token 已轮换"; else bad "token 没变"; fi

echo
echo "=== 5) 两个用户的数据隔离 ==="
curl -s -m 20 -o /dev/null -X PUT "$B/api/profile" -H "authorization: Bearer $T1" -H 'content-type: application/json' \
  -d '{"sex":"male","age":30,"heightCm":175,"weightKg":90,"targetWeightKg":null,"activityLevel":"moderate","goal":"cut","trainingFreq":3,"equipment":"gym","bmiStandard":"cn"}'
curl -s -m 20 -o /dev/null -X PUT "$B/api/profile" -H "authorization: Bearer $T2" -H 'content-type: application/json' \
  -d '{"sex":"female","age":26,"heightCm":162,"weightKg":55,"targetWeightKg":null,"activityLevel":"light","goal":"cut","trainingFreq":4,"equipment":"home","bmiStandard":"cn"}'

curl -s -m 20 -o /dev/null -X POST "$B/api/meals" -H "authorization: Bearer $T1" -H 'content-type: application/json' \
  -d '{"date":"2026-12-09","slot":"lunch","name":"","source":"manual","note":null,"items":[{"foodId":null,"displayName":"A的鸡胸肉","weightG":150,"kcal":200,"proteinG":45,"carbsG":0,"fatG":5,"estimated":false}]}'

MA=$(curl -s -m 20 "$B/api/meals?date=2026-12-09" -H "authorization: Bearer $T1" | jlen data.meals)
MB=$(curl -s -m 20 "$B/api/meals?date=2026-12-09" -H "authorization: Bearer $T2" | jlen data.meals)
if [ "$MA" = "1" ]; then ok "A 看到自己的 1 条餐次"; else bad "A 看到 $MA 条餐次（期望 1）"; fi
if [ "$MB" = "0" ]; then ok "B 看不到 A 的餐次 —— 隔离生效"; else bad "B 看到了 $MB 条 A 的餐次 —— 越权！"; fi

KA=$(curl -s -m 20 "$B/api/meals/summary?date=2026-12-09" -H "authorization: Bearer $T1" | jget data.kcal)
KB=$(curl -s -m 20 "$B/api/meals/summary?date=2026-12-09" -H "authorization: Bearer $T2" | jget data.kcal)
if [ "$KA" = "200" ]; then ok "A 汇总 = 200 kcal"; else bad "A 汇总 = ${KA}（期望 200）"; fi
if [ "$KB" = "0" ]; then ok "B 汇总 = 0 kcal —— 隔离生效"; else bad "B 汇总 = $KB —— 越权！"; fi

TA=$(curl -s -m 20 "$B/api/plan/targets" -H "authorization: Bearer $T1" | jget data.tdee)
TB=$(curl -s -m 20 "$B/api/plan/targets" -H "authorization: Bearer $T2" | jget data.tdee)
if [ -n "$TA" ] && [ -n "$TB" ] && [ "$TA" != "$TB" ]; then ok "目标互不污染（A=$TA B=${TB}）"; else bad "两个用户目标相同 —— 污染！"; fi

echo
echo "=== 6) 无效 token -> 401（不静默降级）==="
rc=$(http_code "$B/api/meals?date=2026-12-09" -H "authorization: Bearer deadbeef")
if [ "$rc" = "401" ]; then ok "无效 token -> 401"; else bad "无效 token -> ${rc}（期望 401）"; fi

echo
echo "=== 7) 登出后 token 失效 ==="
curl -s -m 20 -o /dev/null -X POST "$B/api/auth/logout" -H "authorization: Bearer $T3"
rc=$(http_code "$B/api/meals?date=2026-12-09" -H "authorization: Bearer $T3")
if [ "$rc" = "401" ]; then ok "登出后 token -> 401"; else bad "登出后 token -> ${rc}（期望 401）"; fi

echo
echo "=== 8) 恢复单用户模式 ==="
docker compose stop fitplan >/dev/null 2>&1
docker compose up -d >/dev/null 2>&1
sleep 8
rc=$(http_code "$B/api/meals/summary?date=2026-12-09")
if [ "$rc" = "200" ]; then ok "单用户模式恢复正常（200）"; else bad "单用户模式 -> $rc"; fi

echo
echo "--------------------------------"
echo "通过 $PASS 项，失败 $FAIL 项"
[ "$FAIL" = "0" ] || exit 1
