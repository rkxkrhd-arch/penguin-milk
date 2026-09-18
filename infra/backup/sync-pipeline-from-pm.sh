#!/bin/sh
# S15P21E103-284 — pma가 pm의 파이프라인 산출물을 당겨 와 자기 PostgreSQL에 복원한다.
#
# 방향이 pma → pm 인 이유: adr/0001과 snapshot-pipeline-tables.sh 머리말의 원칙 —
# 파괴적인 쪽(TRUNCATE + 복원)은 pma에서만 일어나고, pm은 pma 접속 키를 갖지 않는다.
# 그래서 pma가 pm에 ssh로 붙어 `snapshot-pipeline-tables.sh dump-stream` 하나만 부른다.
# pm 쪽 `~/.ssh/authorized_keys`의 해당 키는 forced command로 그 명령에 묶여 있어 이 키로는
# 덤프 외에 아무것도 못 한다(`infra/backup/README.md`).
#
# 언제 도는가: pm 새벽 체인이 05:48 KST 안팎에 끝난다(2026-09-17 실측 1,096초). 그 뒤
# 06:30에 한 번, 체인이 늦게 끝난 날을 위해 08:30에 한 번 더. 두 번째는 첫 번째가 이미
# 오늘 날짜를 받았으면 그냥 같은 내용을 다시 넣는다(멱등). `deploy-pma.sh`가 등록한다.
#
# 무엇이 넘어오는가: topic 계열 · keyword 계열 · 재무 · 일봉 · 환율 · 매크로 · 달력 ·
# news_day_status · replay_week_metric (전량 덮어쓰기), scenario_preset (새 행만 얹기).
# 사용자 데이터(users·wallet·orders·replay_session 등)는 건드리지 않고, replay_week_view는
# 복원 앞뒤로 보존한다. 어느 표가 어느 쪽인지는 snapshot-pipeline-tables.sh가 정한다.
#
# 환경 변수 (cron은 .env를 읽지 않으므로 deploy-pma.sh가 값을 박아 넣는다):
#   PM_SYNC_HOST          pm 사설 IP 또는 호스트명 (필수)
#   PM_SYNC_USER          pm 쪽 계정 (기본 ubuntu)
#   PM_SYNC_KEY           pma의 개인키 경로 (기본 ~/.ssh/penguinmilk-pm-sync)
#   COMPOSE_PROJECT_NAME  pma compose 프로젝트 (기본 s15p21e103-pma)
#   POSTGRES_DB · POSTGRES_USER
#   SNAPSHOT_DIR          받은 덤프를 두는 곳 (기본 /data/snapshots). 최근 KEEP개만 남긴다.
#   SNAPSHOT_KEEP         보존 개수 (기본 5)
set -eu

HOST="${PM_SYNC_HOST:?PM_SYNC_HOST 가 필요하다 — pm 사설 IP}"
REMOTE_USER="${PM_SYNC_USER:-ubuntu}"
KEY="${PM_SYNC_KEY:-$HOME/.ssh/penguinmilk-pm-sync}"
OUT_DIR="${SNAPSHOT_DIR:-/data/snapshots}"
KEEP="${SNAPSHOT_KEEP:-5}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SNAPSHOT="$HERE/snapshot-pipeline-tables.sh"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
die() { log "!!! $*"; exit 1; }

[ -f "$KEY" ] || die "개인키가 없다: $KEY — README의 키 발급 절차를 먼저 한다"
[ -x "$SNAPSHOT" ] || [ -f "$SNAPSHOT" ] || die "snapshot-pipeline-tables.sh 가 없다: $SNAPSHOT"
mkdir -p "$OUT_DIR"

stamp=$(date +%Y%m%d-%H%M%S)
work="$OUT_DIR/incoming-$stamp"
mkdir -p "$work"
trap 'rm -rf "$work"' EXIT

log "① pm($HOST)에서 덤프를 받는다"
# BatchMode: 비밀번호·확인 프롬프트가 뜨면 즉시 실패한다(cron이 매달리지 않게).
# accept-new: 처음 보는 호스트 키만 받아들이고, 바뀐 키는 거절한다.
# forced command라 원격 인자는 무시된다 — 그래도 무엇을 부르는지 로그에 남기려고 적는다.
if ! ssh -i "$KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 \
        "$REMOTE_USER@$HOST" dump-stream | tar -C "$work" -xf -; then
    die "pm에서 덤프를 받지 못했다 — pm의 postgres·authorized_keys·forced command를 확인한다"
fi

dump=$(ls "$work"/pipeline-*.dump 2>/dev/null | head -1)
[ -n "$dump" ] || die "받은 tar에 pipeline-*.dump 가 없다"
[ -f "$dump.flyway" ] || die "받은 tar에 .flyway 가 없다"
[ -f "$dump.presets.sql" ] || die "받은 tar에 .presets.sql 가 없다"
log "   받음: $(basename "$dump") · $(( $(wc -c < "$dump") / 1024 ))KB · 원본 Flyway V$(cat "$dump.flyway")"

# 받은 한 벌을 보존 위치로 옮긴다 — 복원이 실패해도 파일은 남아 손으로 다시 시도할 수 있다.
for f in "$dump" "$dump.flyway" "$dump.presets.sql"; do mv "$f" "$OUT_DIR/"; done
dump="$OUT_DIR/$(basename "$dump")"

log "② 복원 (snapshot-pipeline-tables.sh restore)"
if ! sh "$SNAPSHOT" restore "$dump"; then
    die "복원 실패 — 덤프는 $dump 에 남아 있다. Flyway 버전 불일치면 pma를 먼저 배포한다"
fi

# 오래된 덤프 정리. 최근 KEEP벌만 남긴다(.flyway·.presets.sql 도 짝으로).
ls -1t "$OUT_DIR"/pipeline-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
    rm -f "$old" "$old.flyway" "$old.presets.sql"
done

log "③ 완료"
