#!/usr/bin/env bash
# 008 US5 AC2 — 환율 계층이 무너질 때 무엇이 남는가 (FR-022 시나리오 2).
#
# ## 시나리오 문구와 아키텍처가 어긋난다 (2026-09-03 확인)
#
# 시나리오는 "환율 원천 차단"이라고 적혀 있다. 그런데 `RedisFxGate`의 주석과 코드가
# 밝히듯 **서빙 경로는 외부 API를 부르지 않는다.**
#
#     fx:usdkrw (TTL 1h) 히트 → 그대로                       metrics: result=hit
#     미스 → fx_rate 테이블 최신 1행 → 캐시 채우고 반환        metrics: result=miss
#            없음 → fx:usdkrw:last → stale=true              metrics: result=last
#                   없음 → FxUnavailable(503, 미국 매매 차단)
#
# 수출입은행(`oapi.koreaexim.go.kr`) 호출은 **007 수집기**가 하고 `fx_rate`에 적재한다.
# 그래서 백엔드 컨테이너에서 그 도메인을 막아도 아무 일도 일어나지 않는다 — 처음에
# `/etc/hosts`로 막아 봤고, 지표가 꿈쩍도 안 해서 알았다.
#
# 진짜 "원천 차단"은 007 수집기를 멈추는 것이고, 그 효과는 즉시 나타나지 않는다.
# `fx_rate`가 낡아가면서 `judge()`의 stale 판정으로 서서히 드러난다.
#
# ## 그래서 여기서 무엇을 재는가
#
# 계층을 한 칸씩 걷어내며 **다음 계층이 받아내는지**를 본다. 그것이 이 설계의 계약이다.
#
#   1) `fx:usdkrw`를 지운다  → `fx_rate`가 받아낸다(result=miss). 응답 200, 캐시 재생성
#   2) stale 판정이 읽는 시점에 이뤄지는지 — 응답의 `stale` 플래그
#   3) `fx:usdkrw:last`가 TTL 없이 보존되는지 — 이 키가 마지막 방어선이다(FR-010)
#   4) 조회 경로가 그 과정에서 200을 유지하는지
#
# ## 여기서 재지 못하는 것
#
# - `result=last`(DB까지 죽은 상태): `fx_rate`를 비워야 재현되는데 그건 파괴적이다.
#   백엔드 `RedisFxGateFallbackTest`가 그 계층을 단위로 덮는다.
# - "매매 성공률 100%": 주문 API가 로그인 세션을 요구한다. `NfConsistencyIT`가 덮는다.
#
# 사용법: bash infra/nf-tests/fx-stale.sh [--base https://j15e103.p.ssafy.io]
set -euo pipefail

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
BASE="${NF_BASE_URL:-https://j15e103.p.ssafy.io}"

while [ $# -gt 0 ]; do
    case "$1" in
        --base) BASE="$2"; shift 2 ;;
        *) echo "알 수 없는 인자: $1" >&2; exit 2 ;;
    esac
done

BACKENDS=$(docker ps --format '{{.Names}}' | grep -E "^${PROJECT}-backend-(blue|green)-1$" || true)
[ -n "$BACKENDS" ] || { echo "!! 백엔드 컨테이너가 없다" >&2; exit 2; }

# 지표는 두 백엔드를 합산한다. nginx가 활성 색상 하나로만 보내므로 한쪽만 읽으면
# 요청이 간 쪽을 놓친다 — 첫 실행에서 실제로 그렇게 잘못 읽었다.
metric_sum() {
    total=0
    for c in $BACKENDS; do
        v=$(docker exec "$c" sh -c "curl -sS http://localhost:8080/prometheus" 2>/dev/null \
            | sed -n "s/^fx_cache_hit_total{result=\"$1\"} \(.*\)/\1/p" | head -1 | tr -d '\r')
        total=$(awk -v a="$total" -v b="${v:-0}" 'BEGIN{printf "%.0f", a+b}')
    done
    echo "$total"
}

redis_cli() { docker exec "${PROJECT}-redis-1" redis-cli "$@" | tr -d '\r'; }

echo "== AC2 환율 계층 폴백"
echo "  대상 백엔드   $(echo $BACKENDS | tr '\n' ' ')"

LAST_KEY_BEFORE=$(redis_cli GET fx:usdkrw:last)
[ -n "$LAST_KEY_BEFORE" ] || { echo "!! fx:usdkrw:last 가 없다 — 마지막 방어선 자체가 없다" >&2; exit 2; }
echo "  마지막 방어선 $LAST_KEY_BEFORE (TTL $(redis_cli TTL fx:usdkrw:last))"

MISS_BEFORE=$(metric_sum miss)
HIT_BEFORE=$(metric_sum hit)
LAST_BEFORE=$(metric_sum last)
echo "  지표 전       hit=$HIT_BEFORE miss=$MISS_BEFORE last=$LAST_BEFORE"

# ① 1계층을 걷어내고 곧바로 때린다. FxCacheWarmer가 주기적으로 다시 채우므로 사이를 벌리면
#    hit으로 처리되어 무엇을 봤는지 알 수 없다.
redis_cli DEL fx:usdkrw >/dev/null
RESP=$(curl -sS --max-time 20 "$BASE/api/fx/usdkrw" || echo '{"error":"request-failed"}')
echo "  캐시 삭제 후  $RESP"

sleep 2
MISS_AFTER=$(metric_sum miss)
HIT_AFTER=$(metric_sum hit)
LAST_AFTER=$(metric_sum last)
echo "  지표 후       hit=$HIT_AFTER miss=$MISS_AFTER last=$LAST_AFTER"

CUR_TTL=$(redis_cli TTL fx:usdkrw)
LAST_KEY_AFTER=$(redis_cli GET fx:usdkrw:last)
LAST_TTL=$(redis_cli TTL fx:usdkrw:last)
echo "  캐시 재생성   fx:usdkrw TTL=$CUR_TTL"

# ④ 조회 경로가 살아 있는지
READ_OK=0; READ_TOTAL=0
for path in /api/companies /api/fx/usdkrw /health; do
    READ_TOTAL=$((READ_TOTAL + 1))
    code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$BASE$path" || echo 0)
    [ "$code" = 200 ] && READ_OK=$((READ_OK + 1))
    printf "  조회 %-20s %s\n" "$path" "$code"
done
READ_RATE=$((READ_OK * 100 / READ_TOTAL))

# ── 판정 ──────────────────────────────────────────────────────────────────
http_ok=$(printf '%s' "$RESP" | grep -c '"rate"' || true)
# miss가 늘었거나(우리가 만든 미스를 DB가 받아냈다) hit이 늘었다(워머가 먼저 채웠다).
# 둘 다 "다음 계층이 받아냈다"는 뜻이지만, 무엇을 봤는지는 구분해 적는다.
db_caught=$(awk -v a="$MISS_BEFORE" -v b="$MISS_AFTER" 'BEGIN{print (b>a)?1:0}')
warmer_won=$(awk -v a="$HIT_BEFORE" -v b="$HIT_AFTER" 'BEGIN{print (b>a)?1:0}')
cache_rebuilt=$(awk -v t="$CUR_TTL" 'BEGIN{print (t>0)?1:0}')
last_kept=$([ "$LAST_KEY_AFTER" = "$LAST_KEY_BEFORE" ] && [ "$LAST_TTL" = "-1" ] && echo 1 || echo 0)
stale_flag=$(printf '%s' "$RESP" | grep -c '"stale":true' || true)

verdict=PASS
[ "$http_ok" -ge 1 ] || verdict=FAIL
[ "$cache_rebuilt" = 1 ] || verdict=FAIL
[ "$last_kept" = 1 ] || verdict=FAIL
[ "$READ_RATE" = 100 ] || verdict=FAIL
[ "$db_caught" = 1 ] || [ "$warmer_won" = 1 ] || verdict=FAIL

echo "  ── 판정"
echo "  1계층 삭제 후 응답            $([ "$http_ok" -ge 1 ] && echo 200 || echo 실패)"
echo "  다음 계층이 받아냄            $([ "$db_caught" = 1 ] && echo "fx_rate 테이블(result=miss)" || { [ "$warmer_won" = 1 ] && echo "워머가 먼저 채움(result=hit)" || echo 아니오; })"
echo "  캐시 재생성(TTL>0)            $([ "$cache_rebuilt" = 1 ] && echo 예 || echo 아니오)"
echo "  fx:usdkrw:last 보존(TTL 없음) $([ "$last_kept" = 1 ] && echo 예 || echo 아니오)"
echo "  stale 판정 노출               $([ "$stale_flag" = 1 ] && echo "stale=true" || echo "stale=false")"
echo "  조회 성공률                   ${READ_RATE}%"
echo "  result=last 계층              재지 않음 — fx_rate를 비워야 재현된다. RedisFxGateFallbackTest가 덮는다"
echo "  매매 성공률                   재지 않음 — 주문 API가 세션을 요구한다. NfConsistencyIT가 덮는다"
echo "  판정                          $verdict"

printf 'NFJSON {"scenario":"AC2 환율 계층 폴백","target":"다음 계층이 받아내고 조회 100%%·last 키 보존","http_ok":%s,"db_caught":%s,"warmer_won":%s,"cache_rebuilt":%s,"last_kept":%s,"stale":%s,"read_success_pct":%s,"verdict":"%s"}\n' \
    "$http_ok" "$db_caught" "$warmer_won" "$cache_rebuilt" "$last_kept" "$stale_flag" "$READ_RATE" "$verdict"

[ "$verdict" = PASS ]
