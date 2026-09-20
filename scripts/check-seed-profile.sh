#!/usr/bin/env sh
# S15P21E103-172 · R-10 — 서버 배포에 목 seed 프로파일이 켜져 있으면 실패한다.
#
# 왜 검사가 필요한가: `seed` 프로파일은 `application-seed.yml`을 통해 Flyway 경로에
# `filesystem:/seed`를 더한다. 그 안의 `R__004_topics.sql`이 `TRUNCATE topic ... CASCADE`로
# 시작하고, `R__`은 **파일 내용이 바뀌면 다시 도는** 반복 실행 마이그레이션이다. 그래서
# 누가 목 데이터를 손보는 것만으로 운영 DB의 파이프라인 산출물이 통째로 지워진다.
#
# 2026-09-08에 실제로 그렇게 됐다 — MR !235가 목 토픽 8건을 추가하자 다음 기동에서
# `topic` 1,291건·`topic_article` 8,632건·`keyword` 7,556건이 목 30여 건으로 바뀌었다.
#
# 막는 것은 서버 오버레이의 오버라이드 두 줄이다. 그런데 그 두 줄은 지우기 쉽고
# 지워도 조용하다 — 로컬에서는 아무 증상이 없고 다음 배포와 기동에서야 데이터가 사라진다.
# 그래서 `check-llm-key-isolation.sh`(헌법 IV)와 같은 방식으로 렌더링을 검사한다.
#
# **pm과 pma 오버레이를 둘 다 본다** (S15P21E103-284). 처음에는 pm만 검사했고, 그 사이
# pma는 `core,seed`로 배포돼 있었다(2026-09-18 실측). 서버가 하나 늘면 여기 목록에 추가한다.
#
# 로컬 기본값(`core,seed`)은 옳다. 007 없이 화면을 띄우려면 목이 필요하고, README가
# "`.env` 없어도 그대로 실행됩니다"를 약속한다. 검사 대상은 **서버 오버레이를 얹은 결과**다.
#
# 사용법: sh scripts/check-seed-profile.sh
set -eu

BASE="docker-compose.yml"
OVERLAYS="deploy/compose.pm.yml deploy/compose.pma.yml"

# 검사하는 서비스. 목 seed를 적용하는 것은 Flyway를 도는 백엔드뿐이다.
SERVICES="backend-blue backend-green"

for f in $BASE $OVERLAYS; do
    if [ ! -f "$f" ]; then
        echo "compose 파일 없음: $f" >&2
        exit 1
    fi
done

# 오버레이는 서버 전용 변수를 참조한다(`HDFS_NAMENODE` 등). 값이 무엇이든 이 검사와
# 무관하므로 자리만 채운다 — 비워 두면 config가 경고만 내지만 명시하는 편이 읽기 쉽다.
: "${HDFS_NAMENODE:=check}"
: "${SPARK_DRIVER_HOST:=check}"
export HDFS_NAMENODE SPARK_DRIVER_HOST

failed=0
for overlay in $OVERLAYS; do
    rendered="$(docker compose -f "$BASE" -f "$overlay" --profile core config 2>/dev/null)" || {
        echo "docker compose config 실패($overlay) — 렌더링을 검사할 수 없다" >&2
        exit 1
    }

    for service in $SERVICES; do
        # 서비스 블록 하나만 잘라 낸다. 렌더링 결과는 두 칸 들여쓴 서비스 이름으로 시작하고
        # 다음 서비스(또는 최상위 키)에서 끝난다.
        profiles="$(
            printf '%s\n' "$rendered" \
                | sed -n "/^  ${service}:\$/,/^  [a-zA-Z0-9_-]*:\$/p" \
                | sed -n 's/^ *SPRING_PROFILES_ACTIVE: *//p' \
                | head -1
        )"

        if [ -z "$profiles" ]; then
            echo "위반 — $overlay: $service 에 SPRING_PROFILES_ACTIVE가 없다." >&2
            echo "        프로파일이 비면 application-seed.yml은 안 읽히지만, 값이 사라진 것" >&2
            echo "        자체가 오버라이드가 깨졌다는 신호다. 확인이 필요하다." >&2
            failed=1
            continue
        fi

        # `core,seed` · `seed` · `core,seed,foo` 모두 잡는다. 쉼표로 갈라 정확히 비교한다 —
        # `seeded` 같은 이름이 생겼을 때 부분 일치로 오탐하지 않는다.
        old_ifs="$IFS"
        IFS=','
        for p in $profiles; do
            # 앞뒤 공백 제거
            p="$(printf '%s' "$p" | tr -d ' ')"
            if [ "$p" = "seed" ]; then
                echo "위반 — $overlay: $service 가 seed 프로파일로 배포된다 (렌더링: $profiles)." >&2
                echo "        목 seed의 TRUNCATE가 운영 데이터를 지운다(S15P21E103-172)." >&2
                echo "        $overlay 의 SPRING_PROFILES_ACTIVE: core 를 확인하라." >&2
                failed=1
            fi
        done
        IFS="$old_ifs"
    done
done

if [ "$failed" -ne 0 ]; then
    exit 1
fi

echo "seed 프로파일 격리 검사 통과 — $OVERLAYS 의 $SERVICES 전부 목 seed 없이 배포된다"
