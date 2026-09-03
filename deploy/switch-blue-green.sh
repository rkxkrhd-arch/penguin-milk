#!/usr/bin/env bash
# 대기 backend를 갱신하고 health 통과 후 Nginx upstream을 원자적으로 전환한다.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

RUNTIME_CONF="/etc/nginx/runtime/backend-upstream.conf"
BACKUP_CONF="/etc/nginx/runtime/backend-upstream.conf.rollback"
HEALTH_PATH="/health"
HTTP_BASE_URL="${PM_HTTP_BASE_URL:-http://localhost}"
HTTP_BASE_URL="${HTTP_BASE_URL%/}"
MAX_RETRIES=20
RETRY_INTERVAL=3

active_color() {
  docker compose exec -T nginx cat "$RUNTIME_CONF" \
    | sed -nE 's/.*backend-(blue|green):8080.*/\1/p'
}

standby_of() {
  [ "$1" = blue ] && echo green || echo blue
}

stop_failed_standby() {
  docker compose stop "backend-$STANDBY" >/dev/null 2>&1 || true
}

restore_upstream() {
  echo "Nginx upstream을 backend-$ACTIVE 상태로 원복합니다." >&2
  docker compose exec -T nginx cp "$BACKUP_CONF" "$RUNTIME_CONF"
  docker compose exec -T nginx nginx -t
  docker compose exec -T nginx nginx -s reload
  stop_failed_standby
}

ACTIVE="$(active_color)"
case "$ACTIVE" in
  blue|green) ;;
  *)
    echo "활성 backend 색상을 판별할 수 없습니다: '$ACTIVE'" >&2
    exit 1
    ;;
esac

STANDBY="$(standby_of "$ACTIVE")"

echo "현재 활성: backend-$ACTIVE / 배포 대상: backend-$STANDBY"

echo "[1/5] backend-$STANDBY 이미지 빌드·기동"
docker compose build "backend-$STANDBY"
docker compose up -d --no-deps "backend-$STANDBY"

STANDBY_CONTAINER_ID="$(docker compose ps -q "backend-$STANDBY")"
if [ -z "$STANDBY_CONTAINER_ID" ]; then
  echo "대기 backend 컨테이너를 찾을 수 없습니다: backend-$STANDBY" >&2
  exit 1
fi

echo "[2/5] backend-$STANDBY health 대기"
i=0
while true; do
  health_status="$(
    docker inspect \
      --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' \
      "$STANDBY_CONTAINER_ID" \
      2>/dev/null || echo missing
  )"

  if [ "$health_status" = healthy ]; then
    break
  fi

  case "$health_status" in
    exited|dead|missing)
      echo "대기 backend가 기동 중 종료됐습니다: $health_status" >&2
      docker logs --tail 100 "$STANDBY_CONTAINER_ID" >&2 || true
      stop_failed_standby
      exit 1
      ;;
  esac

  i=$((i + 1))
  if [ "$i" -ge "$MAX_RETRIES" ]; then
    echo "대기 backend health 실패($health_status) — 활성 backend-$ACTIVE는 유지합니다." >&2
    docker logs --tail 100 "$STANDBY_CONTAINER_ID" >&2 || true
    stop_failed_standby
    exit 1
  fi
  sleep "$RETRY_INTERVAL"
done

echo "[3/5] Nginx 설정 백업·교체·문법 검사"
docker compose exec -T nginx cp "$RUNTIME_CONF" "$BACKUP_CONF"
if ! docker compose exec -T nginx sh -c \
  "printf 'upstream backend {\\n    server backend-${STANDBY}:8080;\\n}\\n' > '$RUNTIME_CONF'"; then
  restore_upstream
  exit 1
fi

if ! docker compose exec -T nginx nginx -t; then
  restore_upstream
  exit 1
fi

echo "[4/5] Nginx reload"
if ! docker compose exec -T nginx nginx -s reload; then
  restore_upstream
  exit 1
fi

echo "[5/5] 전환 후 외부 health 확인"
if ! curl -fsS "${HTTP_BASE_URL}${HEALTH_PATH}" >/dev/null; then
  echo "전환 후 health 실패" >&2
  restore_upstream
  exit 1
fi

docker compose exec -T nginx rm -f "$BACKUP_CONF"
echo "전환 완료: 활성 backend-$STANDBY"
