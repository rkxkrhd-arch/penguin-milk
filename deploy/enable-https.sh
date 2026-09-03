#!/usr/bin/env bash
# HTTP core가 정상 기동한 서버(pm 또는 pma)에서 Let's Encrypt 인증서를 발급하고 HTTPS로 전환한다.
# 사용법: bash deploy/enable-https.sh pm|pma   (TLS_DOMAIN·TLS_EMAIL·*_DEPLOY_ROOT로 재정의 가능)
# pm/pma 차이는 도메인·오버레이·프로젝트명·nginx 설정 변수·전환 후 확인 경로(/jenkins/는 pm만)뿐이다.
set -euo pipefail

SERVER="${1:-${PENGUINMILK_SERVER:-}}"
case "$SERVER" in
  pm)
    DOMAIN="${TLS_DOMAIN:-j15e103.p.ssafy.io}"
    DEPLOY_ROOT="${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
    PROJECT_NAME="${PM_COMPOSE_PROJECT:-s15p21e103}"
    OVERLAY="deploy/compose.pm.yml"
    NGINX_CONF_VAR="PM_NGINX_CONF"
    HTTPS_CONF="./nginx/pm/https.conf"
    EXTRA_CHECK_PATH="/jenkins/login"
    ;;
  pma)
    DOMAIN="${TLS_DOMAIN:-j15e103a.p.ssafy.io}"
    DEPLOY_ROOT="${PMA_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
    PROJECT_NAME="${PMA_COMPOSE_PROJECT:-s15p21e103-pma}"
    OVERLAY="deploy/compose.pma.yml"
    NGINX_CONF_VAR="PMA_NGINX_CONF"
    HTTPS_CONF="./nginx/pma/https.conf"
    EXTRA_CHECK_PATH=""
    ;;
  *)
    echo "사용법: $0 pm|pma" >&2
    exit 2
    ;;
esac

SHARED_ENV="$DEPLOY_ROOT/shared/.env"
WEBROOT="$DEPLOY_ROOT/shared/certbot/www"
CHALLENGE_DIR="$WEBROOT/.well-known/acme-challenge"
CURRENT_RELEASE="$(readlink -f "$DEPLOY_ROOT/current")"

wait_https() {
  path="$1"
  label="$2"
  attempt=0

  until curl --fail --silent --show-error \
    --resolve "$DOMAIN:443:127.0.0.1" \
    "https://$DOMAIN$path" >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 30 ]; then
      echo "$label 확인 실패: https://$DOMAIN$path" >&2
      return 1
    fi
    sleep 2
  done
}

if [ -z "$CURRENT_RELEASE" ] || [ ! -f "$CURRENT_RELEASE/docker-compose.yml" ]; then
  echo "현재 $SERVER 릴리스를 찾을 수 없습니다: $DEPLOY_ROOT/current" >&2
  exit 1
fi

if [ ! -f "$SHARED_ENV" ]; then
  echo "$SERVER shared .env를 찾을 수 없습니다: $SHARED_ENV" >&2
  exit 1
fi

if ! command -v certbot >/dev/null 2>&1; then
  echo "certbot이 설치되지 않았습니다. 먼저 sudo apt install certbot을 실행하세요." >&2
  exit 1
fi

if [ -z "${TLS_EMAIL:-}" ]; then
  read -r -p "Let's Encrypt 알림 이메일: " TLS_EMAIL
fi

# 발급 전에 외부 → nginx → webroot 경로가 실제로 통하는지 먼저 확인한다(ufw 80·DNS·nginx http.conf).
mkdir -p "$CHALLENGE_DIR"
PROBE="penguinmilk-tls-$RANDOM-$RANDOM"
printf '%s\n' "$PROBE" > "$CHALLENGE_DIR/$PROBE"

if [ "$(curl -fsS --resolve "$DOMAIN:80:127.0.0.1" \
  "http://$DOMAIN/.well-known/acme-challenge/$PROBE")" != "$PROBE" ]; then
  rm -f "$CHALLENGE_DIR/$PROBE"
  echo "ACME webroot 외부 검증에 실패했습니다." >&2
  exit 1
fi
rm -f "$CHALLENGE_DIR/$PROBE"

sudo certbot certonly \
  --webroot \
  --webroot-path "$WEBROOT" \
  --domain "$DOMAIN" \
  --email "$TLS_EMAIL" \
  --agree-tos \
  --no-eff-email \
  --non-interactive

cd "$CURRENT_RELEASE"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$CURRENT_RELEASE/docker-compose.yml:$CURRENT_RELEASE/$OVERLAY"
export "$NGINX_CONF_VAR=$HTTPS_CONF"

docker compose --profile core config --quiet
docker compose run --rm --no-deps nginx nginx -t
docker compose up -d --no-deps --force-recreate nginx

wait_https /health "$SERVER HTTPS health"
if [ -n "$EXTRA_CHECK_PATH" ]; then
  wait_https "$EXTRA_CHECK_PATH" "$SERVER HTTPS $EXTRA_CHECK_PATH"
fi

# 다음 배포부터 https.conf가 기본이 되도록 shared .env에 기록한다.
if grep -q "^$NGINX_CONF_VAR=" "$SHARED_ENV"; then
  sed -i "s#^$NGINX_CONF_VAR=.*#$NGINX_CONF_VAR=$HTTPS_CONF#" "$SHARED_ENV"
else
  printf '\n%s=%s\n' "$NGINX_CONF_VAR" "$HTTPS_CONF" >> "$SHARED_ENV"
fi

# certbot 자동 갱신 후 nginx가 새 인증서를 읽게 하는 hook. 서버 역할은 hook이 shared .env에서 판별한다.
sudo install -m 0755 \
  "$CURRENT_RELEASE/deploy/reload-nginx-after-cert-renewal.sh" \
  /etc/letsencrypt/renewal-hooks/deploy/reload-penguinmilk-nginx

echo "$SERVER HTTPS 전환 완료: https://$DOMAIN/"
