#!/usr/bin/env bash
# 블루-그린 전환 스크립트 (Cushion arch/infra.md §8)
#
# 지금(로컬): 이 스크립트를 그대로 실행해서 전환 절차를 리허설·검증한다.
# 나중(서버): CI의 deploy 잡이 SSH로 서버에 접속해 이 스크립트를 그대로 실행한다.
#   즉 로컬에서 검증한 로직이 EC2 도착 후에도 수정 없이 재사용된다.
#
# 절차 (infra.md §8 그대로): 대기 쪽 배포 → /health 통과 확인 → nginx upstream
# 교체 → reload → 이전 활성은 다음 배포의 대기로 남는다.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

NGINX_CONF="nginx/conf.d/default.conf"
HEALTH_PATH="/health"
MAX_RETRIES=20
RETRY_INTERVAL=3

active_color() {
  grep -E '^\s*server backend-(blue|green):8080;' "$NGINX_CONF" \
    | grep -v '^\s*#' \
    | sed -E 's/.*backend-(blue|green):8080.*/\1/'
}

standby_of() {
  [ "$1" = "blue" ] && echo "green" || echo "blue"
}

port_of() {
  [ "$1" = "blue" ] && echo "18080" || echo "18081"
}

ACTIVE=$(active_color)
STANDBY=$(standby_of "$ACTIVE")
STANDBY_PORT=$(port_of "$STANDBY")

echo "현재 활성: backend-$ACTIVE / 대기: backend-$STANDBY (포트 $STANDBY_PORT)"

echo "[1/4] 대기(backend-$STANDBY)에 새 버전 빌드·기동"
docker compose build "backend-$STANDBY"
docker compose up -d --no-deps "backend-$STANDBY"

echo "[2/4] backend-$STANDBY 헬스체크 대기 (최대 $((MAX_RETRIES * RETRY_INTERVAL))초)"
i=0
until curl -fsS "http://localhost:${STANDBY_PORT}${HEALTH_PATH}" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge "$MAX_RETRIES" ]; then
    echo "실패: backend-$STANDBY 헬스체크 통과 못 함. 전환 취소, 활성은 backend-$ACTIVE 그대로 유지." >&2
    exit 1
  fi
  sleep "$RETRY_INTERVAL"
done
echo "backend-$STANDBY 헬스체크 통과"

echo "[3/4] nginx upstream 전환: backend-$ACTIVE -> backend-$STANDBY"
sed -E -i \
  -e "s/^([[:space:]]*)server backend-${ACTIVE}:8080;.*/\1# server backend-${ACTIVE}:8080;      # 대기/" \
  -e "s/^([[:space:]]*)# server backend-${STANDBY}:8080;.*/\1server backend-${STANDBY}:8080;   # 활성/" \
  "$NGINX_CONF"
docker compose exec nginx nginx -s reload

echo "[4/4] 전환 후 확인"
if curl -fsS "http://localhost${HEALTH_PATH}" >/dev/null; then
  echo "전환 완료: 활성 = backend-$STANDBY. 이전 활성(backend-$ACTIVE)은 다음 배포의 대기로 유지됩니다."
else
  echo "경고: 전환 후 /health 실패. 즉시 확인 필요." >&2
  exit 1
fi
