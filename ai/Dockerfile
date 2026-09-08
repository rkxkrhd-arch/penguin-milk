# 007 파이프라인 공용 이미지 — ai-batch · 상시 수집기 4종 · collector-batch · quality
# (상시 수집기 = collector-news-gdelt · collector-news-rss · collector-price · collector-fx.
#  舊 collector-stream 한 서비스를 2026-09-04에 데몬별로 갈랐다 — 008 T054)
#
# report-generate는 이 이미지를 쓰지 않는다 — LLM을 부르는 컨테이너를 하나로 묶어
# 두는 것이 헌법 IV의 격리다(ai/report/Dockerfile 참고).
#
# 2026-09-03까지는 `anthropic` SDK가 그 이미지에만 설치되는 것이 격리 장치였다. GMS
# 전환(T067)으로 SDK가 필요 없어져(표준 라이브러리 POST 한 번) 그 근거는 사라졌고,
# 지금은 `GMS_KEY`를 받는 컨테이너를 분리하는 것과 `ai/tests/test_llm_isolation.py`가
# 그 자리를 대신한다.
FROM python:3.12-slim

WORKDIR /app

# 빌드 도구(build-essential) 없음 — requirements 12개 전부 cp312 휠이 있어 컴파일이
# 필요 없다(kiwipiepy 0.23.2는 cp39-abi3 휠, 2026-09-03 인프라 점검 확인).

COPY requirements.txt .
# torch는 CPU 전용 인덱스에서 먼저 받는다 — PyPI 기본 휠은 NVIDIA CUDA 런타임 수 GB를
# 동반하는데 pm에 GPU가 없어 전부 사장 용량이다(이미지 10.6GB의 원인, S15P21E103-133).
# 버전은 requirements.txt의 핀과 같아야 한다.
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.14.0 \
    && pip install --no-cache-dir -r requirements.txt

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
