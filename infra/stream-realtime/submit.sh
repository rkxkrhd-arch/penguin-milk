#!/usr/bin/env bash
# 008 T054 — 상시 스트림 잡 `stream-realtime`의 실행 주체 (FR-008·FR-012, SC-007)
#
# 이 스크립트가 컨테이너의 PID 1이 되고, 마지막 줄의 `exec`로 spark-submit JVM에
# 자리를 넘긴다. `exec`가 중요하다 — 쉘이 PID 1로 남으면 SIGTERM이 JVM에 닿지 않아
# `docker stop`이 10초 타임아웃까지 기다리고 `restart` 정책의 판정도 흐려진다.
#
# 상시 잡이라 cron이 부르지 않는다. 죽으면 Docker의 `restart: unless-stopped`가
# 되살리고, 이어 읽기는 체크포인트가 보장한다(SC-007). 상주 정책은 이 파일이 아니라
# 서버 오버레이(deploy/compose.{pm,pma}.yml)에 있다 — 이유는 그 파일 주석.
#
# 새벽 배치 체인(infra/scheduler/pipeline-daily.sh)과 형제 스크립트다. 플래그 조립
# 방식이 거의 같은데 합치지 않은 이유는 셋이 다르기 때문이다:
#   1. 배치는 잡마다 죽고 살지만 이쪽은 한 번 떠서 계속 돈다(awaitTermination).
#   2. 드라이버 포트가 달라야 한다 — 겹치면 새벽 배치와 충돌한다.
#   3. 필요한 jar가 Kafka 커넥터 하나뿐이다(아래 참고).
set -euo pipefail

MASTER="${STREAM_MASTER:?STREAM_MASTER 없음 — yarn 또는 local[*]}"
CHECKPOINT="${STREAM_CHECKPOINT:?STREAM_CHECKPOINT 없음}"
JOB="${STREAM_JOB:-/opt/spark-jobs/stream_realtime.py}"

# 스킴은 있고 authority가 빈 URI(`hdfs:///...`)를 앞에서 막는다. Hadoop은 이때
# `fs.defaultFS`로 폴백하지 않고 첫 마이크로배치에서야 죽는다 — 드라이버가 뜨고
# YARN 앱이 RUNNING까지 간 뒤라 원인이 멀리서 보인다(2026-09-04에 그렇게 겪었다).
# `HDFS_NAMENODE`가 비어 있으면 오버레이의 `hdfs://${HDFS_NAMENODE}/...`가 정확히
# 그 꼴이 되므로, 여기서 즉시 세운다.
#
# **`file://`는 빈 authority가 정상이다** — 로컬 파일 시스템에는 가리킬 호스트가 없다.
# 그래서 `hdfs:///`와 같은 꼴이어도 통과시킨다. 이 예외가 없으면 pma가 체크포인트를
# 로컬로 지정할 방법이 없다(아래 `/*` 항목 참고).
case "$CHECKPOINT" in
    file://*) ;;                    # file:/// 또는 file://host/ — 로컬 FS, authority가 비어도 정상
    # **스킴이 없으면 로컬이 아니라 `fs.defaultFS`로 간다.** pma는 pm 하둡 클러스터의
    # DataNode라 `/opt/hadoop-conf`의 `fs.defaultFS`가 `hdfs://<pm>:8020`이고, 그래서
    # `local[*]`이어도 이 경로가 **pm HDFS로 해소된다** — 2026-09-08에 pma 첫 기동에서
    # 실제로 그랬다(`Checkpoint root /checkpoint/stream_realtime resolved to
    # hdfs://172.26.6.120:8020/...`). FR-024가 막으려던 pm 의존이 조용히 생기고, 게다가
    # NameNode가 배정한 pma 자신의 DataNode에 컨테이너가 못 닿아 쓰기마다 60초를
    # 버린다. **로컬을 원하면 `file://`를 명시할 것** — 이 항목에 기대지 않는다.
    /*) ;;                          # 스킴 없는 절대 경로 — defaultFS로 해소된다(의도한 곳인지 확인할 것)
    *://[!/]*) ;;                   # scheme://권한부/... — 통과
    *)
        echo "!! STREAM_CHECKPOINT에 권한부가 없다: $CHECKPOINT" >&2
        echo "   hdfs://<namenode>:<port>/경로 꼴로 준다. HDFS_NAMENODE가 비었는지 확인한다." >&2
        echo "   로컬 파일 시스템을 원하면 file:///경로 꼴로 준다." >&2
        exit 2
        ;;
esac

# Kafka 커넥터만 받는다. 새벽 배치는 PostgreSQL JDBC도 받지만 이 잡은 **JDBC를 쓰지
# 않는다** — 쓰기가 foreachBatch 안의 psycopg(드라이버 프로세스)로 나간다. 안 쓰는
# 패키지를 받으면 재시작마다 ivy 해석만 길어진다.
# 버전은 이미지의 Spark·Scala와 정확히 맞아야 한다(3.5.7 / 2.12).
JARS="--packages org.apache.spark:spark-sql-kafka-0-10_${SPARK_SCALA_VERSION:-2.12}:${SPARK_VERSION:-3.5.7}"
# ivy 캐시를 공유 데이터에 둬서 재시작마다 다시 받지 않는다. spark-client와 같은 볼륨을
# 쓰지만 파일이 겹치지 않는다 — ivy는 좌표별 디렉터리로 나눠 담는다.
JARS="${JARS} --conf spark.jars.ivy=/opt/ivy"

# 컨테이너 안 드라이버를 YARN이 되찾아올 수 있게 하는 conf. 아무 설정 없이 제출하면
# 드라이버가 자기 호스트명을 컨테이너 ID로 알려 주고 ApplicationMaster가 그것을
# 해석하지 못해 죽는다(`UnknownHostException`, 2026-09-03 배치에서 먼저 겪었다).
# 포트는 **새벽 배치의 7078/7079와 달라야 한다**(Clarifications 2026-09-04).
# 주소가 없으면 아무것도 붙이지 않는다 — `local[*]`로 도는 pma·로컬에서는 필요 없다.
NET=""
if [ -n "${STREAM_DRIVER_HOST:-}" ]; then
    NET="--conf spark.driver.host=${STREAM_DRIVER_HOST}"
    NET="${NET} --conf spark.driver.bindAddress=0.0.0.0"
    NET="${NET} --conf spark.driver.port=${STREAM_DRIVER_PORT_INTERNAL:-7080}"
    NET="${NET} --conf spark.driver.blockManager.port=${STREAM_BLOCKMANAGER_PORT_INTERNAL:-7081}"
fi

# executor가 쓸 파이썬. PySpark는 드라이버와 워커의 마이너 버전이 같아야 돈다
# (`PYTHON_VERSION_MISMATCH`). 이 잡은 파이썬 UDF가 없어 executor에 파이썬 워커가
# 뜨지 않을 수도 있지만, 뜨는 경우를 배치와 같은 방식으로 막아 둔다(008 T062).
PY=""
if [ -n "${SPARK_EXECUTOR_PYTHON:-}" ]; then
    PY="--conf spark.pyspark.python=${SPARK_EXECUTOR_PYTHON}"
fi

echo "stream-realtime 제출: master=${MASTER} checkpoint=${CHECKPOINT}"

# shellcheck disable=SC2086  # JARS·NET·PY는 여러 인자다 — 일부러 나눠 넘긴다
exec /opt/spark/bin/spark-submit --master "$MASTER" $JARS $NET $PY \
    "$JOB" --checkpoint "$CHECKPOINT"
