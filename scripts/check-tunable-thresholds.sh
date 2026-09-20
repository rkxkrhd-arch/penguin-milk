#!/usr/bin/env sh
# 007 · S15P21E103-248 — 튜닝 가능한 임계가 컨테이너까지 실제로 도달해야 한다.
#
# `common/config.py`는 임계를 `_env("NAME", 기본값)`으로 읽는다. 그런데 compose가 그
# 변수를 넘기지 않으면 `.env`에 무엇을 적든 **늘 기본값이 쓰인다.** 오류도 경고도 없다.
#
# 2026-09-15에 이것 때문에 하루를 썼다. 오매핑을 줄이려고 `INDIRECT_MIN_CONF=0.9`를
# `.env`에 넣었는데 `ai-batch`의 `printenv`에 그 변수가 없었다. 넷 다 같은 상태였다 —
# **튜닝하라고 환경변수로 만들어 두고 아무도 조정할 수 없었다.**
#
# 그리고 기본값이 양쪽에서 갈리면 더 나쁘다. `.env`가 비어 있을 때 compose 기본값이
# 쓰이는데, 그것이 코드 기본값과 다르면 **아무것도 안 바꿨는데 동작이 달라진다.**
#
# 사용법: sh scripts/check-tunable-thresholds.sh
set -eu

CONFIG="ai/common/config.py"
# 매핑이 도는 컨테이너를 정의하는 파일 전부. **백필 전용 파일을 빠뜨리면 안 된다** —
# 그 파일은 본체 compose와 합쳐지지 않는 독립 파일이라, 여기 안 적으면 백필만 기본값으로
# 돈다. 2026-09-15에 실제로 그 상태였고 백필 직전에 발견했다(S15P21E103-243).
COMPOSES="docker-compose.yml deploy/compose.backfill.yml"
# 컨테이너에 전달돼야 하는 임계. 늘리려면 여기에 이름만 더한다.
NAMES="DIRECT_MIN_RATIO INDIRECT_MIN_CONF CONF_K MERGE_SIM_THRESHOLD"
fail=0

[ -f "$CONFIG" ] || { echo "건너뜀: $CONFIG 없음"; exit 0; }

for COMPOSE in $COMPOSES; do
[ -f "$COMPOSE" ] || { echo "건너뜀: $COMPOSE 없음"; continue; }

for name in $NAMES; do
    code=$(grep -oE "_env\(\"$name\", [0-9.]+\)" "$CONFIG" | grep -oE '[0-9.]+\)$' | tr -d ')' | head -1)
    if [ -z "$code" ]; then
        echo "실패: $CONFIG 에 $name 의 _env 기본값이 없다."
        fail=1; continue
    fi
    comp=$(grep -oE "\\$\{$name:-[0-9.]+\}" "$COMPOSE" | grep -oE '[0-9.]+' | head -1)
    if [ -z "$comp" ]; then
        echo "실패: $COMPOSE 가 $name 을 컨테이너에 넘기지 않는다."
        echo "       .env에 적어도 효력이 없다. ai-batch의 environment에 더한다:"
        echo "         $name: \${$name:-$code}"
        fail=1; continue
    fi
    if [ "$code" != "$comp" ]; then
        echo "실패: $name 의 기본값이 갈린다 — 코드 $code · compose $comp."
        echo "       .env가 비면 compose 기본값이 쓰이므로 동작이 조용히 달라진다."
        fail=1
    fi
done
done

[ "$fail" -eq 0 ] || exit 1
echo "임계 전달 확인: $NAMES"
echo "  대상 파일: $COMPOSES — 전부 전달됨 · 기본값 일치"
