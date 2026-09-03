#!/bin/sh
# 008 FR-012 — 새벽 배치 체인. 잡의 내용·멱등성은 007 소관이고, 이 스크립트는 순서와
# 실행 자원만 책임진다(008 tasks T025b, analyze C6 스코프 경계).
#
# 수동 실행: docker exec <project>-scheduler-1 /opt/scheduler/pipeline-daily.sh [YYYY-MM-DD]
# 재실행이 곧 복구 절차다 — 모든 단계가 멱등이라(FR-013) 완료된 단계는 다시 돌아도 같은 결과다.
set -eu

PROJECT="${COMPOSE_PROJECT_NAME:-s15p21e103}"
DATE="${1:-$(date +%F)}"
LOG_DIR="${PIPELINE_LOG_DIR:-/data/pipeline-logs}"
COUNTRIES="${PIPELINE_COUNTRIES:-KR US CN JP DE}"

mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/daily-$DATE.log"

# 잡을 부르는 유일한 통로. 컨테이너 이름은 compose 규칙(<project>-<service>-1)을 따른다.
run() {
    svc="$1"
    shift
    container="${PROJECT}-${svc}-1"
    echo "--- $(date '+%H:%M:%S') ${svc}: $*"
    if ! docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null | grep -qx true; then
        echo "!!! ${container}가 실행 중이 아니다 — data 프로파일이 떠 있는지 확인" >&2
        return 1
    fi
    docker exec "$container" "$@"
}

{
    echo "=== $(date) 시작 · 파티션 ${DATE} ==="

    # ① 캘린더·일봉·매크로(국고채·유가·금·환율) 갱신 — 007 FR-002
    run collector-batch python -m collector.batch_daily

    # ② 뉴스 ETL — Kafka 누적분 → 소스별 필터·URL 정규화 중복 제거 → Parquet (007 FR-003·FR-005)
    #    컨테이너 안 경로는 /opt/spark-jobs다(compose의 ./jobs 마운트 지점).
    run spark-client /opt/spark/bin/spark-submit --master yarn \
        /opt/spark-jobs/etl_news.py --date "$DATE"

    # ③ 재무 정규화 — 업종 평균·지표 (FR-012)
    run spark-client /opt/spark/bin/spark-submit --master yarn \
        /opt/spark-jobs/financial_normalize.py

    # ④ 토픽 생성 — 국가별 순차. 키워드 → 군집 → 업종 매핑.
    #    품질 QA(FR-012 "매 배치 후")는 batch.run 안에서 파티션마다 함께 돈다 — 별도 단계가 아니다.
    for country in $COUNTRIES; do
        run ai-batch python -m batch.run --date "$DATE" --country "$country"
    done

    # ⑤ 제목·요약 — LLM은 이 컨테이너에서만 호출된다(헌법 IV).
    #    --country 생략 = 5개국 전부. 이미 생성된 토픽은 건너뛴다(FR-013).
    run report-generate python -m report.run --date "$DATE"

    echo "=== $(date) 완료 ==="
} >> "$LOG" 2>&1
