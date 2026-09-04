# 008 T054 — 상시 스트림 드라이버 이미지 (FR-008)
#
# 왜 apache/spark 원본을 그대로 쓰지 않는가:
# `jobs/stream_realtime.py`의 `foreachBatch(handle)`은 배치를 드라이버로 `collect()`한 뒤
# `process_batch()`에서 **드라이버 프로세스 안에서** psycopg·redis를 임포트한다
# (그 파일 §process_batch — 지연 임포트라 모듈 임포트만으로는 안 드러난다).
# 원본 이미지에는 둘 다 없어 첫 마이크로배치에서 ModuleNotFoundError로 죽는다.
#
# 버전은 `ai/requirements.txt`의 핀과 같아야 한다 — 같은 PostgreSQL에 백엔드 JDBC와
# 이 경로가 함께 붙는데 드라이버가 갈리면 타입 변환이 어긋날 수 있다(spark-client의
# `--packages org.postgresql:postgresql:42.7.4` 주석과 같은 이유).
FROM apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu

# 이미지 기본 사용자는 185(spark)라 pip 설치 권한이 없다. 설치만 root로 하고 되돌린다.
USER root
RUN pip install --no-cache-dir \
        "psycopg[binary]==3.3.4" \
        "redis==6.4.0"
USER 185
