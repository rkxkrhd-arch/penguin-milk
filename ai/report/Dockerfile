# report-generate 전용 이미지 — 007에서 언어 모델을 부르는 유일한 컨테이너 (헌법 IV)
#
# 공용 이미지(ai/Dockerfile)와 갈라놓은 이유가 이것 하나다: `anthropic` SDK가 여기에만
# 설치되어, 다른 컨테이너에서는 실수로 임포트하려 해도 패키지 자체가 없다. 코드 리뷰가
# 아니라 이미지 경계로 격리를 강제한다.
#
# 빌드 컨텍스트는 `ai/`다 (report/ 가 아니다) — 공용 모듈(common·batch)을 함께 넣어야
# 하기 때문. docker-compose.yml의 context/dockerfile 지정을 참고.
FROM python:3.12-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*

# report/requirements.txt는 `-r ../requirements.txt`로 공용 목록을 포함하고 anthropic만 더한다
COPY requirements.txt ./requirements.txt
COPY report/requirements.txt ./report/requirements.txt
RUN pip install --no-cache-dir -r report/requirements.txt \
    && apt-get purge -y --auto-remove build-essential

COPY . .

ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

# 실행: python -m report.run --date 2026-08-28 [--country us] [--mock]
CMD ["python", "-c", "print('command를 지정해 실행한다 — docker-compose.yml 참고')"]
