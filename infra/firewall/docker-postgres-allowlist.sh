#!/usr/bin/env bash
# 008 T063 — 사설망에 공개한 포트(PostgreSQL 5432 · Kafka EXTERNAL 9094 ·
# Spark 드라이버 7078/7079·7080/7081)를 pma 한 대에만 허용한다.
#
# ## 왜 ufw로는 안 되는가
#
# `ufw allow from <ip> to any port 5432`는 이 경우 **아무 일도 하지 않는다.** Docker가
# 공개한 포트로 오는 패킷은 PREROUTING에서 DNAT된 뒤 **FORWARD**를 지나가고, ufw의
# 규칙은 **INPUT**에 있다. 그래서 ufw의 기본 거부도, 출처 제한도 그 패킷을 보지 못한다.
# 2026-09-03 pm에서 확인했다 — `DOCKER-USER` 체인이 비어 있고 `/etc/ufw/after.rules`에
# ufw-docker 연동도 없다. ufw 규칙만 넣고 "pma만 허용"이라고 적으면 실제로는 사설망
# /20 전체에 열려 있게 된다.
#
# 실제로 막히는 자리는 `DOCKER-USER`다. Docker가 FORWARD 맨 앞에서 이 체인으로 보내고,
# 재시작해도 체인 자체는 비우지 않는다(규칙은 재부팅 때 사라진다 — 아래 지속성 참고).
#
# ## 컨테이너끼리의 통신을 끊지 않도록 인터페이스로 좁힌다
#
# `--dport 5432`만으로 DROP하면 backend → postgres 같은 컨테이너 사이 통신까지 끊긴다
# (그것도 브리지 사이 FORWARD를 지난다). 그래서 **밖에서 들어온 것만**(`-i <외부 NIC>`)
# 거른다. 호스트 자신이 만든 패킷은 FORWARD를 지나지 않으므로 pm의 NodeManager는
# 이 규칙과 무관하게 붙는다.
#
# 실행: sudo ./docker-postgres-allowlist.sh [apply|status|remove]
#
# ## 실행 비트가 필수다
#
# `docker-postgres-allowlist.service`의 `ExecStart`가 이 파일을 직접 부른다. git에
# 실행 비트가 없으면 릴리스에도 없고, 유닛이 `status=203/EXEC`로 실패한다 —
# **규칙이 재부팅 후 복원되지 않아 5432·9094·7078~7081이 사설망에 그대로 열린다.**
# 2026-09-04에 pm에서 실제로 그 상태였다(T054 배포 중 발견). 수동 실행이 성공해서
# 겉으로는 멀쩡해 보이는 것이 함정이다 — `systemctl restart`로 확인해야 드러난다.
set -euo pipefail

EXT_IF="${EXT_IF:-ens5}"
# 공백으로 구분한 목록. 5432 = PostgreSQL, 9094 = Kafka EXTERNAL 리스너.
# 둘 다 호스트에서 도는 YARN executor 때문에 사설망에 열려 있다(T063).
#
# 7078/7079 = 새벽 배치 Spark 드라이버, 7080/7081 = 상시 스트림 드라이버(T054),
# 7082/7083 = 백필 전용 드라이버(009 T015 · S15P21E103-243). 백필은 배포가 죽이지
# 못하도록 별도 프로젝트로 사본을 띄우는데, 드라이버 포트가 겹치면 바인드에 실패한다.
# 넷 다 컨테이너 안 드라이버를 pma의 NodeManager가 되찾아오려고 사설 IP로 공개한
# 것이라 5432·9094와 사정이 같다. **T063에서 7078/7079가 빠져 있었다** — 스트림
# 드라이버를 더하면서 같은 구멍이 둘 더 생기므로 넷을 함께 넣는다. 출처는 아래
# ALLOW_FROM(pma)뿐이고, pm 자신의 NodeManager는 호스트가 만든 패킷이라 FORWARD를
# 지나지 않아 이 규칙과 무관하게 붙는다(위 "인터페이스로 좁힌다" 참고).
#
# 3100 = Loki(S15P21E103-171). pma의 Alloy가 컨테이너 로그를 pm의 Loki로 밀어 넣어야 해서
# 사설 IP에 공개한다. pm 자신의 Grafana와 Alloy는 compose 네트워크 안에서
# `http://loki:3100`으로 붙으므로 이 공개 포트를 거치지 않는다. 다시 말해 이
# 포트를 쓰는 것은 pma 한 대뿐이고, 아래 ALLOW_FROM이 정확히 그 한 대다.
PORTS="${PORTS:-5432 9094 7078 7079 7080 7081 7082 7083 3100}"
# 허용할 출처. 공백으로 여러 개 줄 수 있다.
ALLOW_FROM="${ALLOW_FROM:-172.26.7.47}"
CHAIN="DOCKER-USER"

need_root() {
    if [ "$(id -u)" -ne 0 ]; then
        echo "!! root로 실행해야 한다 (sudo)" >&2
        exit 2
    fi
}

# 같은 규칙을 두 번 넣지 않는다. `-C`는 있으면 0, 없으면 1을 준다.
has_rule() {
    iptables -C "$CHAIN" "$@" 2>/dev/null
}

drop_args() {
    printf '%s
' -i "$EXT_IF" -p tcp --dport "$1"         -m comment --comment "008 T063 deny-by-default $1" -j DROP
}

accept_args() {
    printf '%s
' -i "$EXT_IF" -s "$2" -p tcp --dport "$1"         -m comment --comment "008 T063 allow $2 -> $1" -j ACCEPT
}

apply() {
    need_root
    for port in $PORTS; do
        # 순서가 규칙의 뜻을 정한다 — DROP을 먼저 넣고 ACCEPT를 그 **위에** 끼운다.
        mapfile -t d < <(drop_args "$port")
        if ! has_rule "${d[@]}"; then
            iptables -I "$CHAIN" 1 "${d[@]}"
            echo "기본 거부 삽입: $EXT_IF 로 들어오는 $port"
        else
            echo "기본 거부 이미 있음: $port"
        fi
        for src in $ALLOW_FROM; do
            mapfile -t a < <(accept_args "$port" "$src")
            if ! has_rule "${a[@]}"; then
                iptables -I "$CHAIN" 1 "${a[@]}"
                echo "허용 삽입: $src → $port"
            else
                echo "허용 이미 있음: $src → $port"
            fi
        done
    done
    status
}

remove() {
    need_root
    for port in $PORTS; do
        for src in $ALLOW_FROM; do
            mapfile -t a < <(accept_args "$port" "$src")
            while has_rule "${a[@]}"; do iptables -D "$CHAIN" "${a[@]}"; done
        done
        mapfile -t d < <(drop_args "$port")
        while has_rule "${d[@]}"; do iptables -D "$CHAIN" "${d[@]}"; done
    done
    echo "규칙 제거 완료 — 포트가 다시 사설망 전체에 열린다. 공개 자체를 닫으려면"
    echo "POSTGRES_PUBLISHED_PORT를 127.0.0.1:5432로 되돌리고 postgres를 재생성한다."
    status
}

status() {
    echo "--- $CHAIN ---"
    iptables -L "$CHAIN" -n --line-numbers 2>/dev/null || {
        echo "체인을 읽을 수 없다 — root가 필요하다" >&2
        return 1
    }
}

case "${1:-apply}" in
    apply)  apply ;;
    remove) remove ;;
    status) status ;;
    *) echo "사용: $0 [apply|status|remove]" >&2; exit 2 ;;
esac
