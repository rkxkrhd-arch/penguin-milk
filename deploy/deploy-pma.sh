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

# 릴리스 사이에서 유지돼야 하는 상태(수집기 오프셋·스트림 체크포인트·ivy 캐시)는 shared에
# 두고 릴리스 디렉터리에 심링크로 건다 — deploy-pm.sh와 같은 방식. `data/`는 .gitignore라
# git archive에 없으므로 여기서 만든다(008 T048).
for shared_dir in data models; do
  mkdir -p "$SHARED_ROOT/$shared_dir"
  if [ ! -e "$RELEASE_DIR/$shared_dir" ]; then
    ln -s "$SHARED_ROOT/$shared_dir" "$RELEASE_DIR/$shared_dir"
  fi
done

cd "$RELEASE_DIR"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"
export COMPOSE_FILE="$RELEASE_DIR/docker-compose.yml:$RELEASE_DIR/deploy/compose.pma.yml"
# switch-blue-green.sh는 pm/pma 공용이다. 외부 health 확인 주소만 이 변수로 받으므로
# pma에서도 같은 스크립트를 고치지 않고 그대로 쓴다.
export PM_HTTP_BASE_URL="$HTTP_BASE_URL"

docker compose --profile core config --quiet
# pma 최종 프로파일(kafka·경량 수집기·local[*] 스트림·node-exporter, 008 T048). 이
# 커밋에 프로파일이 없으면(구 릴리스 롤백) config가 빈 목록을 내므로 아래 bring-up이
# 조용히 건너뛴다.
#
# **`core`를 반드시 함께 켠다.** `pma` 프로파일만으로는 compose 프로젝트가 성립하지
# 않는다 — `collector-price`·`collector-fx`·`stream-realtime`이 `postgres`에
# `depends_on`을 걸고 있는데 `postgres`의 프로파일은 `core`·`data`·`full`이라
# `pma`에 없다. 단독으로 켜면 config가
# `service "stream-realtime" depends on undefined service "postgres"`로 죽고,
# `set -eu` 아래라 배포가 여기서 끝난다 — 2026-09-08 첫 pma 배포(main #5)가 승인
# 직후 실제로 이렇게 실패했다. 아래 bring-up들이 이미 `--profile core --profile pma`를
# 쓰고 있어 여기만 어긋나 있었다(T048의 실측도 그 조합으로 했다).
docker compose --profile core --profile pma config --quiet
PMA_SERVICES="$(docker compose --profile core --profile pma config --services 2>/dev/null || true)"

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

# ── core 컨테이너의 재시작 정책 ──────────────────────────────────────────────
# 2026-09-20 실측: kafka·수집기·스트림은 `unless-stopped`인데 nginx·frontend·postgres·redis·
# backend 둘은 `no`였다. 서버가 재부팅되면 시세 수집은 살아나고 웹과 DB는 꺼진 채로 남는다.
#
# compose 오버레이에 `restart:`를 쓰지 않고 `docker update`로 건다. 오버레이에 쓰면 그 서비스의
# config-hash가 바뀌어, 다음 `up -d`가 postgres·redis까지 재생성한다(pma 실측: postgres의 컨테이너
# 해시와 compose 해시가 지금은 같다). `docker update`는 재생성도 재기동도 없이 정책만 바꾸고,
# 매 배포 끝에 다시 걸므로 컨테이너가 재생성돼도 정책이 이어진다.
#
# backend는 **활성 쪽만** 건다. 대기 쪽은 롤백용으로 이전 이미지를 들고 있는데, 이전 이미지가
# `core,seed`로 뜨면 재부팅 때 R__004의 TRUNCATE가 돌 수 있다(2026-09-08 pm 사고와 같은 경로).
# 대기 쪽은 다음 배포에서 새 코드로 교체된 뒤, 그때의 이 단계가 건다.
ACTIVE_COLOR="$(docker compose exec -T nginx cat /etc/nginx/runtime/backend-upstream.conf 2>/dev/null \
  | sed -nE 's/.*backend-(blue|green):8080.*/\1/p' || true)"
for svc in postgres redis nginx frontend ${ACTIVE_COLOR:+"backend-$ACTIVE_COLOR"}; do
  cid="$(docker compose ps -q "$svc" 2>/dev/null || true)"
  if [ -n "$cid" ]; then
    docker update --restart unless-stopped "$cid" >/dev/null
    echo "재시작 정책 unless-stopped: $svc"
  else
    echo "재시작 정책을 건너뜀(컨테이너 없음): $svc"
  fi
done

# ── pma 최종 프로파일: Kafka + 경량 수집기 + local[*] 스트림 + node-exporter ──────
# (008 T048, FR-024). core와 함께 상주한다. 상주 정책은 compose.pma.yml에 있고,
# 한 번도 뜨지 않은 컨테이너는 restart 정책으로 살아나지 않으므로 배포마다 `up -d`를 한다.
if has_line kafka "$PMA_SERVICES"; then
  # 체크포인트·ivy 캐시는 stream-realtime 이미지의 uid 185가 쓴다. docker가 만드는
  # root 소유 디렉터리로는 첫 마이크로배치가 쓰기 거부로 죽는다(pm은 HDFS라 무관,
  # pma는 로컬이라 문제). 수집기 상태 디렉터리는 ai 이미지가 root라 상관없다.
  mkdir -p data/stream-checkpoint data/spark-ivy data/collector-state
  chmod 777 data/stream-checkpoint data/spark-ivy

  docker compose --profile core --profile pma up -d --build kafka
  if has_line kafka-init "$PMA_SERVICES"; then
    # 채널 5개 생성은 1회용 잡. --if-not-exists라 매 배포에 다시 돌려도 안전하다(FR-006).
    docker compose --profile core --profile pma up -d kafka-init
  fi
  if has_line node-exporter "$PMA_SERVICES"; then
    docker compose --profile core --profile pma up -d node-exporter
  fi
  # S15P21E103-171 — 컨테이너 로그를 pm의 Loki로 보낸다. pm에 닿지 못해도 Alloy는 WAL에 쌓아 두고
  # 재시도하므로, pm이 잠시 내려가 있어도 pma 배포가 여기서 막히지 않는다.
  if has_line alloy "$PMA_SERVICES"; then
    docker compose --profile core --profile pma up -d alloy
  fi

  # 수집기·스트림은 KIS·수출입은행 실키가 있어야 뜬다(collector-price는 키 없으면 기동
  # 거부 — base compose 주석, D0 결정 8). 키가 아직 없으면 브로커·관측만 올린 채 넘어간다 —
  # `shared/.env`에 키를 채우고 배포를 다시 돌리면 완성된다.
  if grep -Eq '^KIS_APP_KEY=.+' "$SHARED_ROOT/.env" && grep -Eq '^KOREAEXIM_API_KEY=.+' "$SHARED_ROOT/.env"; then
    docker compose --profile core --profile pma up -d --build collector-price collector-fx stream-realtime
  else
    echo "pma shared .env에 KIS_APP_KEY/KOREAEXIM_API_KEY가 없어 수집기·스트림은 건너뛴다 — 키 추가 후 재배포"
  fi
fi

# ── pma PostgreSQL 백업 (008 T057, FR-020) ────────────────────────────────
# FR-020은 "pm·pma 각각"을 요구한다. pm은 scheduler 컨테이너의 crond가 부르지만 pma에는
# scheduler가 없다(adr/0001 — 스케줄러는 pm 전용). 그래서 호스트 crontab이 부른다.
# `infra/backup/pg_backup.sh` 자체는 서버 중립이다 — COMPOSE_PROJECT_NAME과 BACKUP_DIR만
# pma 것으로 주면 `s15p21e103-pma-postgres-1`을 정확히 겨냥하고, 산출물을 pgdata 볼륨
# 밖(shared)에 둔다. ubuntu는 docker 그룹이라 `docker exec pg_dump`가 그대로 된다.
BACKUP_OUT="$SHARED_ROOT/data/backups"
mkdir -p "$BACKUP_OUT"
PG_DB=$(sed -n 's/^POSTGRES_DB=//p' "$SHARED_ROOT/.env"); PG_DB="${PG_DB:-penguinmilk}"
PG_USER=$(sed -n 's/^POSTGRES_USER=//p' "$SHARED_ROOT/.env"); PG_USER="${PG_USER:-penguinmilk}"

# 03:30 KST — pm 스케줄러와 같은 시각. cron은 `.env`를 읽지 않으므로 값을 박아 넣는다.
# `current` 심링크를 거쳐 항상 최신 배포본의 스크립트를 쓴다.
CRON_TAG="# penguinmilk-pma-pg-backup (008 T057)"
CRON_LINE="30 3 * * * COMPOSE_PROJECT_NAME=$PROJECT_NAME BACKUP_DIR=$BACKUP_OUT POSTGRES_DB=$PG_DB POSTGRES_USER=$PG_USER flock -n /tmp/pma-pg-backup.lock sh $DEPLOY_ROOT/current/infra/backup/pg_backup.sh >> $BACKUP_OUT/cron.log 2>&1 $CRON_TAG"
{ crontab -l 2>/dev/null | grep -vF "$CRON_TAG" || true; echo "$CRON_LINE"; } | crontab -
echo "pma 백업 cron 등록: 03:30 KST → $BACKUP_OUT"

# 첫 배포에서 한 번 돌려 검증한다 — "백업은 됐는데 복원이 안 되는" 상태를 발표 당일에
# 발견하지 않도록(SC-006). 이후 배포는 이미 덤프가 있으면 건너뛴다.
if ! ls "$BACKUP_OUT"/pg-*.dump >/dev/null 2>&1; then
  echo "pma 첫 백업 1회 실행(검증)"
  COMPOSE_PROJECT_NAME="$PROJECT_NAME" BACKUP_DIR="$BACKUP_OUT" \
    POSTGRES_DB="$PG_DB" POSTGRES_USER="$PG_USER" \
    sh "$RELEASE_DIR/infra/backup/pg_backup.sh" || echo "!! pma 첫 백업 실패 — $BACKUP_OUT/pg_backup.log 확인"
fi

# ── pm 파이프라인 산출물 일일 동기화 (S15P21E103-284) ──────────────────────────
# pma에는 뉴스 파이프라인이 없다(FR-024). 토픽·일봉·재무·과거 시나리오 표는 pm이 만들고
# pma는 받아서 읽는다. 받는 쪽이 pma인 것은 adr/0001의 방향(파괴적인 TRUNCATE는 pma에서만,
# pm은 pma 키를 갖지 않는다)을 지키기 위해서다. 자세한 구조와 pm 쪽 준비는
# infra/backup/README.md.
#
# 06:30 KST — pm 새벽 체인(05:30 시작, 실측 약 18분)이 끝난 뒤. 08:30 KST — 체인이 늦은 날의 보험.
# 둘 다 성공하면 같은 내용을 다시 넣는 것이라 해가 없다(멱등).
#
# **크론 시각은 UTC로 적는다.** pma 호스트의 시간대가 `Etc/UTC`이고(2026-09-20 실측) crontab에는
# 시간대 지정이 없다. `30 6`이라고 적으면 06:30 UTC = 15:30 KST에 돌아, pm 체인이 끝난 지 10시간
# 뒤에야 뉴스가 넘어온다 — 월요일 아침 6시에 pma를 열면 전날 뉴스가 보인다(S15P21E103-287).
# pm 스케줄러는 컨테이너 안에서 `TZ=Asia/Seoul`이라 같은 숫자가 KST로 읽힌다. 그 착각이 이
# 버그의 원인이다. 그래서 06:30 KST → 21:30 UTC, 08:30 KST → 23:30 UTC로 적는다.
# `CRON_TZ`를 쓰지 않는 이유: 크론 구현에 따라 무시되고, 무시되면 조용히 UTC로 돈다.
# 선행 조건 둘이 없으면 크론을 등록하지 않고 말만 한다 — 배포가 여기서 막히면 안 된다.
#   - shared/.env 의 PM_PRIVATE_IP (pm 사설 IP)
#   - ~/.ssh/penguinmilk-pm-sync (pma의 개인키. 공개키는 pm authorized_keys에 forced command로)
SYNC_TAG="# penguinmilk-pma-pipeline-sync (S15P21E103-284)"
SYNC_OUT="$SHARED_ROOT/data/snapshots"
PM_HOST=$(sed -n 's/^PM_PRIVATE_IP=//p' "$SHARED_ROOT/.env" | head -1)
if [ -n "$PM_HOST" ] && [ -f "$HOME/.ssh/penguinmilk-pm-sync" ]; then
  mkdir -p "$SYNC_OUT"
  SYNC_ENV="PM_SYNC_HOST=$PM_HOST COMPOSE_PROJECT_NAME=$PROJECT_NAME SNAPSHOT_DIR=$SYNC_OUT POSTGRES_DB=$PG_DB POSTGRES_USER=$PG_USER"
  SYNC_CMD="flock -n /tmp/pma-pipeline-sync.lock sh $DEPLOY_ROOT/current/infra/backup/sync-pipeline-from-pm.sh >> $SYNC_OUT/sync.log 2>&1 $SYNC_TAG"
  { crontab -l 2>/dev/null | grep -vF "$SYNC_TAG" || true
    echo "30 21 * * * $SYNC_ENV $SYNC_CMD"
    echo "30 23 * * * $SYNC_ENV $SYNC_CMD"; } | crontab -
  echo "pma 파이프라인 동기화 cron 등록: 06:30 · 08:30 KST(호스트는 UTC라 21:30 · 23:30) ← pm($PM_HOST) → $SYNC_OUT"
else
  echo "pma 동기화 cron 미등록 — shared/.env 의 PM_PRIVATE_IP 와 ~/.ssh/penguinmilk-pm-sync 가 둘 다 있어야 한다(infra/backup/README.md)"
fi

ln -sfn "$RELEASE_DIR" "$DEPLOY_ROOT/current"
echo "pma 배포 완료: $GIT_COMMIT"

# 배포 직후 한 번 당겨 온다 — 새 마이그레이션이 들어온 배포라면 이 순간부터 Flyway 버전이
# pm과 같아져 복원이 가능해진다. 실패해도 배포는 성공이다(다음 크론이 다시 한다).
# `current`를 옮긴 뒤에 돌리는 이유는 크론과 같은 경로(current/…)를 쓰기 위해서다.
if [ -n "$PM_HOST" ] && [ -f "$HOME/.ssh/penguinmilk-pm-sync" ]; then
  echo "pma 파이프라인 동기화 1회 실행"
  PM_SYNC_HOST="$PM_HOST" COMPOSE_PROJECT_NAME="$PROJECT_NAME" SNAPSHOT_DIR="$SYNC_OUT" \
    POSTGRES_DB="$PG_DB" POSTGRES_USER="$PG_USER" \
    flock -n /tmp/pma-pipeline-sync.lock sh "$DEPLOY_ROOT/current/infra/backup/sync-pipeline-from-pm.sh" \
      >> "$SYNC_OUT/sync.log" 2>&1 \
    && echo "  동기화 성공 — $SYNC_OUT/sync.log" \
    || echo "!! 동기화 실패 — $SYNC_OUT/sync.log 확인(배포는 완료됨)"
fi
