#!/usr/bin/env bash
# certbot renewal deploy hook: 갱신된 인증서를 Nginx가 다시 읽게 한다. pm/pma 공용.
# 서버 역할은 인자 → PENGUINMILK_SERVER → shared .env의 PMA_NGINX_CONF 존재 여부 순으로 판별한다.
set -euo pipefail

DEPLOY_ROOT="${PENGUINMILK_DEPLOY_ROOT:-${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}}"
SHARED_ENV="$DEPLOY_ROOT/shared/.env"
CURRENT_RELEASE="$(readlink -f "$DEPLOY_ROOT/current")"

SERVER="${1:-${PENGUINMILK_SERVER:-}}"
if [ -z "$SERVER" ]; then
  if [ -f "$SHARED_ENV" ] && grep -q '^PMA_NGINX_CONF=' "$SHARED_ENV"; then
    SERVER=pma
  else
    SERVER=pm
  fi
fi

case "$SERVER" in
  pm)  OVERLAY="deploy/compose.pm.yml";  PROJECT_NAME="${PM_COMPOSE_PROJECT:-s15p21e103}" ;;
  pma) OVERLAY="deploy/compose.pma.yml"; PROJECT_NAME="${PMA_COMPOSE_PROJECT:-s15p21e103-pma}" ;;
  *) echo "알 수 없는 서버 역할: $SERVER" >&2; exit 2 ;;
esac

if [ -z "$CURRENT_RELEASE" ] || [ ! -f "$CURRENT_RELEASE/$OVERLAY" ]; then
  echo "현재 $SERVER 릴리스를 찾을 수 없습니다: $DEPLOY_ROOT/current" >&2
  exit 1
fi

cd "$CURRENT_RELEASE"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$CURRENT_RELEASE/docker-compose.yml:$CURRENT_RELEASE/$OVERLAY"

docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
