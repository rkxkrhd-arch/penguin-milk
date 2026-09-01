#!/usr/bin/env bash
# pm의 HTTP core가 정상 기동한 뒤 Let's Encrypt 인증서를 발급하고 HTTPS로 전환한다.
set -euo pipefail

DOMAIN="${TLS_DOMAIN:-j15e103.p.ssafy.io}"
DEPLOY_ROOT="${PM_DEPLOY_ROOT:-/home/ubuntu/penguinmilk-deploy}"
PROJECT_NAME="${PM_COMPOSE_PROJECT:-s15p21e103}"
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
  echo "현재 pm 릴리스를 찾을 수 없습니다: $DEPLOY_ROOT/current" >&2
  exit 1
fi

if [ ! -f "$SHARED_ENV" ]; then
  echo "pm shared .env를 찾을 수 없습니다: $SHARED_ENV" >&2
  exit 1
fi

if ! command -v certbot >/dev/null 2>&1; then
  echo "certbot이 설치되지 않았습니다. 먼저 sudo apt install certbot을 실행하세요." >&2
  exit 1
fi

if [ -z "${TLS_EMAIL:-}" ]; then
  read -r -p "Let's Encrypt 알림 이메일: " TLS_EMAIL
fi

mkdir -p "$CHALLENGE_DIR"
PROBE="jenkins-tls-$RANDOM-$RANDOM"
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
export COMPOSE_FILE="$CURRENT_RELEASE/docker-compose.yml:$CURRENT_RELEASE/deploy/compose.pm.yml"
export PM_NGINX_CONF=./nginx/pm/https.conf

docker compose --profile core config --quiet
docker compose run --rm --no-deps nginx nginx -t
docker compose up -d --no-deps --force-recreate nginx

wait_https /health "pm HTTPS health"
wait_https /jenkins/login "pm HTTPS Jenkins"

if grep -q '^PM_NGINX_CONF=' "$SHARED_ENV"; then
  sed -i 's#^PM_NGINX_CONF=.*#PM_NGINX_CONF=./nginx/pm/https.conf#' "$SHARED_ENV"
else
  printf '\nPM_NGINX_CONF=./nginx/pm/https.conf\n' >> "$SHARED_ENV"
fi

sudo install -m 0755 \
  "$CURRENT_RELEASE/deploy/reload-nginx-after-cert-renewal.sh" \
  /etc/letsencrypt/renewal-hooks/deploy/reload-penguinmilk-nginx

echo "pm HTTPS 전환 완료: https://$DOMAIN/jenkins/"
