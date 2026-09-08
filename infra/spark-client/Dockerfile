# 008 T050·T062 — spark-client 이미지에 psycopg[binary]만 얹는다.
#
# `jobs/financial_normalize.py`는 Spark 세션을 만들지 않고(그 파일 헤더) psycopg로
# PostgreSQL에 직접 upsert하는데, `apache/spark` 이미지에는 psycopg가 없다. 그래서
# 새벽 배치 체인(infra/scheduler/pipeline-daily.sh)의 ③단계가 매일
# `ModuleNotFoundError: No module named 'psycopg'`로 죽었다 — 2026-09-05·09-06 cron
# 로그(daily-*.log)에서 확인. `etl_news.py`는 Hadoop FS API만 쓰므로 영향이 없었고,
# 그래서 ②단계까지는 통과하면서 ③에서 끊겼다.
#
# 근본 정렬(Spark 4.x / Python 3.12로 007 스택과 통일)은 발표(D7) 이후다(T062). 그때
# 이 Dockerfile과 host의 python3.10 PPA(SPARK_EXECUTOR_PYTHON)를 함께 걷어낸다.
# 버전은 007 스택(ai/requirements.txt)과 맞춘다 — 같은 DB에 두 경로로 붙으므로 클라이언트
# 라이브러리가 갈리면 타입 변환이 어긋날 수 있다.
FROM apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu

USER root
RUN pip install --no-cache-dir "psycopg[binary]==3.3.4"
USER spark
