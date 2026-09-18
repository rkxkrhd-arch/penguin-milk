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
RETRY_INTERVAL=3
# 대기 상한을 상수로 두지 않는다. 2026-09-18 pm 배포가 여기서 죽었다 — docker-compose.yml이
# 백엔드 healthcheck의 start_period를 60초에서 180초로 늘렸는데(같은 날 dev #205 수정),
# 이 스크립트는 자기 상수 20회 × 3초 = 60초로 판정해 아직 뜨는 중인(`starting`) JVM을
# 60초 만에 멈춰 세웠다(137). 컨테이너는 살아 있었고 마지막 로그는 Hibernate 초기화였다.
# 두 시간표가 한 파일에서 나오지 않는 한 같은 어긋남은 되풀이되므로, 상한은 아래
# health_deadline_seconds가 기동한 컨테이너의 healthcheck 설정에서 직접 읽어 계산한다.
# 값이 없을 때만 이 기본값을 쓴다.
FALLBACK_DEADLINE=240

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

# Docker가 healthy/unhealthy를 판정하는 데 쓰는 창 전체를 기다린다:
#   start_period(기동 유예) + retries × (interval + timeout).
# 유예 중의 실패는 Docker가 세지 않으므로 이 창이 끝나기 전에 스크립트가 먼저 포기하면
# 살아 있는 컨테이너를 죽이는 것이 된다.
# Duration 필드를 그대로 찍으면 `3m0s` 같은 문자열이 나오므로 `.Nanoseconds`로 정수를 받아
# 초로 내린다(pm Docker 29.7.2 실측: 180000000000 5000000000 3000000000 10).
health_deadline_seconds() {
  spec="$(docker inspect \
    --format '{{if .Config.Healthcheck}}{{.Config.Healthcheck.StartPeriod.Nanoseconds}} {{.Config.Healthcheck.Interval.Nanoseconds}} {{.Config.Healthcheck.Timeout.Nanoseconds}} {{.Config.Healthcheck.Retries}}{{end}}' \
    "$1" 2>/dev/null || true)"
  set -- $spec
  if [ "$#" -ne 4 ]; then
    echo "$FALLBACK_DEADLINE"
    return
  fi
  start_period=$(( ${1:-0} / 1000000000 ))
  interval=$(( ${2:-0} / 1000000000 ))
  timeout=$(( ${3:-0} / 1000000000 ))
  retries=${4:-0}
  # compose가 값을 비우면 Docker 기본값(interval 30s, timeout 30s, retries 3)이 든다.
  [ "$interval" -gt 0 ] || interval=30
  [ "$timeout" -gt 0 ] || timeout=30
  [ "$retries" -gt 0 ] || retries=3
  deadline=$(( start_period + retries * (interval + timeout) ))
  if [ "$deadline" -lt "$FALLBACK_DEADLINE" ]; then
    deadline="$FALLBACK_DEADLINE"
  fi
  echo "$deadline"
}

DEADLINE_SECONDS="$(health_deadline_seconds "$STANDBY_CONTAINER_ID")"
MAX_RETRIES=$(( (DEADLINE_SECONDS + RETRY_INTERVAL - 1) / RETRY_INTERVAL ))

echo "[2/5] backend-$STANDBY health 대기 (최대 ${DEADLINE_SECONDS}초 — 컨테이너 healthcheck 창 기준)"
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
  # Jenkins 콘솔에 진행 중임을 남긴다. 3분 가까이 줄이 없으면 멈춘 것처럼 보인다.
  if [ $((i % 10)) -eq 0 ]; then
    echo "  ... ${health_status}, $((i * RETRY_INTERVAL))초 경과 / ${DEADLINE_SECONDS}초"
  fi
  if [ "$i" -ge "$MAX_RETRIES" ]; then
    echo "대기 backend health 실패($health_status, ${DEADLINE_SECONDS}초 초과) — 활성 backend-$ACTIVE는 유지합니다." >&2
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
