#!/bin/sh
# 008 FR-020 · adr/0001(2026-09-02) — pm → pma 파이프라인 테이블 스냅샷.
#
# 두 단계로 나눠 둔 이유: 파괴적인 쪽(TRUNCATE + 복원)이 pma에서만 일어나게 하려는 것이다.
# pm에 pma 접속 키를 두지 않아도 된다는 부수 효과도 있다. 매일 자동화(S15P21E103-284)도
# 이 방향을 지킨다 — pma가 pm에서 **당겨 오고**, pm 쪽 키는 forced command로 `dump-stream`
# 하나만 허용한다(`infra/backup/sync-pipeline-from-pm.sh`, `infra/backup/README.md`).
#
#   pm 에서:   docker exec <project>-scheduler-1 /opt/backup/snapshot-pipeline-tables.sh dump
#              (또는 호스트에서 SNAPSHOT_DIR=... sh infra/backup/snapshot-pipeline-tables.sh dump)
#   옮기기:    scp <pm의 파일> pma:/tmp/            (.flyway · .presets.sql 파일도 함께)
#   pma 에서:  COMPOSE_PROJECT_NAME=s15p21e103-pma sh infra/backup/snapshot-pipeline-tables.sh restore /tmp/<파일>
#
#   dump-stream: dump 한 벌을 tar로 묶어 **stdout**에 쓴다. 진행 메시지는 stderr로 간다.
#              sync-pipeline-from-pm.sh가 ssh 너머에서 이것을 받는다.
#
# ※ pma에는 scheduler가 없다(adr/0001). 호스트에서 이 스크립트를 직접 실행하면 `docker exec`가
#   postgres 컨테이너에 들어가므로 pg_dump/pg_restore 버전이 서버의 것과 자동으로 맞는다.
set -eu

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
PG="${PROJECT}-postgres-1"
DB="${POSTGRES_DB:-penguinmilk}"
USER="${POSTGRES_USER:-penguinmilk}"
OUT_DIR="${SNAPSHOT_DIR:-/data/snapshots}"

# ── 옮기는 테이블 = 파이프라인이 만드는 것만 ────────────────────────────────
# 007 배치·수집이 생산하고, pm에서 계산해 pma로 넘기는 것이 목적인 테이블이다.
# 009(S15P21E103-284)에서 `news_day_status`(뉴스 날짜 완료 기록)와
# `replay_week_metric`(과거 시나리오 주차 재무 지표)이 더해졌다. 둘 다 pm 파이프라인·백필이
# 만들고 pma에서는 읽기만 한다.
ALLOW="topic topic_article topic_keyword topic_company
       keyword keyword_alias keyword_daily keyword_related keyword_blacklist
       financial_fact financial_snapshot
       daily_price fx_rate macro_daily market_calendar
       news_day_status replay_week_metric"

# ── TRUNCATE 없이 얹는 기준 테이블 ───────────────────────────────────────────
# `scenario_preset`은 pm이 만들지만 pma의 `replay_session`이 참조한다(FK, CASCADE 아님).
# TRUNCATE하면 사용자의 회차 세션이 참조하는 행이 사라져 실패해야 하고(그래서 ALLOW에 못
# 넣는다), 그렇다고 안 옮기면 새 시나리오가 pma에 안 간다. 그래서 이 표만 `INSERT ...
# ON CONFLICT DO NOTHING`으로 얹는다 — 있는 프리셋은 그대로, 새 프리셋만 들어간다.
# 프리셋의 제목·해설을 pm에서 고쳤다면 pma에는 반영되지 않는다. 그건 의도다: 시연 중인
# 세션 밑에서 프리셋이 바뀌는 쪽이 더 나쁘다. 바꾸고 싶으면 pma에서 UPDATE를 손으로 한다.
UPSERT="scenario_preset"

# ── 복원 앞뒤로 보존하는 사용자 테이블 ───────────────────────────────────────
# `replay_week_view`는 "어느 세션이 어느 주차에 어느 토픽을 봤나"라는 **사용자 데이터**인데
# `topic`을 참조한다. topic을 비우려면 이 표도 비워야 하고(CASCADE 없이는 TRUNCATE가 막힌다),
# 그냥 CASCADE로 비우면 사용자가 본 기록(확인율의 근거)이 사라진다. 그래서 복원 전에
# 스테이징 표로 옮겨 두고, 복원 뒤 토픽이 다시 존재하는 행만 되돌린다. topic의 id는 pm이
# 발급한 값이 그대로 오므로(--data-only 덤프) 거의 전부 되돌아온다.
PRESERVE="replay_week_view"
STAGING="_sync_replay_week_view"

# ── 절대 옮기지 않는 테이블 = pma가 원본인 것 ───────────────────────────────
# 계정·거래·지갑·랭킹·회차 세션은 발표 서버에서 만들어진 것이 진실이다. 여기에 pm 값을
# 덮으면 시연 중 쌓인 사용자 데이터가 사라진다. company·metric_help는 양쪽 seed가 같은
# 기준 데이터라 옮길 이유가 없고, flyway_schema_history는 스키마 상태라 손대지 않는다.
DENY="users wallet position orders rival ranking_snapshot
      replay_session replay_week_view
      company metric_help flyway_schema_history"

die() { echo "!!! $*" >&2; exit 1; }
say() { echo "$*" >&2; }

running() {
    docker inspect -f '{{.State.Running}}' "$PG" 2>/dev/null | grep -qx true
}

psql_q() {
    # 결과만, 헤더 없이. 실패는 호출자가 본다.
    docker exec "$PG" psql -U "$USER" -d "$DB" -Atc "$1"
}

# 스키마 버전 = 성공한 **버전드** 마이그레이션의 최고값. `version is not null`이 핵심이다 —
# 이걸 빼면 `R__`(반복 실행) 시드가 최신 행이라 version이 NULL로 나와 양쪽이 모두 빈
# 문자열이 되고, 버전 대조가 통과하는 것처럼 보인다(2026-09-03 실측에서 걸렸다).
flyway_version() {
    v=$(psql_q "select coalesce(max(version::int)::text, 'none') from flyway_schema_history
                where success and version is not null")
    [ -n "$v" ] || v="none"
    echo "$v"
}

# 목록이 서로 겹치면 즉시 멈춘다 — 편집 실수로 금지 테이블이 덤프에 섞이는 것을 막는 마지막 그물.
#
# 마지막에 `return 0`이 필요하다. `[ ... ] && die ...`는 비교가 거짓일 때 1을 반환하고,
# 그것이 함수의 마지막 명령이면 함수가 실패로 끝나 `set -e`가 스크립트를 조용히 죽인다.
check_lists() {
    for a in $ALLOW $UPSERT; do
        for d in $DENY; do
            if [ "$a" = "$d" ]; then
                die "ALLOW/UPSERT와 DENY에 같은 테이블이 있다: $a"
            fi
        done
    done
    return 0
}

# ── dump ─────────────────────────────────────────────────────────────────────
# $1 = 출력 디렉터리. 파일 세 개를 남기고 덤프 경로를 stdout에 한 줄 쓴다.
#   pipeline-<stamp>.dump         ALLOW 테이블 --data-only 커스텀 포맷
#   pipeline-<stamp>.dump.flyway  원본 스키마 버전 (복원 쪽이 대조)
#   pipeline-<stamp>.dump.presets.sql  UPSERT 테이블의 INSERT ... ON CONFLICT DO NOTHING
do_dump() {
    dir="$1"
    running || die "$PG 가 실행 중이 아니다"
    check_lists
    mkdir -p "$dir"
    stamp=$(date +%Y%m%d-%H%M%S)
    out="$dir/pipeline-$stamp.dump"

    args=""
    for t in $ALLOW; do args="$args -t $t"; done
    say "덤프 대상 $(echo $ALLOW | wc -w)개 테이블 + 얹기 $(echo $UPSERT | wc -w)개 · 금지 $(echo $DENY | wc -w)개 제외"

    # --data-only: 스키마는 양쪽 Flyway가 관리한다. 스키마까지 덮으면 pma의
    # 마이그레이션 이력과 어긋난다.
    docker exec "$PG" pg_dump -U "$USER" -d "$DB" -Fc --data-only $args > "$out.part" \
        || { rm -f "$out.part"; die "pg_dump 실패"; }
    mv "$out.part" "$out"

    # 기준 테이블은 SQL INSERT로. `--on-conflict-do-nothing`은 `--inserts`가 있어야 붙고,
    # pg_dump는 GENERATED ALWAYS AS IDENTITY 컬럼에 `OVERRIDING SYSTEM VALUE`를 스스로 넣는다.
    # 이 파일은 복원 쪽에서 psql -f 로 실행한다.
    uargs=""
    for t in $UPSERT; do uargs="$uargs -t $t"; done
    docker exec "$PG" pg_dump -U "$USER" -d "$DB" --data-only --inserts --column-inserts \
        --on-conflict-do-nothing $uargs > "$out.presets.sql.part" \
        || { rm -f "$out.presets.sql.part"; die "pg_dump(presets) 실패"; }
    mv "$out.presets.sql.part" "$out.presets.sql"

    # 복원 쪽에서 스키마 버전을 대조할 수 있게 함께 남긴다.
    flyway_version > "$out.flyway"

    say "  파일:   $out"
    say "  Flyway: $(cat "$out.flyway")"
    say "  크기:   $(( $(wc -c < "$out") / 1024 ))KB · presets $(grep -c '^INSERT' "$out.presets.sql" || true)행"
    echo "$out"
}

cmd_dump() {
    out=$(do_dump "$OUT_DIR")
    echo "$out"
    echo
    echo "다음: 이 파일과 .flyway · .presets.sql 파일을 pma로 옮기고 restore 모드로 실행한다."
}

# 한 벌을 임시 디렉터리에 만들어 tar로 stdout에 쓴다. stdout에 다른 것은 절대 쓰지 않는다 —
# ssh 너머의 sync 스크립트가 이 바이트를 그대로 tar에 넘긴다.
cmd_dump_stream() {
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    do_dump "$tmp" > /dev/null
    tar -C "$tmp" -cf - .
}

# ── restore ──────────────────────────────────────────────────────────────────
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
    [ -f "$file.presets.sql" ] || die "$file.presets.sql 가 없다 — 기준 테이블 없이 복원하지 않는다"

    # 덤프에 금지 테이블이 섞였는지 실물로 확인한다. 목록이 아니라 파일을 믿는다.
    listed=$(docker exec -i "$PG" pg_restore --list < "$file" | sed -n 's/.*TABLE DATA public \([a-z_]*\).*/\1/p' | sort -u)
    for d in $DENY; do
        if echo "$listed" | grep -qx "$d"; then
            die "덤프에 금지 테이블이 들어 있다: $d — 복원을 중단한다"
        fi
    done
    if grep -qiE '^(TRUNCATE|DELETE|DROP|UPDATE) ' "$file.presets.sql"; then
        die "presets.sql에 INSERT 외의 문장이 있다 — 복원을 중단한다"
    fi
    echo "덤프에 포함된 테이블: $(echo $listed | tr '\n' ' ')"

    # 대상 테이블을 참조하는 표가 전부 (대상 ∪ 보존 대상) 안에 있는지 카탈로그로 확인한다.
    # 그래야 CASCADE 없이 TRUNCATE할 수 있고, 목록에 없는 표(= 사용자 데이터)가 새로
    # 참조를 걸면 여기서 멈춘다. CASCADE는 그 경우 사용자 데이터를 조용히 함께 지운다.
    targets=$(echo $ALLOW $PRESERVE | tr ' ' '\n' | sort -u)
    in_list=$(echo "$targets" | sed "s/.*/'&'/" | paste -sd, -)
    referrers=$(psql_q "select distinct c.conrelid::regclass::text
                        from pg_constraint c
                        where c.contype = 'f'
                          and c.confrelid::regclass::text in ($in_list)")
    for r in $referrers; do
        if ! echo "$targets" | grep -qx "$r"; then
            die "$r 이(가) 대상 테이블을 참조한다 — 목록 밖의 표라 TRUNCATE할 수 없다. 스크립트를 고쳐야 한다."
        fi
    done

    tables=$(echo $targets | tr ' ' ',')

    # ① 사용자 조회 기록을 스테이징에 보존한다. 이전 실행이 복원 단계에서 실패해 스테이징에
    #    행이 남아 있을 수 있으므로 지우지 않고 합친다(EXCEPT로 중복만 걸러낸다).
    echo "① $PRESERVE 보존 → $STAGING"
    docker exec -i "$PG" psql -U "$USER" -d "$DB" -v ON_ERROR_STOP=1 -q <<SQL || die "보존 실패"
BEGIN;
CREATE TABLE IF NOT EXISTS $STAGING AS SELECT * FROM $PRESERVE WITH NO DATA;
INSERT INTO $STAGING SELECT * FROM $PRESERVE EXCEPT SELECT * FROM $STAGING;
COMMIT;
SQL
    staged=$(psql_q "select count(*) from $STAGING")

    # ② 기준 테이블을 얹는다. 트랜잭션 하나. 이미 있는 행은 건너뛴다.
    echo "② $UPSERT 얹기 (ON CONFLICT DO NOTHING)"
    docker exec -i "$PG" psql -U "$USER" -d "$DB" -v ON_ERROR_STOP=1 -q --single-transaction \
        < "$file.presets.sql" || die "presets 적용 실패 — 트랜잭션이 롤백됐다"
    # 명시 id로 넣었으니 시퀀스를 따라 올린다. pma가 직접 프리셋을 만들 일은 없지만 만드는 날
    # PK 충돌로 죽지 않게.
    for t in $UPSERT; do
        psql_q "select setval(pg_get_serial_sequence('$t','id'), coalesce(max(id),1)) from $t" > /dev/null
    done

    # ③ TRUNCATE + 복원. TRUNCATE 뒤 pg_restore가 실패하면 표가 빈 채로 남지만, 스테이징은
    #    남아 있고 다음 실행이 다시 채운다. CASCADE는 쓰지 않는다(위 카탈로그 확인이 그 대신이다).
    echo "③ TRUNCATE + 복원"
    docker exec -i "$PG" psql -U "$USER" -d "$DB" -v ON_ERROR_STOP=1 -q \
        -c "BEGIN; TRUNCATE $tables; COMMIT;" \
        || die "TRUNCATE 실패 — 금지 테이블이 대상 테이블을 참조하고 있을 수 있다(CASCADE는 쓰지 않는다)"
    docker exec -i "$PG" pg_restore -U "$USER" -d "$DB" --data-only --single-transaction < "$file" \
        || die "pg_restore 실패 — 트랜잭션이 롤백됐다. $PRESERVE 는 $STAGING 에 남아 있다"

    # ④ 보존해 둔 조회 기록을 되돌린다. 세션과 토픽이 둘 다 존재하는 행만. 나머지는 pm에서
    #    그 토픽이 정리(고아 삭제)된 경우라 되돌릴 자리가 없다 — 개수만 남긴다.
    echo "④ $PRESERVE 되돌림"
    docker exec -i "$PG" psql -U "$USER" -d "$DB" -v ON_ERROR_STOP=1 -q <<SQL || die "되돌림 실패 — $STAGING 에 원본이 남아 있다"
BEGIN;
INSERT INTO $PRESERVE
SELECT s.* FROM $STAGING s
WHERE EXISTS (SELECT 1 FROM topic t WHERE t.id = s.topic_id)
  AND EXISTS (SELECT 1 FROM replay_session r WHERE r.id = s.session_id)
ON CONFLICT DO NOTHING;
DROP TABLE $STAGING;
COMMIT;
SQL
    restored=$(psql_q "select count(*) from $PRESERVE")
    echo "   보존 $staged 행 → 되돌림 $restored 행 (차이는 pm에서 사라진 토픽을 가리키던 행)"

    echo "복원 완료. 확인:"
    psql_q "select relname||' '||n_live_tup from pg_stat_user_tables where n_live_tup>0 order by n_live_tup desc limit 8"
    echo "  최신 토픽 날짜: $(psql_q "select coalesce(max(occurred_on)::text,'-') from topic where industry is not null")"
    echo "  뉴스 완료 기록: $(psql_q "select coalesce(max(occurred_on)::text,'-')||' ('||count(*)||'행)' from news_day_status")"
}

case "${1:-}" in
    dump)        cmd_dump ;;
    dump-stream) cmd_dump_stream ;;
    restore)     shift; [ $# -ge 1 ] || die "사용법: $0 restore <덤프 파일>"; cmd_restore "$1" ;;
    *)           echo "사용법: $0 dump | $0 dump-stream | $0 restore <덤프 파일>" >&2; exit 2 ;;
esac
