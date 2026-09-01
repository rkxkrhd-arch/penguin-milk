#!/usr/bin/env bash
# Jenkins가 검증한 dev 커밋을 pm의 고정 release 디렉터리에 풀고 변경 서비스만 갱신한다.
set -euo pipefail

: "${GIT_COMMIT:?GIT_COMMIT is required}"

case "$GIT_COMMIT" in
  *[!0-9a-fA-F]*|'')
    echo "잘못된 commit SHA: $GIT_COMMIT" >&2
    exit 1
    ;;
esac

if [ "${#GIT_COMMIT}" -lt 7 ]; then
  echo "commit SHA가 너무 짧습니다: $GIT_COMMIT" >&2
  exit 1
fi

DEPLOY_ROOT="${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
RELEASE_ROOT="$DEPLOY_ROOT/releases"
SHARED_ROOT="$DEPLOY_ROOT/shared"
RELEASE_DIR="$RELEASE_ROOT/$GIT_COMMIT"
PROJECT_NAME="${PM_COMPOSE_PROJECT:-s15p21e103}"
HTTP_BASE_URL="${PM_HTTP_BASE_URL:-http://localhost}"
HTTP_BASE_URL="${HTTP_BASE_URL%/}"

mkdir -p "$RELEASE_ROOT" "$SHARED_ROOT"

if [ ! -f "$RELEASE_DIR/.release-complete" ]; then
  if [ -e "$RELEASE_DIR" ]; then
    echo "불완전한 release 디렉터리가 존재합니다: $RELEASE_DIR" >&2
    exit 1
  fi

  mkdir "$RELEASE_DIR"
  git archive "$GIT_COMMIT" | tar -x -C "$RELEASE_DIR"
  printf '%s\n' "$GIT_COMMIT" > "$RELEASE_DIR/.release-complete"
fi

if [ ! -f "$SHARED_ROOT/.env" ]; then
  echo "pm shared .env가 없어 배포를 중단합니다: $SHARED_ROOT/.env" >&2
  exit 1
fi
ln -sfn "$SHARED_ROOT/.env" "$RELEASE_DIR/.env"

mkdir -p "$SHARED_ROOT/certbot/www"

for shared_dir in data models; do
  mkdir -p "$SHARED_ROOT/$shared_dir"
  if [ ! -e "$RELEASE_DIR/$shared_dir" ]; then
    ln -s "$SHARED_ROOT/$shared_dir" "$RELEASE_DIR/$shared_dir"
  fi
done

cd "$RELEASE_DIR"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$RELEASE_DIR/docker-compose.yml:$RELEASE_DIR/deploy/compose.pm.yml"

docker compose --profile core config --quiet
docker compose --profile data config --quiet

is_running() {
  docker compose ps --status running --services | grep -qx "$1"
}

wait_http() {
  url="$1"
  label="$2"
  i=0
  until curl -fsSLk "$url" >/dev/null 2>&1; do
    i=$((i + 1))
    if [ "$i" -ge 30 ]; then
      echo "$label 확인 실패: $url" >&2
      return 1
    fi
    sleep 3
  done
}

bootstrapped=false
if ! is_running nginx; then
  echo "pm core 최초 기동"
  docker compose --profile core up -d --build nginx
  wait_http "$HTTP_BASE_URL/health" "pm core health"
  bootstrapped=true
fi

if [ "$bootstrapped" = false ] && [ "${BACKEND_CHANGED:-false}" = true ]; then
  bash deploy/switch-blue-green.sh
fi

if [ "$bootstrapped" = false ] && [ "${FRONTEND_CHANGED:-false}" = true ]; then
  docker compose build frontend
  docker compose up -d --no-deps frontend
  # Nginx 계약도 함께 바뀌면 새 upstream을 먼저 반영한 뒤 경로를 검사한다.
  # 그렇지 않으면 구 Nginx가 새 frontend의 이전 포트로 요청해 배포가 중단될 수 있다.
  if [ "${PLATFORM_CHANGED:-false}" != true ]; then
    wait_http "$HTTP_BASE_URL/" "pm frontend"
  fi
fi

if [ "$bootstrapped" = false ] && [ "${PLATFORM_CHANGED:-false}" = true ]; then
  # 새 release의 Nginx 설정을 임시 컨테이너에서 먼저 검사한 뒤 교체한다.
  docker compose run --rm --no-deps nginx nginx -t
  docker compose up -d --no-deps --force-recreate nginx
  wait_http "$HTTP_BASE_URL/health" "pm Nginx health"
  wait_http "$HTTP_BASE_URL/" "pm frontend route"
fi

if [ "${DATA_CHANGED:-false}" = true ]; then
  if docker compose --profile data config --services | grep -qx spark-client; then
    docker compose --profile data up -d --no-deps --force-recreate spark-client
  fi
fi

if [ "${AI_CHANGED:-false}" = true ]; then
  if docker compose --profile data config --services | grep -qx ai-batch; then
    ai_services="ai-batch report-generate collector-stream collector-batch"
    docker compose --profile data build $ai_services
    docker compose --profile data up -d --no-deps $ai_services

    if docker compose --profile data config --services | grep -qx scheduler; then
      docker compose --profile data build scheduler
      docker compose --profile data up -d --no-deps scheduler
    fi
  else
    echo "AI 서비스가 이 커밋에 없어 배포를 생략합니다."
  fi
fi

ln -sfn "$RELEASE_DIR" "$DEPLOY_ROOT/current"
echo "pm 배포 완료: $GIT_COMMIT"
