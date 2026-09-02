# 007 파이프라인 공용 이미지 — ai-batch · collector-stream · collector-batch · quality
#
# report-generate는 이 이미지를 쓰지 않는다. `anthropic` SDK가 그 컨테이너에만 있어야
# 하기 때문이다(헌법 IV) — ai/report/Dockerfile이 따로 있고, 여기에는 SDK가 없어서
# 실수로 임포트하는 코드를 써도 빌드가 아니라 실행에서 즉시 터진다.
FROM python:3.12-slim

WORKDIR /app

# 빌드 도구는 휠이 없는 패키지(kiwipiepy 등)를 위한 것 — 설치 후 지워 이미지를 줄인다
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && apt-get purge -y --auto-remove build-essential

COPY . .

# 임베딩 모델 캐시 — 볼륨으로 마운트해 컨테이너 재생성마다 다시 받지 않는다
ENV HF_HOME=/models \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

# 진입점은 compose의 command가 정한다(모듈마다 다르다):
#   python -m batch.run --date ... --country ...
#   python -m collector.news_gdelt
#   python -m backfill.run --from ... --to ...
CMD ["python", "-c", "print('command를 지정해 실행한다 — docker-compose.yml 참고')"]
