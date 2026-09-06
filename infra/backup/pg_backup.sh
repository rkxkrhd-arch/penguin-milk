#!/bin/sh
# 008 FR-020 — PostgreSQL 일 1회 전체 백업.
#  - pm: scheduler 컨테이너의 crond가 부른다.
#  - pma: scheduler가 없어(adr/0001) 호스트 crontab이 부른다 — deploy-pma.sh가 등록한다(T057).
#    COMPOSE_PROJECT_NAME=s15p21e103-pma·BACKUP_DIR을 주면 pma-postgres를 정확히 겨냥한다.
#
# 이 스크립트는 pg_dump를 직접 갖고 있지 않다. Docker 소켓으로 postgres 컨테이너에
# 들어가 그 안의 pg_dump를 쓴다(arch/infra.md §1의 scheduler 패턴과 같다) — 버전이
# 서버의 PostgreSQL과 자동으로 일치한다.
#
# 산출물은 pgdata 볼륨 **밖**에 둔다(FR-020 "볼륨 외부"). 볼륨이 날아가는 사고에서
# 백업이 함께 사라지면 백업이 아니다.
#
# 수동 실행: docker exec <project>-scheduler-1 /opt/backup/pg_backup.sh
set -eu

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
PG="${PROJECT}-postgres-1"
DB="${POSTGRES_DB:-penguinmilk}"
USER="${POSTGRES_USER:-penguinmilk}"
OUT_DIR="${BACKUP_DIR:-/data/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-7}"

mkdir -p "$OUT_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
DUMP="$OUT_DIR/pg-$DB-$STAMP.dump"
LOG="$OUT_DIR/pg_backup.log"

log() { echo "$(date '+%F %T') $*" >> "$LOG"; }

log "=== 백업 시작 $DUMP"

if ! docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null | grep -qx true; then
    log "!!! $PG 가 실행 중이 아니다 — 백업 중단"
    exit 1
fi

# -Fc(custom): 압축되고 pg_restore로 테이블 단위 선택 복원이 된다. 평문 SQL보다 작고 유연하다.
# LLM 생성물(topic.title·summary)은 전체 덤프라 자동으로 포함된다(FR-020).
if docker exec "$PG" pg_dump -U "$USER" -d "$DB" -Fc > "$DUMP.part" 2>>"$LOG"; then
    mv "$DUMP.part" "$DUMP"
else
    rm -f "$DUMP.part"
    log "!!! pg_dump 실패 — 이전 백업은 보존한다"
    exit 1
fi

SIZE=$(wc -c < "$DUMP")
if [ "$SIZE" -lt 1024 ]; then
    log "!!! 덤프가 너무 작다($SIZE bytes) — 손상 의심, 실패로 처리하고 파일은 남긴다"
    exit 1
fi

# 읽을 수 있는 덤프인지 그 자리에서 확인한다. "백업은 됐는데 복원이 안 되는" 상태를
# 발표 당일에 발견하는 것이 가장 나쁘다(SC-006 복원 리허설).
TABLES=$(docker exec -i "$PG" pg_restore --list < "$DUMP" 2>>"$LOG" | grep -c "TABLE DATA" || true)
if [ "${TABLES:-0}" -lt 1 ]; then
    log "!!! pg_restore --list가 테이블을 못 읽었다 — 덤프 손상"
    exit 1
fi

log "완료: $(( SIZE / 1024 ))KB · 테이블 $TABLES개"

# 오래된 백업 정리. 최신 1개는 보존 기간과 무관하게 남긴다 — 디스크가 찼을 때
# 마지막 백업까지 지우는 사고를 막는다.
COUNT=$(ls -1 "$OUT_DIR"/pg-*.dump 2>/dev/null | wc -l)
if [ "$COUNT" -gt 1 ]; then
    find "$OUT_DIR" -name 'pg-*.dump' -type f -mtime "+$KEEP_DAYS" -print -delete >> "$LOG" 2>&1 || true
fi

echo "$DUMP"
