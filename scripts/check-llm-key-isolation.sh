#!/usr/bin/env sh
# 008 T026 · FR-011 · 헌법 IV — 언어 모델 API 키는 report-generate에만 있어야 한다.
#
# 007이 `ai/tests/test_llm_isolation.py`로 **소스** 쪽을 이미 강제한다(엔드포인트·키
# 문자열이 `ai/report/` 밖에 없는지). 그것으로 닫히지 않는 구멍이 하나 남는다 —
# compose가 실수로 키를 다른 서비스에 주입하면 소스 테스트는 통과하고 키는 그대로
# 새어 나간다. FR-011의 "기동 검사가 다른 컨테이너의 키 존재를 실패로 처리"가 이 부분이고
# 이 스크립트가 그것을 본다.
#
#   compose 모드(기본) — 컨테이너가 없어도 된다. CI lint 스테이지에서 돈다.
#                        `docker compose config`가 렌더링한 환경 변수를 읽는다.
#   runtime 모드        — 실제로 떠 있는 컨테이너의 환경 변수를 읽는다.
#                        compose 밖에서 누가 손으로 넣은 것까지 잡힌다.
#
# 사용법: sh scripts/check-llm-key-isolation.sh [compose|runtime|both]
set -eu

MODE="${1:-compose}"
PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"

# 키 이름은 원천이 바뀌면 함께 바뀐다. 2026-09-03에 007이 GMS 경유 Gemini로 옮기면서
# ANTHROPIC_API_KEY가 사라졌다 — 옛 이름도 남겨 둔다. 되살아나면 그것도 위반이다.
LLM_KEYS="GMS_KEY ANTHROPIC_API_KEY"
# 이 서비스만 키를 가져도 된다.
ALLOWED="report-generate"

failed=0

is_allowed() {
    for a in $ALLOWED; do
        if [ "$1" = "$a" ]; then
            return 0
        fi
    done
    return 1
}

check_compose() {
    echo "== compose 모드 — 렌더링된 환경 변수를 본다"
    # `config` 출력에서 서비스 블록별 환경 변수를 훑는다. 프로파일을 full로 두어
    # data·full 전용 서비스까지 전부 시야에 넣는다.
    rendered=$(docker compose --profile full config 2>/dev/null) || {
        echo "  !! compose config를 읽을 수 없다"
        return 1
    }

    # 서비스 이름은 2칸 들여쓰기, 그 아래 키는 더 깊은 들여쓰기다.
    svc=""
    found_any=0
    printf '%s\n' "$rendered" | while IFS= read -r line; do
        case "$line" in
            "  "[a-z]*":")
                svc=$(printf '%s' "$line" | sed 's/^  //; s/:$//')
                ;;
            *)
                for key in $LLM_KEYS; do
                    case "$line" in
                        *"$key"*)
                            # 주석이나 설명 문구가 아니라 실제 환경 변수 줄만 본다.
                            case "$line" in
                                *"$key:"*)
                                    val=$(printf '%s' "$line" | sed "s/.*$key: *//; s/^\"//; s/\"$//")
                                    if is_allowed "$svc"; then
                                        echo "  ok   $svc 에 $key (허용)"
                                    elif [ -z "$val" ]; then
                                        # env_file이 밀어 넣은 것을 environment로 눌러 둔 상태.
                                        # 값이 없으니 새어 나갈 것도 없다.
                                        echo "  차단 $svc 의 $key 는 빈 값 (env_file 무력화)"
                                    else
                                        echo "  !!   $svc 에 $key 값이 들어 있다 — FR-011 위반"
                                        echo "violation" >> /tmp/llm-iso-$$
                                    fi
                                    ;;
                            esac
                            ;;
                    esac
                done
                ;;
        esac
        found_any=1
    done

    if [ -f /tmp/llm-iso-$$ ]; then
        rm -f /tmp/llm-iso-$$
        return 1
    fi

    # 허용 서비스에 키가 아예 없으면 그것도 알린다 — "아무 데도 없어서 통과"를 막는다.
    if ! printf '%s\n' "$rendered" | grep -qE "GMS_KEY:|ANTHROPIC_API_KEY:"; then
        echo "  주의 어떤 서비스에도 LLM 키가 선언돼 있지 않다."
        echo "       격리는 지켜졌지만 report-generate가 LLM을 부를 수 없는 상태다."
    fi
    return 0
}

check_runtime() {
    echo "== runtime 모드 — 떠 있는 컨테이너를 본다 (프로젝트 $PROJECT)"
    names=$(docker ps --format '{{.Names}}' | grep "^${PROJECT}-" || true)
    if [ -z "$names" ]; then
        echo "  컨테이너가 없다 — 검사할 대상이 없다"
        return 0
    fi
    bad=0
    for c in $names; do
        # <project>-<service>-<n> 에서 서비스 이름만 떼어낸다.
        svc=$(printf '%s' "$c" | sed "s/^${PROJECT}-//; s/-[0-9]*$//")
        for key in $LLM_KEYS; do
            val=$(docker exec "$c" printenv "$key" 2>/dev/null) || continue
            if is_allowed "$svc"; then
                echo "  ok   $svc 에 $key (허용, ${#val}자)"
            elif [ -z "$val" ]; then
                echo "  차단 $svc 의 $key 는 빈 값"
            else
                echo "  !!   $svc 에 $key 값이 들어 있다(${#val}자) — FR-011 위반"
                bad=1
            fi
        done
    done
    [ "$bad" = 0 ] || return 1
    return 0
}

case "$MODE" in
    compose) check_compose || failed=1 ;;
    runtime) check_runtime || failed=1 ;;
    both)
        check_compose || failed=1
        check_runtime || failed=1
        ;;
    *)
        echo "사용법: $0 [compose|runtime|both]" >&2
        exit 2
        ;;
esac

if [ "$failed" != 0 ]; then
    echo "FR-011 위반 — 언어 모델 키는 $ALLOWED 에만 있어야 한다(헌법 IV)" >&2
    exit 1
fi
echo "LLM 키 격리 확인 완료 — 허용된 서비스에만 있다"
