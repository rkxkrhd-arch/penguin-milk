#!/usr/bin/env bash
# pma(발표·실서버)에서 실행된다. 1단계는 core 프로파일만 — kafka·collector·spark-client는 최종 단계(T048)에, AI 배치·관측은 끝까지 pm 전용(adr/0001 2026-09-02, 008 FR-024).
#
# pm과 결정적으로 다른 점: pma에는 git 레포가 없다.
# Jenkins가 `git archive`로 검증된 커밋만 SSH로 풀어 넣은 뒤 이 스크립트를 호출한다.
# 그래서 이 스크립트는 "릴리스 디렉터리가 이미 완성돼 있다"는 전제에서 시작하고,
# 없으면 스스로 만들지 않고 실패한다 — 배포물과 검증된 커밋이 어긋나는 걸 막기 위해서다.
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

DEPLOY_ROOT="${PMA_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
RELEASE_ROOT="$DEPLOY_ROOT/releases"
SHARED_ROOT="$DEPLOY_ROOT/shared"
RELEASE_DIR="$RELEASE_ROOT/$GIT_COMMIT"
PROJECT_NAME="${PMA_COMPOSE_PROJECT:-s15p21e103-pma}"
HTTP_BASE_URL="${PMA_HTTP_BASE_URL:-http://localhost}"
HTTP_BASE_URL="${HTTP_BASE_URL%/}"

if [ ! -f "$RELEASE_DIR/.release-complete" ]; then
  echo "릴리스가 전송되지 않았습니다: $RELEASE_DIR" >&2
  echo "Jenkins deploy 스테이지가 git archive 전송에 실패했을 수 있습니다." >&2
  exit 1
fi

if [ ! -f "$SHARED_ROOT/.env" ]; then
  echo "pma shared .env가 없어 배포를 중단합니다: $SHARED_ROOT/.env" >&2
  exit 1
fi
ln -sfn "$SHARED_ROOT/.env" "$RELEASE_DIR/.env"

mkdir -p "$SHARED_ROOT/certbot/www"

cd "$RELEASE_DIR"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$RELEASE_DIR/docker-compose.yml:$RELEASE_DIR/deploy/compose.pma.yml"
# switch-blue-green.sh는 pm/pma 공용이다. 외부 health 확인 주소만 이 변수로 받으므로
# pma에서도 같은 스크립트를 고치지 않고 그대로 쓴다.
export PM_HTTP_BASE_URL="$HTTP_BASE_URL"

docker compose --profile core config --quiet

# 파이프 오른쪽의 `grep -q`는 첫 매치에서 즉시 끝나며 파이프를 닫는다. 그러면 왼쪽
# `docker compose`가 SIGPIPE로 죽고, `set -o pipefail`이 그 실패를 파이프라인 결과로
# 올려 조건이 조용히 거짓이 된다 — 2026-09-03 배포에서 redis-exporter가 실제로 이렇게
# 누락됐다(같은 조건을 8회 돌려 3회 실패 재현). 목록을 먼저 변수에 담고 파이프 없이
# heredoc으로 읽어, grep의 조기 종료가 상류에 영향을 주지 않게 한다.
has_line() {
  grep -Fxq -- "$1" <<EOF
$2
EOF
}

is_running() {
  has_line "$1" "$(docker compose ps --status running --services)"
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
  echo "pma core 최초 기동"
  # nginx만 올리면 그 depends_on(blue·frontend)만 따라 올라오고 backend-green이 빠진다.
  # Blue-Green은 대기 쪽이 상시 떠 있어야 성립한다(adr/0001, 008 FR-014).
  docker compose --profile core up -d --build
  wait_http "$HTTP_BASE_URL/health" "pma core health"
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
    wait_http "$HTTP_BASE_URL/" "pma frontend"
  fi
fi

if [ "$bootstrapped" = false ] && [ "${PLATFORM_CHANGED:-false}" = true ]; then
  # 새 release의 Nginx 설정을 임시 컨테이너에서 먼저 검사한 뒤 교체한다.
  docker compose run --rm --no-deps nginx nginx -t
  docker compose up -d --no-deps --force-recreate nginx
  wait_http "$HTTP_BASE_URL/health" "pma Nginx health"
  wait_http "$HTTP_BASE_URL/" "pma frontend route"
fi

ln -sfn "$RELEASE_DIR" "$DEPLOY_ROOT/current"
echo "pma 배포 완료: $GIT_COMMIT"
