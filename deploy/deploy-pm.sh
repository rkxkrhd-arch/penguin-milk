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

# 아래 서비스 존재 검사가 공유한다. 배포 중에 프로파일 정의가 바뀌지 않으므로 한 번 읽어 둔다.
DATA_SERVICES="$(docker compose --profile data config --services)"
FULL_SERVICES="$(docker compose --profile full config --services)"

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
  echo "pm core 최초 기동"
  # nginx만 올리면 그 depends_on(blue·frontend)만 따라 올라오고 backend-green이 빠진다.
  # Blue-Green은 대기 쪽이 상시 떠 있어야 성립한다(adr/0001, 008 FR-014).
  docker compose --profile core up -d --build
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

# pm은 파이프라인 실행 서버라 Kafka가 상시 떠 있어야 한다(008 FR-024).
# 아래 data 서비스들은 --no-deps로 올라오므로 브로커를 여기서 따로 보장한다 —
# 그러지 않으면 collector·스트림 잡이 붙을 브로커가 영영 뜨지 않는다(T046).
if has_line kafka "$DATA_SERVICES"; then
  docker compose --profile data up -d kafka
  # 채널 5개 생성은 1회용 잡이다. --if-not-exists라 매 배포에 다시 돌려도 안전하다(FR-006).
  if has_line kafka-init "$DATA_SERVICES"; then
    docker compose --profile data up -d kafka-init
  fi
fi

if [ "${DATA_CHANGED:-false}" = true ]; then
  if has_line spark-client "$DATA_SERVICES"; then
    # --build: spark-client는 이제 자체 빌드다(infra/spark-client/Dockerfile — psycopg 추가).
    # 이미지 기반이던 때에도 무해했고, 빼면 새 레이어가 pm에 영영 안 간다.
    docker compose --profile data up -d --no-deps --force-recreate --build spark-client
  fi
fi

if [ "${AI_CHANGED:-false}" = true ]; then
  if has_line ai-batch "$DATA_SERVICES"; then
    # 스케줄러가 docker exec로 부르는 잡 컨테이너들이다(대기 entrypoint).
    # 상시 수집기 4종과 stream-realtime은 여기가 아니라 아래 상주 루프가 맡는다 —
    # ai/가 안 바뀐 배포에서도 떠 있어야 하기 때문이다(008 T054).
    ai_services="ai-batch report-generate collector-batch"
    # 대표 하나를 먼저 짓는다(S15P21E103-201). ai-batch와 collector-batch는 ai/Dockerfile을,
    # report-generate는 report/Dockerfile을 쓰지만 셋 다 빌드 컨텍스트가 `./ai`다. 한꺼번에
    # 넘기면 compose가 동시에 지어, 캐시에 없는 첫 단계부터는 아무도 아직 커밋하지 않은 탓에
    # 셋이 각자 컨테이너를 띄워 같은 레이어를 따로 만든다. 대표가 끝난 뒤에 부르면 나머지는
    # 그것을 그대로 쓴다. 실측 근거는 Jenkinsfile의 같은 블록 주석에 있다.
    #
    # 아래 상주 루프는 처음부터 서비스마다 따로 부르므로(S15P21E103-200) 이 문제가 없었다 —
    # dev #56 deploy 스테이지에서 수집기 여섯이 전부 같은 이미지 ID로 나온 것이 그 증거다.
    docker compose --profile data build ai-batch
    docker compose --profile data build report-generate collector-batch
    docker compose --profile data up -d --no-deps $ai_services

    if has_line scheduler "$DATA_SERVICES"; then
      docker compose --profile data build scheduler
      docker compose --profile data up -d --no-deps scheduler
    fi
  else
    echo "AI 서비스가 이 커밋에 없어 배포를 생략합니다."
  fi
fi

# 관측(prometheus·grafana·loki·alloy·pushgateway·exporter 4종)과 배치 스케줄러는 배포 내용과 무관하게
# 상시 떠 있어야 한다(008 FR-012·FR-018). --no-deps를 쓰지 않아 의존 서비스도 함께 보장된다.
# 서비스가 이 커밋에 없으면 조용히 건너뛴다 — 과거 릴리스 배포 시 실패하지 않게.
#
# 상시 수집기 4종과 stream-realtime도 여기 있다(008 T054, FR-008). 여기 둔 이유:
#  1. AI_CHANGED에 걸어 두면 ai/가 안 바뀐 배포에서 이전 릴리스 디렉터리를 마운트한
#     채로 남거나, 아예 뜨지 않은 상태가 이어진다 — 그것이 2026-09-04까지의 상태였다.
#  2. 상주 정책(restart)은 compose.pm.yml에 있지만, 한 번도 뜨지 않은 컨테이너는
#     restart 정책으로도 살아나지 않는다. 배포마다 한 번은 `up -d`가 필요하다.
#
# `--build`만 조건부다 — `up -d`는 아니다(S15P21E103-200). 위 두 이유가 요구하는 것은
# `up -d`이고, `--build`는 이미지를 다시 짓는 것뿐이라 빼도 컨테이너는 뜬다. 그래서
# 상주 보장은 그대로 두고 빌드만 필요한 서비스에 붙인다.
#
# 왜 필요한가 — 2026-09-09 dev #39 실측. 프론트엔드 3개 파일만 바뀐 커밋인데 이 루프가
# 187초를 썼고 그중 96초가 바뀌지 않은 서비스의 이미지 빌드였다(scheduler 3초 ·
# collector-news-gdelt 7초 · collector-news-rss 30초 · collector-price 28초 ·
# collector-fx 28초). `ai/`도 `infra/`도 그 커밋에서 한 줄도 바뀌지 않았다.
#
# 이미지 정의가 없는 9종(prometheus·grafana·loki·alloy·pushgateway·exporter 4종)에는
# `--build`가 애초에 무효다. 같은 로그에 그 아홉의 `Building` 줄이 없다.
needs_build() {
  # compose 정의가 바뀌면 빌드 컨텍스트나 Dockerfile 경로, 빌드 인자도 바뀔 수 있다.
  # 변경 감지는 compose의 어느 부분이 바뀌었는지 구분하지 못하므로 안전한 쪽으로 기운다 —
  # detect-changes.sh가 platform에서 backend·frontend·data를 함께 켜는 것과 같은 판단이다.
  if [ "${PLATFORM_CHANGED:-false}" = true ]; then
    return 0
  fi

  # 매핑을 새로 만들지 않고 detect-changes.sh가 이미 쓰는 대응을 그대로 따른다. 거기서
  # infra/scheduler/*는 ai에, infra/stream-realtime/*는 data에 걸려 있다. 새 체계를 만들면
  # 그 둘이 어긋나는 순간 새 이미지가 서버에 영영 가지 않는다(S15P21E103-192가 그 유형이었다).
  case "$1" in
    scheduler|collector-news-gdelt|collector-news-rss|collector-price|collector-fx)
      [ "${AI_CHANGED:-false}" = true ]
      ;;
    stream-realtime)
      [ "${DATA_CHANGED:-false}" = true ]
      ;;
    *)
      return 1
      ;;
  esac
}

for svc in prometheus grafana loki alloy pushgateway node-exporter postgres-exporter redis-exporter kafka-exporter scheduler            collector-news-gdelt collector-news-rss collector-price collector-fx stream-realtime; do
  if has_line "$svc" "$FULL_SERVICES"; then
    if needs_build "$svc"; then
      docker compose --profile full up -d --build "$svc"
    else
      docker compose --profile full up -d "$svc"
    fi
  fi
done

ln -sfn "$RELEASE_DIR" "$DEPLOY_ROOT/current"
echo "pm 배포 완료: $GIT_COMMIT"
