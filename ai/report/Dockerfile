# report-generate 전용 이미지 — 007에서 언어 모델을 부르는 유일한 컨테이너 (헌법 IV)
#
# 2026-09-03까지 이 이미지를 공용(ai/Dockerfile)과 갈라놓은 이유는 `anthropic` SDK가
# 여기에만 설치되는 것이었다. GMS 전환으로 SDK가 필요 없어져(표준 라이브러리 POST 한 번)
# 그 근거는 사라졌지만 **컨테이너는 계속 나눈다** — `GMS_KEY`를 받는 유일한 컨테이너를
# 분리해 두는 것 자체가 격리이고, 008의 기동 검사(FR-011)도 그 경계를 본다.
# 코드 수준 격리는 tests/test_llm_isolation.py가 지킨다.
#
# 빌드 컨텍스트는 `ai/`다 (report/ 가 아니다) — 공용 모듈(common·batch)을 함께 넣어야
# 하기 때문. docker-compose.yml의 context/dockerfile 지정을 참고.
FROM python:3.12-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*

# report/requirements.txt는 공용 목록을 포함한다 (LLM SDK 없음 — 표준 라이브러리 POST)
COPY requirements.txt ./requirements.txt
COPY report/requirements.txt ./report/requirements.txt
RUN pip install --no-cache-dir -r report/requirements.txt \
    && apt-get purge -y --auto-remove build-essential

COPY . .

ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

# 실행: python -m report.run --date 2026-08-28 [--country us] [--mock]
CMD ["python", "-c", "print('command를 지정해 실행한다 — docker-compose.yml 참고')"]
