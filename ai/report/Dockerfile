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

# report/requirements.txt는 공용 목록을 포함한다 (LLM SDK 없음 — 표준 라이브러리 POST)
COPY requirements.txt ./requirements.txt
COPY report/requirements.txt ./report/requirements.txt

# torch는 CPU 전용 인덱스에서 먼저 받는다. **`ai/Dockerfile`에는 이 줄이 있었는데 여기에는
# 없었다**(S15P21E103-133이 공용 이미지만 고쳤다). 그래서 pip가 PyPI 기본 휠을 받아
# NVIDIA CUDA 런타임이 통째로 딸려 왔다 — pm에 GPU가 없으므로 전부 사장 용량이다.
#
# 2026-09-10 pm 실측(`docker run`으로 이미지 안을 직접 확인):
#   report-generate  torch 2.14.0+cu130   site-packages/nvidia 3.2GB   torch 1.2GB   이미지 10.6GB
#   ai-batch         torch 2.14.0+cpu     nvidia 디렉터리 없음         torch 769MB   이미지  2.6GB
#
# 버전은 requirements.txt의 핀과 같아야 한다. 2.14.0+cpu가 `torch==2.14.0`을 만족하므로
# (PEP 440) 아래 `-r`은 이미 설치된 것을 그대로 쓴다.
#
# build-essential은 걷어냈다. 종전에는 위에서 설치하고 이 RUN에서 purge했는데, **레이어는
# 되돌려지지 않으므로 322MB가 이미지에 그대로 남았다** — 지우는 명령만 한 겹 더 쌓였다.
# 애초에 필요하지도 않다: `report/requirements.txt`는 `-r ../requirements.txt` 한 줄이라
# 공용 목록과 같은데, `ai/Dockerfile`이 그 열두 개를 컴파일러 없이 설치하고 있다
# (전부 cp312 휠이 있다 — 그쪽 주석의 2026-09-03 확인).
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.14.0 \
    && pip install --no-cache-dir -r report/requirements.txt

COPY . .

ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

# 실행: python -m report.run --date 2026-08-28 [--country us] [--mock]
CMD ["python", "-c", "print('command를 지정해 실행한다 — docker-compose.yml 참고')"]
