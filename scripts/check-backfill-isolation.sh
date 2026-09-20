#!/usr/bin/env sh
# 009 T015 · S15P21E103-243 — 백필 전용 컨테이너가 배포에서 격리돼 있어야 한다.
#
# `deploy/compose.backfill.yml`은 백필이 도는 90시간 동안 배포가 컨테이너를 재생성해도
# 죽지 않도록 **별도 프로젝트로 뜨는 사본**이다. 그 격리는 두 가지가 지킨다.
#
#   ① 이 파일이 배포의 `COMPOSE_FILE` 목록에 **없다**
#   ② 이 파일이 자기 `name:`으로 다른 프로젝트 이름을 쓴다
#
# 둘 중 하나라도 깨지면 배포의 `docker compose up -d`가 이 컨테이너들을 자기 것으로
# 보고 재생성한다. 그러면 격리가 사라지는데 **화면에는 아무 오류도 안 뜬다** — 다음
# 백필이 죽고 나서야 알게 된다. 그래서 빌드에서 막는다.
#
# 실제로 두 번 있었다: 2026-09-08 아카이브가 7% 지점에서, 2026-09-14 1일치 E2E가 제목
# 단계에서 종료코드 137로 죽었다. 둘 다 그 시각에 배포가 돌았다.
#
# 사용법: sh scripts/check-backfill-isolation.sh
set -eu

FILE="deploy/compose.backfill.yml"
EXPECTED_NAME="penguinmilk-backfill"
ALLOW="infra/firewall/docker-postgres-allowlist.sh"
fail=0

if [ ! -f "$FILE" ]; then
    echo "건너뜀: $FILE 이 없다"
    exit 0
fi

# ① 배포 스크립트의 COMPOSE_FILE에 끼어들지 않았는가
for script in deploy/deploy-pm.sh deploy/deploy-pma.sh; do
    [ -f "$script" ] || continue
    if grep 'COMPOSE_FILE=' "$script" | grep -q 'compose.backfill.yml'; then
        echo "실패: $script 의 COMPOSE_FILE에 compose.backfill.yml이 들어 있다."
        echo "       배포가 백필 컨테이너를 자기 것으로 보고 재생성한다. 목록에서 뺀다."
        fail=1
    fi
done

# ② 프로젝트 이름이 본체와 다른가
actual_name=$(grep '^name:' "$FILE" | head -1 | sed 's/^name:[[:space:]]*//')
if [ "$actual_name" != "$EXPECTED_NAME" ]; then
    echo "실패: $FILE 의 name이 '$actual_name'이다. '$EXPECTED_NAME'이어야 한다."
    echo "       본체와 같은 프로젝트 이름을 쓰면 배포의 up -d가 이 컨테이너를 재생성한다."
    fail=1
fi

# 호스트 쪽 포트만 뽑는다. `"${BACKFILL_...:-127.0.0.1:7082}:7078"`에서 뒤의 7078은
# 컨테이너 포트라 본체와 같아야 정상이고, 겹치면 안 되는 것은 `:-` 뒤의 기본값이다.
HOST_PORTS=$(grep 'BACKFILL_SPARK' "$FILE" | sed -e 's/.*:-//' -e 's/}.*//' -e 's/.*://' | sort -u)

# ③ 드라이버 포트가 이미 쓰는 것과 겹치지 않는가
#    7078·7079 새벽 배치 · 7080·7081 상시 스트림(T054). 겹치면 바인드에 실패한다.
for taken in 7078 7079 7080 7081; do
    for got in $HOST_PORTS; do
        if [ "$got" = "$taken" ]; then
            echo "실패: 백필 드라이버의 호스트 포트 기본값이 $taken 이다. 이미 쓰는 포트다."
            echo "       7078·7079는 새벽 배치가, 7080·7081은 상시 스트림이 쓴다."
            fail=1
        fi
    done
done

# ④ 그 포트가 방화벽 허용 목록에 있는가 — 없으면 executor가 드라이버에 못 붙는다
if [ -f "$ALLOW" ]; then
    for port in $HOST_PORTS; do
        if ! grep '^PORTS=' "$ALLOW" | grep -q "$port"; then
            echo "실패: 백필이 쓰는 포트 $port 가 $ALLOW 의 PORTS에 없다."
            echo "       executor가 호스트에서 돌며 드라이버에 되붙으므로 열려 있어야 한다."
            fail=1
        fi
    done
fi

# ⑤ `chain.py`가 부르는 서비스가 백필 compose에 전부 있는가
#
# chain은 네 단계를 서로 다른 컨테이너에 `docker exec`로 넣는다. 사본 목록에서 하나라도
# 빠지면 그 단계에서 `No such container`로 죽는데, **가드·예산 계산을 다 지나고 나서**
# 죽는다. 2026-09-15에 `collector-news-gdelt`가 빠진 채로 착수해서 첫 청크에서 멈췄다.
CHAIN="ai/backfill/chain.py"
if [ -f "$CHAIN" ]; then
    for svc in $(grep -oE 'docker_exec\(\s*"[a-z-]+"' "$CHAIN" | grep -oE '"[a-z-]+"' | tr -d '"' | sort -u); do
        if ! grep -qE "^  ${svc}:" "$FILE"; then
            echo "실패: chain.py가 부르는 '${svc}'가 $FILE 에 없다."
            echo "       그 단계에서 'No such container'로 죽는다. 사본을 더한다."
            fail=1
        fi
    done
    # 아카이브 단계는 `docker_exec` 호출이 여러 줄에 걸쳐 있어 위 정규식에 안 잡힌다.
    for svc in collector-news-gdelt report-generate; do
        if grep -q "\"${svc}\"," "$CHAIN" && ! grep -qE "^  ${svc}:" "$FILE"; then
            echo "실패: chain.py가 부르는 '${svc}'가 $FILE 에 없다."
            fail=1
        fi
    done
fi

# ⑥ 컨테이너 이름으로 된 주소를 쓰면서 본체 네트워크에 안 붙어 있지는 않은가
#
# `.env`의 KAFKA_BOOTSTRAP_SERVERS·POSTGRES_HOST·REDIS_HOST는 컨테이너 이름이라 본체
# 네트워크에서만 풀린다. 이 파일이 그 값을 쓰면서 자기 네트워크에 뜨면, 아카이브가 파일은
# 받아 놓고 **Kafka로 못 보내 조용히 멈춘다.** 2026-09-15 첫 착수가 그렇게 47분을 버렸다.
# 오류가 안 나고 느려지기만 해서 눈치채기 어렵다.
if grep -qE '\$\{(KAFKA_BOOTSTRAP_SERVERS|POSTGRES_HOST|REDIS_HOST)\}' "$FILE"; then
    if ! grep -qE '^\s+external:\s*true' "$FILE"; then
        echo "실패: $FILE 이 컨테이너 이름 주소를 쓰면서 본체 네트워크에 붙지 않는다."
        echo "       kafka·postgres·redis 이름이 안 풀려 단계가 조용히 멈춘다."
        echo "       networks.default 를 external: true 로 본체 네트워크에 붙인다."
        fail=1
    fi
fi

if [ "$fail" -ne 0 ]; then
    exit 1
fi
echo "백필 격리 확인: 프로젝트 '$EXPECTED_NAME' · COMPOSE_FILE 제외 · 호스트 포트 $(echo $HOST_PORTS | tr '\n' ' ')"
