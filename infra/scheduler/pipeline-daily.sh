#!/bin/sh
# 008 FR-012 — 새벽 배치 체인. 잡의 내용·멱등성은 007 소관이고, 이 스크립트는 순서와
# 실행 자원만 책임진다(008 tasks T025b, analyze C6 스코프 경계).
#
# 수동 실행: docker exec <project>-scheduler-1 /opt/scheduler/pipeline-daily.sh [YYYY-MM-DD]
# 재실행이 곧 복구 절차다 — 모든 단계가 멱등이라(FR-013) 완료된 단계는 다시 돌아도 같은 결과다.
#
# ## 끝을 반드시 남긴다
#
# 예전 판은 `set -e`로 중단되면 로그가 실패 단계의 헤더에서 그냥 끊겼다. 그래서
# "지금 돌고 있는 로그"와 "죽은 로그"를 구분할 수 없었다 — 2026-09-03 첫 수동 실행이
# 배포 중 컨테이너 재생성에 끊겼는데 85분 동안 아무도 알아채지 못했다. 이제 성공이든
# 실패든 마지막 줄에 결과를 적고, Pushgateway로도 같은 사실을 보낸다.
set -eu

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
DATE="${1:-$(date +%F)}"
LOG_DIR="${PIPELINE_LOG_DIR:-/data/pipeline-logs}"
# 소문자여야 한다 — `jobs/etl_news.py`가 `raw/news/country=kr/…`(소문자)로 파티션을 쓰고
# `ai/batch/run.py`·`ai/report/run.py`가 그 값 그대로 읽는다(둘 다 `COUNTRIES=["kr",…]`).
# 대문자 `KR`을 주면 `batch.run`이 `raw/news/country=KR/…`를 찾다 "입력 없음"으로 끝나고,
# 그 뒤 `report.run`이 없는 `topics/country=kr/…`에서 `FileNotFoundError`로 죽는다
# (2026-09-07 첫 관통에서 확인). Phase 0 수동 실행이 `--country us`(소문자)라 안 걸렸다.
COUNTRIES="${PIPELINE_COUNTRIES:-kr us cn jp de}"

# **이 값은 이제 매크로에만 걸린다.** 일봉은 ①-b에서 항상 KIS 실데이터로 받는다.
#
# 매크로 실모드는 ECOS·KIS·수출입은행 셋을 부르고, 하나라도 그날 0건이면 예외로 죽는다
# (`fetch_ecos_series`가 일부러 세운다 — 조용히 빈 채로 넘어가면 간접 매핑이 영영 안 걸리는
# 이유를 아무도 못 찾는다). `set -eu` 아래라 그 실패는 체인 전체를 멈춘다.
#
# 그래서 기본은 목이다. 0으로 바꾸려면 ECOS_API_KEY·KOREAEXIM_API_KEY가 채워져 있고,
# 하루쯤 뉴스가 안 만들어져도 되는 상태여야 한다.
COLLECTOR_MOCK="${PIPELINE_COLLECTOR_MOCK:-1}"

# 컨테이너 안 드라이버를 YARN이 되찾아올 수 있게 하는 conf. 주소가 주어지지 않으면
# 아무것도 붙이지 않는다 — 이유는 docker-compose.yml의 spark-client 주석에 있다.
# PostgreSQL JDBC 드라이버. Spark 이미지에는 없어 `ClassNotFoundException:
# org.postgresql.Driver`로 죽었다(2026-09-03). 버전은 백엔드 fat jar가 실제로 담고 있는
# 것과 맞췄다(`postgresql-42.7.4.jar`) — 같은 DB에 두 경로로 붙는데 드라이버가 갈리면
# 타입 변환이 어긋날 수 있다. ivy 캐시를 공유 데이터에 둬서 매일 다시 받지 않는다.
# Kafka 커넥터도 이미지에 없다 — `Failed to find data source: kafka`로 죽었다.
# 버전은 이미지의 Spark·Scala와 정확히 맞아야 한다(3.5.7 / 2.12).
SPARK_JARS="--packages org.postgresql:postgresql:${SPARK_JDBC_VERSION:-42.7.4}"
SPARK_JARS="${SPARK_JARS},org.apache.spark:spark-sql-kafka-0-10_${SPARK_SCALA_VERSION:-2.12}:${SPARK_VERSION:-3.5.7}"
SPARK_JARS="${SPARK_JARS} --conf spark.jars.ivy=/opt/ivy"

# executor가 쓸 파이썬. PySpark는 드라이버와 워커의 **마이너 버전이 같아야** 돈다
# (`PYTHON_VERSION_MISMATCH`). 이 이미지의 드라이버는 3.10이고 호스트 기본은 3.12라
# 아무 설정 없이 제출하면 stage 1에서 죽는다 — 2026-09-04에 걸렸다. 그래서 호스트에
# python3.10을 깔고 executor가 그것을 쓰게 한다(008 T062, 오너 결정).
# 비우면 아무것도 붙이지 않는다 — `local[*]`로 도는 pma에서는 필요 없다.
SPARK_PY=""
if [ -n "${SPARK_EXECUTOR_PYTHON:-}" ]; then
    SPARK_PY="--conf spark.pyspark.python=${SPARK_EXECUTOR_PYTHON}"
fi

# 007의 `common` 패키지를 executor에도 실어 보낸다. 드라이버는 `./ai` 마운트를
# PYTHONPATH로 보지만 **executor는 호스트에서 돌아 그 마운트를 못 본다** — UDF가
# `common.urlnorm.dedup_key`를 부르므로 `ModuleNotFoundError`로 죽는다(2026-09-04).
# `--py-files`에 넘길 zip을 매번 다시 만든다(멱등이고 1초도 안 걸린다).
# `/opt/ai`는 읽기 전용이라 쓰기 가능한 ivy 캐시 쪽에 만든다.
SPARK_COMMON_ZIP="${SPARK_COMMON_ZIP:-/opt/ivy/ai-common.zip}"
# 담을 패키지. `jobs/`가 실제로 부르는 것만 넣는다 —
# `etl_news.py`는 `common`, `financial_normalize.py`는 `common`·`collector`를 쓴다.
SPARK_PY_PACKAGES="${SPARK_PY_PACKAGES:-common collector}"
PY_FILES=""

SPARK_NET=""
if [ -n "${SPARK_DRIVER_HOST:-}" ]; then
    SPARK_NET="--conf spark.driver.host=${SPARK_DRIVER_HOST}"
    SPARK_NET="${SPARK_NET} --conf spark.driver.bindAddress=0.0.0.0"
    SPARK_NET="${SPARK_NET} --conf spark.driver.port=7078"
    SPARK_NET="${SPARK_NET} --conf spark.driver.blockManager.port=7079"
fi

mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/daily-$DATE.log"

STEP="시작 전"
STARTED=$(date +%s)

# ①-b 일봉 갱신 결과. 그 단계는 실패해도 체인을 세우지 않으므로(뉴스가 더 무겁다)
# 체인 결과(`pipeline_daily_result`)만 보면 **매일 조용히 실패해도 정상으로 보인다.**
# 차트가 어제 값에 멈춘 채 아무도 모르는 상태가 바로 그것이다 — 별도 지표로 낸다.
DAILY_PRICE_RESULT=0

# ②-b 재무 수집 결과. 일봉과 같은 이유로 별도 지표다 — 체인을 세우지 않는 단계는
# 체인 결과에 묻힌다. **2=건너뜀**(수집 요일이 아니다)을 0·1과 나눠 둔다: 이 단계는
# 주 1회만 돌므로 나머지 엿새의 0을 "성공"으로 읽으면 실패를 영영 못 본다.
FINANCIAL_RESULT=2

# 재무 수집 요일 (1=월 … 7=일, `date +%u`). 공시는 분기 단위라 매일 받을 이유가 없고,
# EDGAR companyfacts는 종목당 4~8MB라 미국 24종목이면 하루 100MB가 넘는다(007 T081 ㉠).
# 수요일인 이유는 특별하지 않다 — 주말을 피하고 월요일 적체를 비켜선 자리다.
FINANCIAL_COLLECT_DOW="${PIPELINE_FINANCIAL_COLLECT_DOW:-3}"

# ①-c 환율 소급 결과. 일봉·재무와 같은 이유로 별도 지표다. **2=끄거나 건너뜀**이다.
FX_BACKFILL_RESULT=2

# 환율 소급을 체인에 붙일지. 구간을 다 채우면 부를 날이 0이 되어 저절로 즉시 끝나므로,
# 끝난 뒤에 0으로 바꾸지 않아도 된다. 되돌려야 할 일이 생기면 이 값만 0으로 둔다.
FX_BACKFILL_ENABLED="${PIPELINE_FX_BACKFILL_ENABLED:-1}"

# 소급 구간. 시작은 009가 정한 시장 백필 구간의 시작이고, 끝은 이미 채워진 구간의
# 앞이다(2026-09-15 기준 `fx_rate` 최솟값이 2022-06-28). 겹쳐도 이미 받은 날짜는 부르지
# 않으므로 해롭지 않고, 넉넉히 잡아 두면 중간에 빈 날이 드러나도 함께 메운다.
FX_BACKFILL_FROM="${PIPELINE_FX_BACKFILL_FROM:-2016-08-01}"
FX_BACKFILL_TO="${PIPELINE_FX_BACKFILL_TO:-2024-10-03}"

# 지표를 Pushgateway로 보낸다. 배치는 짧게 살고 죽으므로 Prometheus가 긁어갈 수 없다.
# 이 이미지에는 curl이 없다 — docker CLI 이미지의 wget을 쓴다.
push_metrics() {
    [ -n "${PUSHGATEWAY_URL:-}" ] || return 0
    rc="$1"
    elapsed="$2"
    if [ "$rc" -eq 0 ]; then result=0; else result=1; fi
    body="# HELP pipeline_daily_result 새벽 배치 체인 결과. 0=성공, 1=실패
# TYPE pipeline_daily_result gauge
pipeline_daily_result ${result}
# HELP pipeline_daily_duration_seconds 체인 전체 소요 시간
# TYPE pipeline_daily_duration_seconds gauge
pipeline_daily_duration_seconds ${elapsed}
# HELP pipeline_daily_last_run_timestamp 체인이 끝난 시각(유닉스 초)
# TYPE pipeline_daily_last_run_timestamp gauge
pipeline_daily_last_run_timestamp $(date +%s)
# HELP pipeline_daily_price_result 일봉 갱신 결과. 0=성공, 1=실패. 체인은 이 실패로 멈추지 않는다
# TYPE pipeline_daily_price_result gauge
pipeline_daily_price_result ${DAILY_PRICE_RESULT}
# HELP pipeline_financial_collect_result 재무 수집 결과. 0=성공, 1=실패, 2=건너뜀(수집 요일 아님). 체인은 이 실패로 멈추지 않는다
# TYPE pipeline_financial_collect_result gauge
pipeline_financial_collect_result ${FINANCIAL_RESULT}
# HELP pipeline_fx_backfill_result 환율 소급 결과. 0=성공, 1=실패, 2=끔. 체인은 이 실패로 멈추지 않는다
# TYPE pipeline_fx_backfill_result gauge
pipeline_fx_backfill_result ${FX_BACKFILL_RESULT}
"
    if ! wget -q -O /dev/null --post-data="$body" \
         "${PUSHGATEWAY_URL%/}/metrics/job/pipeline_daily/partition/${DATE}" 2>/dev/null
    then
        echo "!!! Pushgateway 전송 실패 — 지표만 못 갔다. 배치 결과는 위 줄이 진실이다"
    fi
}

# 어떻게 끝나든 이 함수가 마지막 줄을 쓴다.
finish() {
    rc=$?
    elapsed=$(( $(date +%s) - STARTED ))
    if [ "$rc" -eq 0 ]; then
        echo "=== $(date) 완료 · ${elapsed}초 ==="
    else
        echo "=== $(date) 실패 · 단계 '${STEP}' · 종료코드 ${rc} · ${elapsed}초 ==="
        echo "    재실행이 복구 절차다(모든 단계 멱등, FR-013):"
        echo "    docker exec ${PROJECT}-scheduler-1 /opt/scheduler/pipeline-daily.sh ${DATE}"
        echo "    배포가 컨테이너를 재생성하면 docker exec로 붙은 이 체인도 함께 끊긴다 —"
        echo "    그 경우 종료코드가 137(SIGKILL)이나 0이 아닌 값으로 남는다."
        if [ "$rc" = 124 ] || [ "$rc" = 137 ]; then
            echo "    종료코드 ${rc}는 단계 상한 초과다. Spark 단계라면 YARN이 자원을 안 준 것을"
            echo "    의심한다 — 노드 상태부터 본다(UNHEALTHY면 디스크가 90%를 넘은 것이다):"
            echo "    curl -s http://\$(hostname -I | awk '{print \$1}'):8088/ws/v1/cluster/nodes"
        fi
    fi
    push_metrics "$rc" "$elapsed"
}

echo "로그: $LOG" >&2
# 블록 대신 스크립트 전체를 돌려 둔다 — 그래야 trap이 쓰는 마지막 줄도 로그에 들어간다.
exec >> "$LOG" 2>&1
trap finish EXIT

echo "=== $(date) 시작 · 파티션 ${DATE} ==="

# 잡을 부르는 유일한 통로. 컨테이너 이름은 compose 규칙(<project>-<service>-1)을 따른다.
run() {
    svc="$1"
    shift
    STEP="$svc: $*"
    container="${PROJECT}-${svc}-1"
    echo "--- $(date '+%H:%M:%S') ${svc}: $*"
    # 파이프를 쓰지 않는다 — `docker inspect | grep -q`는 SIGPIPE로 조용히 어긋난다
    # (research.md R12에 같은 사고가 있다).
    state=$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || echo 없음)
    if [ "$state" != "true" ]; then
        echo "!!! ${container}가 실행 중이 아니다(state=${state}) — data 프로파일이 떠 있는지 확인"
        return 1
    fi
    docker exec "$container" "$@"
}

# ① 캘린더·매크로(국고채·유가·금·환율) 갱신 — 007 FR-002
#
# 일봉은 여기서 뺐다(①-b). 매크로 실모드는 ECOS·KIS·수출입은행 셋에 걸려 있고 하나라도
# 그날 0건이면 `fetch_ecos_series`가 예외로 세운다 — `set -eu` 아래라 체인이 여기서 끝나고
# 뉴스가 통째로 안 만들어진다. 일봉은 KIS 하나만 보므로 그 위험과 묶어 둘 이유가 없다.
if [ "$COLLECTOR_MOCK" = "1" ]; then
    echo "    (매크로는 목 데이터로 돈다. PIPELINE_COLLECTOR_MOCK=0으로 끄면 ECOS·수출입은행 실키가 필요하다)"
    run collector-batch python -m collector.batch_daily --only calendar,macro --mock
else
    run collector-batch python -m collector.batch_daily --only calendar,macro
fi

# ①-b 일봉 — **항상 KIS 실데이터**. 007 FR-002, S15P21E103-15
#
# 목으로 돌리지 않는다. 목 생성기는 국내 전 종목을 7만 원, 미국 전 종목을 130달러에서
# 출발시키는 랜덤워크라 차트가 현재가와 다른 세계를 그린다(52주 최고 대비가 168.8%로 나왔다).
#
# **실패해도 체인을 멈추지 않는다.** `if !`로 감싸면 `set -e`가 유예된다. 일봉이 하루 비어도
# 어제 값이 그대로 남아 차트는 그려지지만, 여기서 멈추면 그날 뉴스가 통째로 사라진다.
# 무게가 다르다.
#
# **상한 15분.** 백필 클라이언트는 장중 지연을 견디려고 30초 타임아웃에 5회 재시도다
# (`price_kis.make_client`). KIS가 죽어 있으면 종목당 최대 157초 × 48종목 = 2시간이 되어
# 09:00 화면 반영(007 FR-026)을 놓친다. 정상 실행은 3~5분이다.
if ! run collector-batch timeout 900 python -m collector.batch_daily --only daily_price; then
    DAILY_PRICE_RESULT=1
    echo "!!! 일봉 갱신 실패 — 어제 값을 유지하고 다음 단계로 간다."
    echo "    차트가 어제에 멈춘다. 지표 pipeline_daily_price_result=1로도 나간다."
    echo "    수동 재실행: docker exec ${PROJECT}-collector-batch-1 \\"
    echo "                 python -m collector.batch_daily --only daily_price"
fi

# ①-c 환율 소급 — 009 FR-003 · T006. **끝나면 저절로 아무것도 하지 않는다.**
#
# 2016-08-01까지 거슬러 채워야 하는데 수출입은행 쿼터가 일 1,000회다. 한 번에 다 못 받아
# 여러 날에 나눠 받는다. 그동안 사람이 매일 명령을 기억해서 치는 방식이었는데, 하루
# 빠뜨리면 그만큼 밀리고 빠뜨린 줄도 모른다. 그래서 체인에 붙인다.
#
# **이미 받은 날짜는 부르지 않는다.** 구간을 다 채우면 부를 날이 0이 되어 이 단계는
# 즉시 끝난다. 다 끝난 뒤에 지우지 않아도 되므로 지우는 것을 기억할 필요도 없다.
#
# **상한은 기본값 500을 그대로 쓴다.** 나머지 500은 위 ①의 매크로가 그날 환율을 받는
# 몫과 여유분이다. 쿼터를 다 쓰면 그날 실시간 환율이 안 들어와 003 주문 환산이 멈춘다.
#
# **`--no-announcement-file`을 주지 않는다.** `collector-batch`에는 `/data` 마운트가 없어
# 그 인자를 주면 마지막 flush에서 `FileNotFoundError`로 죽는다(2026-09-15 실측). 그 시점에
# 적재는 이미 끝나 있어 데이터는 안전하지만 종료코드가 1이 되어 실패로 읽힌다.
#
# **실패해도 체인을 멈추지 않는다.** 일봉(①-b)과 같은 이유다 — 소급이 하루 밀리는 것과
# 그날 뉴스가 통째로 사라지는 것은 무게가 다르다.
if [ "$FX_BACKFILL_ENABLED" = "1" ]; then
    FX_BACKFILL_RESULT=0
    if ! run collector-batch timeout 900 python -m collector.batch_daily \
            --only fx_rate --from "$FX_BACKFILL_FROM" --to "$FX_BACKFILL_TO"; then
        FX_BACKFILL_RESULT=1
        echo "!!! 환율 소급 실패 — 다음 실행이 이어서 받는다. 이미 받은 날짜는 다시 부르지 않는다."
    fi
fi

# `common`을 담은 zip을 만든다. 실패하면 그 자리에서 체인이 멈춘다 — 조용히 넘어가면
# 다음 단계가 `ModuleNotFoundError`로 죽고 원인이 한 겹 멀어진다.
if [ -n "$SPARK_COMMON_ZIP" ]; then
    run spark-client python3 -c         "import os, zipfile, sys
zp, root, pkgs = sys.argv[1], '/opt/ai', sys.argv[2].split()
with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
    n = 0
    for pkg in pkgs:
        base = os.path.join(root, pkg)
        if not os.path.isdir(base):
            raise SystemExit('%s 가 %s 에 없다' % (pkg, root))
        for d, _, fs in os.walk(base):
            if '__pycache__' in d:
                continue
            for f in fs:
                if f.endswith('.py'):
                    full = os.path.join(d, f)
                    z.write(full, os.path.relpath(full, root))
                    n += 1
print('%s — 패키지 %s · 파일 %d개' % (zp, ','.join(pkgs), n))"         "${SPARK_COMMON_ZIP}" "${SPARK_PY_PACKAGES}"
    PY_FILES="--py-files ${SPARK_COMMON_ZIP}"
fi

# **Spark 단계 상한.** `spark-submit`은 YARN이 자원을 안 주면 `ACCEPTED`에서 **영원히
# 기다린다.** 실패가 아니라 대기라 `set -e`가 잡지 못하고, 체인은 끝나지도 죽지도 않은 채
# 매달려 있는다. 2026-09-10 새벽 배치가 그렇게 3시간 46분을 서 있다가 배포에 끊겼고,
# 그 사이 뉴스가 통째로 안 만들어졌다(S15P21E103-213).
#
# 자원이 없는 이유는 그날마다 다르다 — 그날은 pm 노드 디스크가 90%를 넘어 NodeManager가
# UNHEALTHY로 빠지고 클러스터가 1 vcore로 줄어 있었다. 원인을 이 스크립트가 알 수는 없고,
# 알 필요도 없다. **여기서 필요한 것은 무한 대기를 유한하게 만드는 것 하나다.**
#
# 20분은 실측(235초·476초)의 2.5배이고 SC-001의 1시간 게이트 안에 두 단계를 다 넣어도
# 여유가 남는 값이다. `-k 60`은 SIGTERM 뒤 60초를 더 주는 것인데, 그 시간이 필요한 이유는
# **spark-submit의 종료 훅이 YARN 앱을 대신 죽여 주기 때문이다** — 곧바로 SIGKILL하면
# 훅이 못 돌아 앱이 자원을 쥔 채 고아로 남는다.
SPARK_STEP_TIMEOUT="${PIPELINE_SPARK_STEP_TIMEOUT:-1200}"

# ② 뉴스 ETL — Kafka 누적분 → 소스별 필터·URL 정규화 중복 제거 → Parquet (007 FR-003·FR-005)
#    컨테이너 안 경로는 /opt/spark-jobs다(compose의 ./jobs 마운트 지점).
# shellcheck disable=SC2086  # SPARK_NET은 여러 인자다 — 일부러 나눠 넘긴다
run spark-client timeout -k 60 "$SPARK_STEP_TIMEOUT" \
    /opt/spark/bin/spark-submit --master yarn $SPARK_JARS $SPARK_NET $SPARK_PY $PY_FILES \
    /opt/spark-jobs/etl_news.py --date "$DATE"

# ②-b 재무 수집 — EDGAR(미국)·DART(국내) 공시 → `financial_fact` (007 FR-002·021, T081)
#
# **③ 정규화보다 앞에 있어야 한다.** ③은 `financial_fact`에 이미 있는 공시를 다시 계산할
# 뿐이라, 수집이 없으면 매일 같은 값을 덮어쓴다. 실제로 그렇게 돌았다 — 2026-09-15 운영에서
# 국내 24종목의 참고 지표가 예외 없이 비어 있었다(`industryCount`까지 0이라 업종 평균도
# 만들어지지 않았다). 007 T079가 같은 성질의 사고를 한 번 기록했고, 이 단계가 없는 한
# 다음 공시도 들어오지 않는다.
#
# **주 1회만 돈다.** 위 `FINANCIAL_COLLECT_DOW` 주석에 근거가 있다. 요일을 바꾸려면 그
# 환경변수를 주면 되고, 수동 실행은 요일과 무관하게 아래 `docker exec` 한 줄이다.
#
# **실패해도 체인을 멈추지 않는다.** 일봉(①-b)과 같은 이유다 — 여기서 멈추면 그날 뉴스
# 토픽과 제목이 통째로 사라지는데, 재무는 분기에 한 번 바뀌는 값이라 무게가 다르다.
# 외부 API 둘에 의존하는 단계라 실패가 잦을 수 있다는 점도 같다.
#
# **상한 30분.** EDGAR가 종목당 4~8MB·1.2~1.8초라 미국 24종목이 1분 안쪽이고 DART는 기간
# 넷을 도는데, SEC나 DART가 느려질 때를 감안해도 이 정도면 넉넉하다. 일봉(15분)보다 긴 것은
# 받는 양이 두 자릿수로 크기 때문이다.
if [ "$(date +%u)" = "$FINANCIAL_COLLECT_DOW" ]; then
    if run collector-batch timeout 1800 python -m collector.financial; then
        FINANCIAL_RESULT=0
    else
        FINANCIAL_RESULT=1
        echo "!!! 재무 수집 실패 — 지난 공시를 그대로 두고 다음 단계로 간다."
        echo "    참고 지표가 지난번 값에 멈춘다. 지표 pipeline_financial_collect_result=1로도 나간다."
        echo "    수동 재실행: docker exec ${PROJECT}-collector-batch-1 \\"
        echo "                 python -m collector.financial"
    fi
else
    echo "--- $(date '+%H:%M:%S') 재무 수집: 건너뜀 (수집 요일 ${FINANCIAL_COLLECT_DOW}, 오늘 $(date +%u))"
fi

# ③ 재무 정규화 — 업종 평균·지표 (FR-012)
# shellcheck disable=SC2086  # SPARK_NET은 여러 인자다 — 일부러 나눠 넘긴다
run spark-client timeout -k 60 "$SPARK_STEP_TIMEOUT" \
    /opt/spark/bin/spark-submit --master yarn $SPARK_JARS $SPARK_NET $SPARK_PY $PY_FILES \
    /opt/spark-jobs/financial_normalize.py

# ④ 토픽 생성 — 국가별 순차. 키워드 → 군집 → 업종 매핑.
#    품질 QA(FR-012 "매 배치 후")는 batch.run 안에서 파티션마다 함께 돈다 — 별도 단계가 아니다.
for country in $COUNTRIES; do
    run ai-batch python -m batch.run --date "$DATE" --country "$country"
done

# ⑤ 제목·요약 — LLM은 이 컨테이너에서만 호출된다(헌법 IV).
#    --country 생략 = 5개국 전부. 이미 생성된 토픽은 건너뛴다(FR-013).
run report-generate python -m report.run --date "$DATE"
