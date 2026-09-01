#!/usr/bin/env bash
# certbot renewal deploy hook: 갱신된 인증서를 Nginx가 다시 읽게 한다.
set -euo pipefail

DEPLOY_ROOT="${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
PROJECT_NAME="${PM_COMPOSE_PROJECT:-s15p21e103}"
CURRENT_RELEASE="$(readlink -f "$DEPLOY_ROOT/current")"

if [ -z "$CURRENT_RELEASE" ] || [ ! -f "$CURRENT_RELEASE/deploy/compose.pm.yml" ]; then
  echo "현재 pm 릴리스를 찾을 수 없습니다: $DEPLOY_ROOT/current" >&2
  exit 1
fi

cd "$CURRENT_RELEASE"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$CURRENT_RELEASE/docker-compose.yml:$CURRENT_RELEASE/deploy/compose.pm.yml"

docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
