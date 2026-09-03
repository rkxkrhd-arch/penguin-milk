#!/bin/sh
# 008 FR-020 · adr/0001(2026-09-02) — pm → pma 파이프라인 테이블 스냅샷.
#
# 발표 전 수동 1회가 필수이고 매일 자동은 선택이다(Clarifications 2026-09-02).
# 두 단계로 나눠 둔 이유: 파괴적인 쪽(TRUNCATE + 복원)이 pma에서 사람 손으로만
# 일어나게 하려는 것이다. pm에 pma 접속 키를 두지 않아도 된다는 부수 효과도 있다.
#
#   pm 에서:   docker exec <project>-scheduler-1 /opt/backup/snapshot-pipeline-tables.sh dump
#   옮기기:    scp <pm의 파일> pma:/tmp/            (그리고 .flyway 파일도 함께)
#   pma 에서:  docker exec <project>-scheduler-1 /opt/backup/snapshot-pipeline-tables.sh restore /tmp/<파일>
#
# ※ pma는 1단계에서 core만 띄우므로 scheduler가 없다. 그때는 아래 RESTORE 절의
#   psql/pg_restore 명령을 postgres 컨테이너에 직접 docker exec해서 쓴다.
set -eu

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
PG="${PROJECT}-postgres-1"
DB="${POSTGRES_DB:-penguinmilk}"
USER="${POSTGRES_USER:-penguinmilk}"
OUT_DIR="${SNAPSHOT_DIR:-/data/snapshots}"

# ── 옮기는 테이블 = 파이프라인이 만드는 것만 ────────────────────────────────
# 007 배치·수집이 생산하고, pm에서 계산해 pma로 넘기는 것이 목적인 테이블이다.
ALLOW="topic topic_article topic_keyword topic_company
       keyword keyword_alias keyword_daily keyword_related keyword_blacklist
       financial_fact financial_snapshot
       daily_price fx_rate macro_daily market_calendar"

# ── 절대 옮기지 않는 테이블 = pma가 원본인 것 ───────────────────────────────
# 계정·거래·지갑·랭킹은 발표 서버에서 만들어진 것이 진실이다. 여기에 pm 값을 덮으면
# 시연 중 쌓인 사용자 데이터가 사라진다. company·metric_help는 양쪽 seed가 같은
# 기준 데이터라 옮길 이유가 없고, flyway_schema_history는 스키마 상태라 손대지 않는다.
DENY="users wallet position orders rival ranking_snapshot
      company metric_help flyway_schema_history"

die() { echo "!!! $*" >&2; exit 1; }

running() {
    docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null | grep -qx true
}

# 스키마 버전 = 성공한 **버전드** 마이그레이션의 최고값. `version is not null`이 핵심이다 —
# 이걸 빼면 `R__`(반복 실행) 시드가 최신 행이라 version이 NULL로 나와 양쪽이 모두 빈
# 문자열이 되고, 버전 대조가 통과하는 것처럼 보인다(2026-09-03 실측에서 걸렸다).
flyway_version() {
    v=$(docker exec "$PG" psql -U "$USER" -d "$DB" -Atc \
        "select coalesce(max(version::int)::text, 'none') from flyway_schema_history
         where success and version is not null")
    [ -n "$v" ] || v="none"
    echo "$v"
}

# 목록이 서로 겹치면 즉시 멈춘다 — 편집 실수로 금지 테이블이 덤프에 섞이는 것을 막는 마지막 그물.
#
# 마지막에 `return 0`이 필요하다. `[ ... ] && die ...`는 비교가 거짓일 때 1을 반환하고,
# 그것이 함수의 마지막 명령이면 함수가 실패로 끝나 `set -e`가 스크립트를 조용히 죽인다.
check_lists() {
    for a in $ALLOW; do
        for d in $DENY; do
            if [ "$a" = "$d" ]; then
                die "ALLOW와 DENY에 같은 테이블이 있다: $a"
            fi
        done
    done
    return 0
}

cmd_dump() {
    running || die "$PG 가 실행 중이 아니다"
    check_lists
    mkdir -p "$OUT_DIR"
    stamp=$(date +%Y%m%d-%H%M%S)
    out="$OUT_DIR/pipeline-$stamp.dump"

    args=""
    for t in $ALLOW; do args="$args -t $t"; done

    echo "덤프 대상 $(echo $ALLOW | wc -w)개 테이블 · 금지 $(echo $DENY | wc -w)개 제외"
    # --data-only: 스키마는 양쪽 Flyway가 관리한다. 스키마까지 덮으면 pma의
    # 마이그레이션 이력과 어긋난다.
    docker exec "$PG" pg_dump -U "$USER" -d "$DB" -Fc --data-only $args > "$out.part" \
        || { rm -f "$out.part"; die "pg_dump 실패"; }
    mv "$out.part" "$out"

    # 복원 쪽에서 스키마 버전을 대조할 수 있게 함께 남긴다.
    flyway_version > "$out.flyway"

    echo "$out"
    echo "  Flyway: $(cat "$out.flyway")"
    echo "  크기:   $(( $(wc -c < "$out") / 1024 ))KB"
    echo
    echo "다음: 이 파일과 .flyway 파일을 pma로 옮기고 restore 모드로 실행한다."
}

cmd_restore() {
    file="$1"
    [ -f "$file" ] || die "덤프 파일이 없다: $file"
    running || die "$PG 가 실행 중이 아니다"
    check_lists

    # 스키마 버전이 다르면 복원하지 않는다. 컬럼이 어긋난 채 COPY가 들어가면
    # 조용히 깨진 데이터가 남는다.
    if [ -f "$file.flyway" ]; then
        src=$(cat "$file.flyway")
        dst=$(flyway_version)
        if [ -z "$src" ] || [ "$src" = "none" ] || [ "$dst" = "none" ]; then
            die "Flyway 버전을 읽을 수 없다(원본 $src, 이곳 $dst) — 대조 없이 복원하지 않는다"
        fi
        if [ "$src" != "$dst" ]; then
            die "Flyway 버전 불일치 — 원본 V$src, 이곳 V$dst. 먼저 양쪽을 같은 버전으로 맞춘다."
        fi
        echo "Flyway 버전 일치 확인: V$dst"
    else
        die "$file.flyway 가 없다 — 스키마 버전을 대조할 수 없어 중단한다"
    fi

    # 덤프에 금지 테이블이 섞였는지 실물로 확인한다. 목록이 아니라 파일을 믿는다.
    listed=$(docker exec -i "$PG" pg_restore --list < "$file" | sed -n 's/.*TABLE DATA public \([a-z_]*\).*/\1/p' | sort -u)
    for d in $DENY; do
        if echo "$listed" | grep -qx "$d"; then
            die "덤프에 금지 테이블이 들어 있다: $d — 복원을 중단한다"
        fi
    done
    echo "덤프에 포함된 테이블: $(echo $listed | tr '\n' ' ')"

    tables=$(echo $ALLOW | tr ' ' ',' | sed 's/,,*/,/g; s/^,//; s/,$//')

    # CASCADE를 쓰지 않는다. 금지 테이블이 이 중 하나를 참조하고 있으면 TRUNCATE가
    # 실패해야 한다 — CASCADE는 그 경우 사용자 데이터를 조용히 함께 지운다.
    echo "TRUNCATE + 복원을 한 트랜잭션으로 실행한다."
    docker exec -i "$PG" psql -U "$USER" -d "$DB" -v ON_ERROR_STOP=1 \
        -c "BEGIN; TRUNCATE $tables; COMMIT;" \
        || die "TRUNCATE 실패 — 금지 테이블이 대상 테이블을 참조하고 있을 수 있다(CASCADE는 쓰지 않는다)"

    docker exec -i "$PG" pg_restore -U "$USER" -d "$DB" --data-only --single-transaction < "$file" \
        || die "pg_restore 실패 — 트랜잭션이 롤백됐다"

    echo "복원 완료. 확인:"
    docker exec "$PG" psql -U "$USER" -d "$DB" -Atc \
        "select relname||' '||n_live_tup from pg_stat_user_tables where n_live_tup>0 order by n_live_tup desc limit 8"
}

case "${1:-}" in
    dump)    cmd_dump ;;
    restore) shift; [ $# -ge 1 ] || die "사용법: $0 restore <덤프 파일>"; cmd_restore "$1" ;;
    *)       echo "사용법: $0 dump | $0 restore <덤프 파일>" >&2; exit 2 ;;
esac
