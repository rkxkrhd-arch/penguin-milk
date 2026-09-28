# 1. 빌드 및 배포 문서

GitLab에서 소스를 클론한 뒤 빌드하고 배포하는 절차입니다. 모든 경로는 저장소 루트 기준이고,
줄 번호는 `origin/main`(2026-09-28, `be08520`) 기준입니다.

- 운영 주소: pm `https://j15e103.p.ssafy.io` (dev 브랜치 자동 배포), pma `https://j15e103a.p.ssafy.io` (main 브랜치, 승인 후 배포)
- 저장소: `https://lab.ssafy.com/s15-bigdata-dist-sub1/S15P21E103.git`

---

## 1-1. 사용한 제품과 버전

### 개발 도구 (IDE)

| 도구 | 버전 | 용도 |
| --- | --- | --- |
| IntelliJ IDEA Ultimate | 2026.2.1 (Build 262.9437.185) | 백엔드(Spring Boot) |
| Visual Studio Code | 1.138.0 | 프론트엔드·AI 파이프라인·인프라 스크립트 |
| Node.js (로컬) | 24.18.0 | 프론트엔드 개발 서버 (`pnpm dev`) |
| Python (로컬) | 3.13 / 3.14 | AI 단위 테스트 (`pytest`) |
| Docker Desktop | Engine 29.x | 백엔드 통합 테스트(Testcontainers)와 `docker compose` |

저장소에는 `.idea`·`.vscode`·`.editorconfig`가 없습니다. 어떤 IDE를 써도 되고, 빌드는 전부 Docker 안에서 이루어지므로 IDE 설정이 빌드 결과에 영향을 주지 않습니다.

### 백엔드 (WAS)

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 언어 | Java 21 (toolchain) | `backend/build.gradle.kts:11-15` |
| 프레임워크 | Spring Boot 3.3.4 | `backend/build.gradle.kts:3` |
| WAS | Spring Boot 내장 Tomcat (fat jar, `java -jar app.jar`), 컨테이너 포트 8080 | `backend/Dockerfile`, `application.yml` `server.port` |
| 빌드 도구 | Gradle 8.10.2 (wrapper) | `backend/gradle/wrapper/gradle-wrapper.properties` |
| 빌드 이미지 | `gradle:8.10.2-jdk21` | `backend/Dockerfile:2` |
| 런타임 이미지 (JVM) | `eclipse-temurin:21.0.12_8-jre-jammy` + curl | `backend/Dockerfile:37-41` |
| JVM 옵션 | 별도 지정 없음(기본값). 컨테이너 메모리 상한 1g | `docker-compose.yml` backend `mem_limit` |
| 주요 라이브러리 | spring-boot-starter-web · security · oauth2-client · data-jpa · data-redis · websocket · actuator, spring-session-data-redis, spring-kafka, Flyway 10.x, PostgreSQL JDBC 42.7.4, springdoc-openapi 2.6.0, micrometer-prometheus, logstash-logback-encoder 8.0 | `backend/build.gradle.kts:21-53` |
| 테스트 | JUnit 5, Testcontainers 1.21.3(postgres 16.15·redis 7.4.11), ArchUnit 1.3.0, swagger-parser 2.1.22 | `backend/build.gradle.kts:48-60` |
| 인코딩 | `-Dfile.encoding=UTF-8` | `backend/gradle.properties` |

### 프론트엔드

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 프레임워크 | Next.js 15.5 (App Router, standalone 출력) | `frontend/package.json`, `frontend/next.config.ts` |
| React | 19.2 | `frontend/package.json` |
| TypeScript | 5.9 | `frontend/package.json` |
| 스타일 | Tailwind CSS 4.3 | `frontend/package.json` |
| 상태·데이터 | TanStack Query 5, zustand 5 | `frontend/package.json` |
| 지구본 | d3-geo, ogl(WebGL), world-atlas 2.0.2(저장소에 포함) | `frontend/public/geo/` |
| 테스트 | Vitest 4, MSW 2.15, jsdom 30, ESLint 9 | `frontend/package.json` |
| 패키지 매니저 | **pnpm 11.10.0** (`packageManager` 고정, `package-lock.json` 사용 금지) | `frontend/package.json:5` |
| 런타임 이미지 | `node:22.20.0-alpine`, `node server.js`, 컨테이너 포트 3000 | `frontend/Dockerfile` |

### 웹서버 (nginx)

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 이미지 | `nginx:1.27.5` | `docker-compose.yml:174,189` |
| 로컬 설정 | `nginx/conf.d/default.conf` — 80 포트, `/api/`·`/oauth2/`·`/login/oauth2/`·`/health`는 backend, 나머지는 `frontend:3000` | |
| pm 설정 | `nginx/pm/http.conf`(80, ACME webroot, `/jenkins/` 프록시) → HTTPS 전환 뒤 `nginx/pm/https.conf`(443, Let's Encrypt, HSTS) | |
| pma 설정 | `nginx/pma/http.conf` · `https.conf` (`/jenkins` 없음, `/prometheus`는 pm IP만 허용) | |
| WS/SSE 경로 | `^/api/(quotes/stream|me/asset-stream)$`는 버퍼링 끄고 `proxy_read_timeout 3600s` | `nginx/conf.d/default.conf` |
| blue-green | 활성 백엔드는 `nginxstate` 볼륨의 `/etc/nginx/runtime/backend-upstream.conf`에 기록 (git 추적 안 함) | `deploy/switch-blue-green.sh` |

### 데이터 계층

| 항목 | 값 | 근거 |
| --- | --- | --- |
| PostgreSQL | `postgres:16.15`, 확장 `pg_trgm`, `max_connections` 기본 100 | `docker-compose.yml:9` |
| Redis | `redis:7.4.11`, AOF, `maxmemory 384mb`, `noeviction`, `notify-keyspace-events Egx` | `docker-compose.yml:27-35` |
| Kafka | `apache/kafka:3.9.2` (KRaft, ZooKeeper 없음) | `docker-compose.yml:208` |
| Hadoop / YARN / HDFS | **Hadoop 3.4.3, 호스트 네이티브 설치**(pm = NameNode·ResourceManager·DataNode1·NodeManager1, pma = DataNode2·NodeManager2). 호스트 Java는 OpenJDK 11.0.32 | pm 실측(`hadoop version`), `specs/008-platform/` |
| Spark | 3.5.7 (Scala 2.12). 이미지 `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu` 기반 자체 빌드 `penguinmilk/spark-client:3.5.7` | `infra/spark-client/Dockerfile` |
| Spark executor Python | 3.10 (드라이버 이미지와 마이너 버전이 같아야 함. Ubuntu 24.04 기본 3.12와 다르므로 호스트에 `python3.10`을 설치해 `SPARK_EXECUTOR_PYTHON`으로 지정) | `.env.example:37-40` |

### AI 파이프라인 (Python)

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 이미지 | `python:3.12-slim` (ai-batch·collector·quality·backfill 공용, report-generate 별도) | `ai/Dockerfile`, `ai/report/Dockerfile` |
| 주요 의존성 | torch 2.14.0 (CPU), sentence-transformers 6.0.1, scikit-learn 1.9.0 (HDBSCAN), kiwipiepy 0.23.2, pandas 3.0.5, pyarrow 25.0.1, confluent-kafka 2.15.0, psycopg 3.3.4, redis 6.4.0 | `ai/requirements.txt` |
| 임베딩 모델 | `intfloat/multilingual-e5-small` (첫 실행 때 HuggingFace에서 받아 `aimodels` 볼륨 `/models`에 캐시) | `ai/common/config.py:123`, `ai/Dockerfile:29` |
| LLM | SSAFY GMS 프록시 경유 `gemini-2.5-flash-lite` (SDK 없이 `urllib`) | `ai/report/run.py` |
| 린트·테스트 | ruff (py312, line-length 100), pytest | `ai/pyproject.toml` |

### CI/CD·관측

| 항목 | 값 | 근거 |
| --- | --- | --- |
| Jenkins | `jenkins/jenkins:2.568.3-lts-jdk21` + docker 29.7.2-cli + node 22.20.0 + pnpm 11.10.0. pm에서 `/jenkins` 경로로 서비스 | `infra/jenkins/Dockerfile`, `infra/jenkins/compose.yml` |
| Jenkins 플러그인 | workflow-aggregator, docker-workflow, git, gitlab-branch-source, credentials-binding, ssh-credentials, pipeline-stage-view, junit, timestamper | `infra/jenkins/plugins.txt` |
| Prometheus / Pushgateway | v3.7.3 / v1.11.1 | `docker-compose.yml:639,673` |
| Grafana / Loki / Alloy | 12.3.1 / 3.7.7 / v1.19.2 | `docker-compose.yml:710,769,797` |
| Exporter | postgres-exporter v0.18.1, redis_exporter v1.80.0, node-exporter v1.9.1, kafka-exporter v1.9.0 | `docker-compose.yml` |
| 서버 | AWS EC2 2대 (pm 172.26.6.120, pma 172.26.7.47), 각 4 vCPU · 15GB · 309GB, Ubuntu 24.04.4 LTS, Docker 29.7.2, Compose v5.5.0 | `specs/008-platform/spec.md`, pm 실측 |

이미지 태그는 전부 패치 버전까지 고정하는 것이 규칙이고 `scripts/check-image-tags.sh`가 CI에서 검사합니다.

---

## 1-2. 빌드 시 사용되는 환경 변수

값은 저장소에 커밋하지 않습니다. `.env.example`을 `.env`로 복사해 채우고, 서버에서는
`/home/ubuntu/penguinmilk-deploy/shared/.env`에 둡니다(배포 스크립트가 릴리스 디렉터리에 심링크합니다).
🔒 표시는 비밀값입니다. 실제 값을 어디서 받는지는 `02-external-services.md`에 있습니다.

### (a) 로컬에서 core 프로파일만 띄울 때 — 없어도 기동합니다

| 변수 | 기본값 | 읽는 곳 | 용도 |
| --- | --- | --- | --- |
| `POSTGRES_HOST` / `POSTGRES_PORT` | `postgres` / `5432` (컨테이너 안) | `application.yml:6`, compose | DB 주소 |
| `POSTGRES_DB` / `POSTGRES_USER` | `penguinmilk` / `penguinmilk` | `application.yml:6-7`, compose `postgres` | DB 이름·계정 |
| `POSTGRES_PASSWORD` 🔒 | `changeme` | `application.yml:8`, compose | DB 비밀번호 |
| `REDIS_HOST` / `REDIS_PORT` | `redis` / `6379` | `application.yml:43-44` | 세션·시세 캐시·랭킹 ZSET |
| `SPRING_PROFILES_ACTIVE` | 로컬 `core,seed`, **서버 `core`** | compose:63, `deploy/compose.pm.yml:35` | `seed`는 목 데이터를 넣는 Spring 프로파일 (1-3 참고) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` 🔒 | `unset` | `application.yml:72-73` | 구글 로그인. 없으면 화면은 뜨지만 로그인만 안 됩니다 |
| `SEED_KRW` | `10000000` | `Constants.java:9` | 가입 시 지급 원화 |
| `FX_CACHE_TTL` | `3600` | `Constants.java:10` | 환율 캐시 TTL(초) |
| `POSTGRES_PUBLISHED_PORT` / `REDIS_PUBLISHED_PORT` | 5432 / 6379 | compose | 호스트 공개 포트 |
| `BACKEND_BLUE_PUBLISHED_PORT` / `BACKEND_GREEN_PUBLISHED_PORT` | 18080 / 18081 | compose:71,132 | 백엔드 직접 접근 |
| `FRONTEND_PUBLISHED_PORT` | 3100 | compose:162 | 프론트엔드 직접 접근(디버그용) |
| `HTTP_PUBLISHED_PORT` / `HTTPS_PUBLISHED_PORT` | 80 / 443 | compose:195-196 | nginx |
| `COMPOSE_SUBNET` | `172.18.0.0/16` | compose:841 | Docker 네트워크 대역 |

### (b) 백엔드 실시간 전송 (011, `.env`에 적으면 `env_file`로 전달)

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `PENGUIN_QUOTES_STREAM_ENABLED` | `false` (pm은 `true`) | Kafka → WebSocket 시세 전송 계층 on/off. 꺼져 있으면 Kafka 없이 기동 |
| `PENGUIN_QUOTES_FLUSH_INTERVAL_MS` | `200` | 시세 전송 주기 |
| `PENGUIN_QUOTES_HEARTBEAT_INTERVAL_MS` / `_TIMEOUT_MS` | `20000` / `60000` | WS 하트비트 |
| `PENGUIN_ASSET_INTERVAL_MS` / `_TIMEOUT_MS` / `_RETRY_MS` | `1000` / `1800000` / `5000` | 자산 SSE |
| `PENGUIN_QUOTES_MAX_CONNECTIONS` / `_MAX_PER_USER` | `200` / `4` | WS 연결 상한 |
| `PENGUIN_ASSET_MAX_CONNECTIONS` / `_MAX_PER_USER` | `200` / `4` | SSE 연결 상한 |
| `PENGUIN_QUOTES_ALLOWED_ORIGINS` | 빈 값(같은 출처만) | WS 허용 출처 |
| `KAFKA_BOOTSTRAP_SERVERS` | `kafka:9092` | 백엔드 컨슈머 |

### (c) data / full 프로파일 — 파이프라인 (pm 서버)

| 변수 | 기본값 | 읽는 곳 | 용도 |
| --- | --- | --- | --- |
| `KIS_APP_KEY` / `KIS_APP_SECRET` 🔒 | 빈 값 | `ai/collector/price_kis.py`, `batch_daily.py` | 한국투자증권 시세. **없으면 `collector-price`가 기동을 거부합니다** |
| `KIS_ACCOUNT_NO` 🔒 | 빈 값 | compose에서 주입만 함 | 미사용 |
| `PRICE_POLL_INTERVAL` | `60` | compose:473 | 현재가 폴링 주기(초) |
| `PRICE_REALTIME` | 빈 값 | compose:475 | 값이 있으면 KIS WebSocket 실시간 구독(`--realtime`) |
| `PRICE_TTL_SECONDS` | `300` | `jobs/stream_realtime.py:46` | Redis 시세 키 수명 |
| `KOREAEXIM_API_KEY` 🔒 | 빈 값 | `ai/collector/fx_koreaexim.py` | 환율 |
| `ECOS_API_KEY` 🔒 | 빈 값 | `ai/collector/batch_daily.py` | 한국은행 금리 |
| `DART_API_KEY` 🔒 | 빈 값 | `ai/collector/financial.py` | 국내 재무 공시 |
| `EDGAR_USER_AGENT` | `penguin-milk-team (contact@example.com)` | `ai/collector/financial.py` | SEC 필수 헤더 — 실제 연락처여야 합니다 |
| `GMS_KEY` 🔒 | 없음 | `ai/report/run.py` | LLM 키. **report-generate 컨테이너에만 주입**되고 backend에는 빈 값으로 덮습니다(`scripts/check-llm-key-isolation.sh`) |
| `GMS_BASE_URL` | `https://gms.ssafy.io/gmsapi` | `ai/report/run.py:51` | LLM 프록시 |
| `LLM_MODEL` / `LLM_CONCURRENCY` / `LLM_RETRY_COUNT` / `LLM_RETRY_MAX_SECONDS` | `gemini-2.5-flash-lite` / 6 / 5 / 60 | `ai/report/run.py:69-80` | LLM 호출 제어 |
| `PIPELINE_COLLECTOR_MOCK` | `1` | `infra/scheduler/pipeline-daily.sh:34` | 매크로(금리·유가·환율·금값)를 목으로 돌릴지. 0이면 실API |
| `PIPELINE_COUNTRIES` | `kr us cn jp de` | `pipeline-daily.sh:24` | 새벽 체인 처리 국가 |
| `PIPELINE_FINANCIAL_COLLECT_DOW` | `3` | `pipeline-daily.sh:96` | 재무 수집 요일 |
| `PIPELINE_FX_BACKFILL_ENABLED` / `_FROM` / `_TO` | `1` / `2016-08-01` / `2024-10-03` | `pipeline-daily.sh:103-109` | 환율 과거 소급 |
| `PIPELINE_SPARK_STEP_TIMEOUT` | `1200` | `pipeline-daily.sh:284` | Spark 단계 타임아웃(초) |
| `WAREHOUSE_ROOT` | `/warehouse` (pm: `webhdfs://<namenode>:9870/warehouse`) | `ai/common/config.py:129` | Parquet 루트 |
| `PUSHGATEWAY_URL` | 빈 값 (`.env.example`: `http://pushgateway:9091`) | `ai/common/config.py:130` | 배치 지표 push. 비우면 JSON 로그로만 |
| `PIPE_*` (튜닝) | `PIPE_MIN_CLUSTER_SIZE=3`, `PIPE_CLUSTER_SELECTION_METHOD=leaf`, `PIPE_MERGE_SIM_THRESHOLD=0.95`, `PIPE_DIRECT_MIN_RATIO=0.3`, `PIPE_INDIRECT_MIN_CONF=0.4`, `PIPE_CONF_K=2.0`, `PIPE_SIGMA_WINDOW=20`, `PIPE_TOP_KEYWORDS=8`, `PIPE_CONTAM_DF_THRESHOLD=0.70`, `PIPE_CONTAM_MIN_ARTICLES=20`, `PIPE_AMBIENT_DF_THRESHOLD=0.10`, `PIPE_AMBIENT_MIN_ARTICLES=50`, `PIPE_RANDOM_SEED=42`, `PIPE_EMBED_MODEL_ID` | `ai/common/config.py` (`_env()`가 `PIPE_` 접두사를 붙여 읽음) | 군집·매핑 임계값 |

### (d) Spark / Hadoop / Kafka (pm 서버)

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `HADOOP_CONF_HOST_DIR` | `/opt/hadoop/etc/hadoop` | 호스트 Hadoop 설정을 컨테이너 `/opt/hadoop-conf`로 마운트 |
| `HADOOP_USER_NAME` | `ubuntu` | HDFS 신원 |
| `HDFS_NAMENODE` | 빈 값 (**pm 필수**, `host:port`) | 스트림 체크포인트 `hdfs://${HDFS_NAMENODE}/checkpoints/stream_realtime` |
| `SPARK_DRIVER_HOST` | 빈 값 (**pm 필수**, 사설 IP) | YARN에 알려 줄 드라이버 주소 |
| `SPARK_DRIVER_PORT` / `SPARK_BLOCKMANAGER_PORT` | `127.0.0.1:7078` / `:7079` | 새벽 배치 드라이버 |
| `STREAM_MASTER` / `STREAM_CHECKPOINT` | `local[*]` / `/checkpoint/stream_realtime` (pm: `yarn` / HDFS) | 상시 스트림 |
| `STREAM_DRIVER_PORT` / `STREAM_BLOCKMANAGER_PORT` | `127.0.0.1:7080` / `:7081` | 상시 스트림 드라이버 |
| `BACKFILL_SPARK_DRIVER_PORT` / `BACKFILL_SPARK_BLOCKMANAGER_PORT` | `127.0.0.1:7082` / `:7083` (pm은 사설 IP 필수) | 과거 뉴스 백필 |
| `SPARK_EXECUTOR_PYTHON` | 빈 값 (pm: `/usr/bin/python3.10`) | executor 파이썬 |
| `SPARK_PG_HOST` / `SPARK_PG_PORT` | `postgres` / `5432` | 호스트의 YARN executor가 닿을 PG 주소 |
| `SPARK_KAFKA_BOOTSTRAP` | `kafka:9092` | executor가 닿을 브로커 |
| `SPARK_JDBC_VERSION` | `42.7.4` | Spark JDBC 패키지 |
| `KAFKA_PUBLISHED_PORT` / `KAFKA_EXTERNAL_PUBLISHED_PORT` | `127.0.0.1:9092` / `127.0.0.1:9094` | 브로커 공개 포트 |
| `KAFKA_EXTERNAL_HOST` | `kafka` | EXTERNAL 리스너 광고 주소 |

### (e) 관측 (full 프로파일)

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `PROMETHEUS_PUBLISHED_PORT` / `PUSHGATEWAY_PUBLISHED_PORT` / `GRAFANA_PUBLISHED_PORT` / `LOKI_PUBLISHED_PORT` | `127.0.0.1:9090` / `:9091` / `:3001` / `:3100` | **반드시 `127.0.0.1:` 접두사를 유지합니다** — Docker 공개 포트는 ufw를 우회합니다 |
| `GRAFANA_ADMIN_PASSWORD` 🔒 | `changeme` | Grafana admin |
| `GRAFANA_ANONYMOUS` | `false` | 익명 열람 |
| `GRAFANA_ROOT_URL` | `http://localhost:3001/` | 공유 링크 기준 주소 |
| `ALLOY_HOST` / `ALLOY_ENVIRONMENT` / `LOKI_URL` | `pm` / `dev` / `http://loki:3100/loki/api/v1/push` | 로그 수집 라벨과 전송 대상 |
| `PM_PRIVATE_IP` | 빈 값 (pma 전용) | pma → pm Loki 전송, 파이프라인 동기화 |

### (f) 배포 스크립트·Jenkins

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `GIT_COMMIT` | 필수 | `deploy/deploy-pm.sh`·`deploy-pma.sh`가 배포할 SHA |
| `PM_DEPLOY_ROOT` / `PMA_DEPLOY_ROOT` | `/home/ubuntu/penguinmilk-deploy` | 릴리스 루트 |
| `PM_COMPOSE_PROJECT` / `PMA_COMPOSE_PROJECT` | `s15p21e103` / `s15p21e103-pma` | compose 프로젝트 이름 |
| `PM_NGINX_CONF` / `PMA_NGINX_CONF` | `./nginx/pm/http.conf` / `./nginx/pma/http.conf` | `enable-https.sh`가 `https.conf`로 바꿔 `shared/.env`에 기록 |
| `PM_HTTP_BASE_URL` / `PMA_HTTP_BASE_URL` | `http://localhost` (Jenkins: `http://host.docker.internal`) | 배포 후 헬스체크 |
| `BACKEND_CHANGED` 등 | `scripts/ci/detect-changes.sh`가 계산 | 변경 영역별로 빌드 범위를 줄임 |
| `TLS_DOMAIN` / `TLS_EMAIL` | `j15e103.p.ssafy.io` 등 / 대화형 입력 | certbot 발급 |
| Jenkins Credentials | `mattermost-webhook-url`, `server-b-host`, `server-b-ssh-user`, `server-b-ssh-key` | Jenkins 관리 화면에 보관(값은 저장소에 없음) |
| Jenkins 컨테이너 | `DOCKER_GID`(필수), `JENKINS_BIND_ADDRESS=127.0.0.1`, `JENKINS_HTTP_PORT=8080`, `JENKINS_CONTEXT_PATH=/jenkins`, `TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal` | `infra/jenkins/.env.example` |

### (g) 프론트엔드

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `BACKEND_ORIGIN` | `http://localhost:18080` | `next.config.ts` rewrites — 개발 서버에서 `/api`·`/oauth2`·`/login/oauth2`를 백엔드로 전달 |
| `BUILD_STANDALONE` | Dockerfile에서 `1` | standalone 출력 |
| `NEXT_PUBLIC_API_MOCKING` | `pnpm dev:mock`일 때 `enabled` | MSW 목업 |
| `NEXT_PUBLIC_ANALYTICS` / `NEXT_PUBLIC_PERF` | 꺼짐 | 개발 환경 GA4·성능 계측 |
| `PORT` / `HOSTNAME` / `NODE_ENV` | `3000` / `0.0.0.0` / `production` | 런타임 |

### (h) `.env.example`에 있지만 코드가 읽지 않는 변수

`GOOGLE_REDIRECT_URI`, `SESSION_SECRET`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `EMBEDDING_MODEL_PATH`, `USE_GPU`, `KIS_ENV`, `KIS_ACCOUNT_NO`. 비워 두어도 됩니다.
구글 콜백 주소는 백엔드가 아니라 Google Cloud Console에 등록한 값이 기준입니다(`https://<도메인>/login/oauth2/code/google`).

---

## 1-3. 빌드·실행 절차

### 로컬 — 통합 스택 (core)

```bash
git clone https://lab.ssafy.com/s15-bigdata-dist-sub1/S15P21E103.git
cd S15P21E103
cp .env.example .env            # 로그인이 필요하면 GOOGLE_CLIENT_ID/SECRET을 채웁니다. 없어도 기동합니다
docker compose --profile core up --build
```

- `http://localhost/` — 화면, `http://localhost/health` — `{"status":"UP"}`
- 백엔드 두 개(blue·green)가 함께 뜨고 nginx가 blue를 봅니다. 빈 DB에서 첫 기동은 Flyway가 V1~V10과 seed R__001~006을 돌리므로 40초 안팎이 걸립니다(healthcheck `start_period` 180초).
- 로컬 기본값은 `SPRING_PROFILES_ACTIVE=core,seed`라 목 종목 48개, 목 사용자 `penguin1~3`, 일봉 90일이 들어갑니다.

### 로컬 — 개별 빌드와 테스트

```bash
# 백엔드 (Docker 데몬이 켜져 있어야 통합 테스트가 돕니다 — Testcontainers)
cd backend && sh gradlew bootJar          # build/libs/*.jar
cd backend && sh gradlew check            # 단위 + 통합 + 계약 + ArchUnit + SchemaSyncIT

# 프론트엔드
cd frontend && pnpm install --frozen-lockfile
pnpm gen:api                              # openapi.yaml → src/api/schema.d.ts
pnpm dev                                  # http://localhost:3000 (3000이 점유돼 있으면 즉시 실패, 다른 포트로 옮기지 않음)
pnpm dev:mock                             # 백엔드 없이 MSW 목업으로 (로그인된 상태로 시작)
pnpm lint && pnpm test && pnpm build

# AI 파이프라인
cd ai && pip install -r requirements.txt -r requirements-dev.txt
pytest && ruff check . ../jobs
```

### 로컬 — data / full 프로파일

```bash
docker compose --profile data build ai-batch     # torch를 받으므로 먼저 따로 빌드 (수 분)
docker compose --profile full up -d
```

`collector-price`는 `KIS_APP_KEY`가 없으면 기동을 거부하고 종료합니다. 로컬 compose에는 `restart` 정책이 없으므로 그대로 두면 됩니다(서버 오버레이에서만 `unless-stopped`).

---

## 1-4. 배포 시 특이사항

### 배포 흐름 요약

```
dev 브랜치 머지 ──▶ Jenkins CI(Jenkinsfile) ──▶ 성공 시 5분 배칭 창 ──▶ Jenkins CD(Jenkinsfile.deploy) ──▶ pm 자동 배포
main 브랜치 머지 ─▶ Jenkins CI ──▶ [수동 승인 input] ──▶ git archive를 ssh로 pma에 전송 ──▶ deploy-pma.sh
```

1. **CI 단계** (`Jenkinsfile`): detect changes → build(backend `gradlew bootJar`, frontend `pnpm build`, ai 이미지) → test(`gradlew check`, vitest, pytest) → lint(이미지 태그 고정, LLM 키 격리, seed 프로파일, 백필 격리, 튜닝값 일치, compose config) → verify(dev + core 변경일 때 임시 프로젝트로 띄워 `/health` 확인) → deploy(main만, 승인 필요).
2. **CD 단계** (`Jenkinsfile.deploy`, 잡 `penguinmilk-deploy-dev`): 배칭 창이 끝나면 마지막 성공 SHA를 읽어 `GIT_COMMIT=<sha> bash deploy/deploy-pm.sh`를 실행합니다. 상태 파일은 `shared/cd/`.
3. **`deploy-pm.sh`**: `releases/<sha>`에 `git archive`로 풀고 → `shared/.env`·`data`·`models`를 심링크 → 변경 영역별로 빌드 → blue-green 전환 → 마지막에 `current -> releases/<sha>` 심링크를 옮깁니다. 끝까지 성공해야 `current`가 바뀝니다.
4. **pma**에는 git도 Jenkins도 없습니다. Jenkins가 `git archive | ssh tar -x`로 파일만 보내고 `deploy-pma.sh`를 원격 실행합니다.

### 서버 디렉터리 구조

```
/home/ubuntu/penguinmilk-deploy/
├── releases/<sha>/        # git archive 결과. .env·data·models는 shared로 심링크
├── current -> releases/<sha>   # 마지막으로 성공한 배포 (심링크. cp -r로 복사하면 운영 릴리스를 건드리니 주의)
└── shared/
    ├── .env               # 실제 환경 변수 (유일한 원본)
    ├── data/              # 백업·파이프라인 로그·체크포인트
    ├── models/            # HuggingFace 캐시
    ├── certbot/www/       # ACME webroot
    └── cd/                # CD 상태 파일 (latest-success, last-handled, last-deployed)
```

### Blue-Green 전환 (`deploy/switch-blue-green.sh`)

1. 대기 색을 빌드해 `up --no-deps` → 2. healthy가 될 때까지 대기(최소 240초) → 3. nginx의 `backend-upstream.conf`를 대기 색으로 바꾸고 `nginx -t` → 4. `nginx -s reload` → 5. 외부 `/health` 확인.
어느 단계에서 실패해도 백업한 conf로 되돌리고 대기 컨테이너를 멈춥니다. 활성 색은 nginx 컨테이너 안 `/etc/nginx/runtime/backend-upstream.conf`에 있고 git이 추적하지 않습니다.

### ⚠️ 운영에서는 `seed` 프로파일을 절대 켜지 않습니다

`seed/R__001~006*.sql`은 Flyway **반복 실행** 마이그레이션이고 여섯 파일 모두 `TRUNCATE ... CASCADE`로 시작합니다. `R__`는 파일 내용이 바뀌면 체크섬이 달라져 다음 기동에서 다시 돕니다. 2026-09-08에 목 데이터 몇 줄을 고친 MR이 머지되자 pm의 `topic` 1,291건·`topic_article` 8,632건·`keyword` 7,556건이 목 30여 건으로 바뀌었습니다.

- 서버 오버레이(`deploy/compose.pm.yml`, `compose.pma.yml`)가 `SPRING_PROFILES_ACTIVE: core`로 덮어씁니다. `scripts/check-seed-profile.sh`가 CI에서 이 두 줄이 사라지는 것을 막습니다.
- `application.yml`의 `flyway.ignore-migration-patterns: "*:missing"`은 예전에 적용된 R__ 기록이 남아 있어도 기동이 막히지 않게 하려는 설정입니다.
- **DB 덤프를 복원한 뒤 백엔드를 띄울 때도 `core`만 씁니다.** `core,seed`로 띄우면 복원한 데이터를 seed가 지웁니다(`03-db-dump.md`).

### 그 밖의 주의점

| 항목 | 내용 |
| --- | --- |
| 첫 기동 시간 | 빈 DB면 Spring Boot 기동이 34초 안팎, `/health` 첫 200까지 39초. CI 부하가 높으면 더 걸려 healthcheck `start_period`를 180초로 둡니다 |
| 한글 마이그레이션 파일명 | `git diff --name-only`가 한글 경로를 따옴표로 감싸 `BACKEND_CHANGED=false`가 되던 문제가 있어 `scripts/ci/detect-changes.sh`가 `core.quotePath=false`를 씁니다 |
| Docker 공개 포트와 ufw | Docker가 여는 포트는 ufw를 우회합니다. 내부 서비스는 `127.0.0.1:`에 묶고, 다른 서버에 열어야 하는 포트(5432·9094·7078-7083·3100)는 `infra/firewall/docker-postgres-allowlist.sh`가 DOCKER-USER 체인으로 출처를 제한합니다 |
| HTTPS | `bash deploy/enable-https.sh pm` (또는 `pma`). certbot webroot로 발급하고 `shared/.env`의 `*_NGINX_CONF`를 `https.conf`로 바꾼 뒤 갱신 hook을 설치합니다 |
| 백엔드 LLM 키 격리 | backend는 `env_file: .env`로 `.env` 전체를 읽으므로 `GMS_KEY: ""`로 눌러 둡니다. `scripts/check-llm-key-isolation.sh`가 검사합니다 |
| Spark executor Python | 드라이버 이미지 3.10과 호스트 기본 3.12가 달라 pm에 `python3.10`을 설치하고 `SPARK_EXECUTOR_PYTHON`으로 지정합니다 |
| 백필 스택 | `deploy/compose.backfill.yml`은 별도 프로젝트(`penguinmilk-backfill`)로 `docker compose -f deploy/compose.backfill.yml --project-directory . up -d`. `COMPOSE_FILE`에 합치면 안 됩니다 |
| 배포가 실행 중 작업을 죽임 | dev 머지 → Jenkins가 컨테이너를 재생성하므로 백필처럼 오래 도는 작업은 배포 전에 멈춥니다 |
| pma 재시작 정책 | core 컨테이너에만 `docker update --restart unless-stopped`. 대기 색 backend에는 걸지 않습니다 |
| 새벽 체인 | scheduler 컨테이너의 crond: 03:30 KST PostgreSQL 백업(`infra/backup/pg_backup.sh`, 7일 보관), 05:30 KST 파이프라인(`infra/scheduler/pipeline-daily.sh`) |
| pma 데이터 동기화 | pma는 파이프라인을 돌리지 않고 06:30·08:30 KST에 pm에서 파이프라인 표를 당겨 옵니다(`infra/backup/sync-pipeline-from-pm.sh`). Flyway 버전이 다르면 복원하지 않습니다 |
| Grafana | 인터넷에 열지 않고 Tailscale로만 봅니다(`https://penguinmilk-pm.tail5efabd.ts.net:8443/`). 로컬은 `ssh -L 3001:127.0.0.1:3001 pm` |

### 포트 정리

| 포트 | 용도 |
| --- | --- |
| 80 / 443 | nginx (유일한 외부 진입점) |
| 3000 | 프론트엔드 컨테이너 내부 포트 = `pnpm dev` 포트 |
| 3100 | 프론트엔드 호스트 공개(디버그) / Loki |
| 18080 / 18081 | backend blue / green |
| 8080 | 백엔드 컨테이너 내부 / Jenkins(127.0.0.1, `/jenkins`) |
| 5432 / 6379 | PostgreSQL / Redis |
| 9092 / 9094 / 9093 | Kafka 내부 / EXTERNAL / 컨트롤러 |
| 7078-7079 / 7080-7081 / 7082-7083 | Spark 드라이버: 배치 / 스트림 / 백필 |
| 9090 / 9091 / 3001 / 9100 | Prometheus / Pushgateway / Grafana / node-exporter |
| 9870 / 8088 | HDFS NameNode WebHDFS / YARN ResourceManager (호스트 네이티브) |
| 8443 | Tailscale serve → Grafana |

---

## 1-5. DB 접속 정보 등 주요 계정·프로퍼티가 정의된 파일 목록

| 파일 | 담고 있는 것 |
| --- | --- |
| `.env.example` | 모든 환경 변수의 템플릿과 설명. PG 기본값 `penguinmilk` / `penguinmilk` / `changeme` |
| `.env` (git 제외) · 서버 `shared/.env` | 실제 값. 유일한 원본 |
| `backend/src/main/resources/application.yml` | JDBC URL·계정(`${POSTGRES_*}`), Redis, Kafka 컨슈머, Flyway(`classpath:db/migration`, `*:missing` 관용), Spring Session(Redis namespace `session`, 쿠키 `SESSION`, 7일), OAuth2 google(scope `openid`), `penguin.quotes.*`, actuator(`/health`, `/prometheus`), `server.port 8080`, `forward-headers-strategy: framework` |
| `backend/src/main/resources/application-seed.yml` | `seed` 프로파일에서 Flyway 경로에 `filesystem:/seed` 추가 |
| `backend/src/main/java/com/penguinmilk/backend/common/config/Constants.java` | `SEED_KRW`, `FX_CACHE_TTL` |
| `backend/src/main/java/com/penguinmilk/backend/common/config/SecurityConfig.java` | 공개 GET 목록, OAuth2 로그인, 닉네임 미확정(ROLE_PENDING) 허용 경로 |
| `backend/src/main/resources/db/migration/V1__baseline.sql` ~ `V10__*.sql` | 스키마(버전 마이그레이션 10개). `V1`은 동결 |
| `specs/001-foundation/schema.sql` | 스키마 기준 파일. `SchemaSyncIT`가 마이그레이션 결과와 대조 |
| `seed/R__001_company.sql` ~ `R__006_users.sql` | 목 데이터(종목 48, 캘린더·환율, 일봉, 토픽, 재무, 사용자 `penguin1~3` = `google_sub` `mock-sub-1~3`). **모두 TRUNCATE로 시작** |
| `docker-compose.yml` | 서비스 정의, postgres 계정 env, backend 환경, 각 ai 서비스의 `PG_DSN`·`REDIS_URL`·`KAFKA_BOOTSTRAP` 조립, postgres-exporter DSN, Grafana admin |
| `deploy/compose.pm.yml` · `compose.pma.yml` · `compose.backfill.yml` | 서버별 오버라이드(프로파일 `core`, restart 정책, 스트림 마스터, nginx conf, 백필 DSN) |
| `ai/common/config.py` | 파이프라인 튜닝값(`PIPE_*`)과 접속 정보(`PG_DSN`, `REDIS_URL`, `KAFKA_BOOTSTRAP`, `WAREHOUSE_ROOT`, `PUSHGATEWAY_URL`) |
| `ai/report/run.py` | GMS 엔드포인트, 모델, `GMS_KEY` |
| `ai/collector/price_kis.py` · `kis_ws.py` · `fx_koreaexim.py` · `financial.py` · `batch_daily.py` | 외부 API 주소와 키 변수 |
| `ai/filters/rss_feeds.csv` · `gdelt_domain_blacklist.txt` | 뉴스 원천 목록·차단 도메인 |
| `nginx/conf.d/default.conf` · `nginx/pm/*.conf` · `nginx/pma/*.conf` | 라우팅, 도메인, TLS 인증서 경로 |
| `infra/jenkins/.env.example` · `compose.yml` · `Dockerfile` · `plugins.txt` | Jenkins 포트·경로·Docker GID·플러그인 |
| `infra/prometheus/prometheus.yml` · `infra/grafana/provisioning/**` · `infra/loki/loki.yml` · `infra/alloy/config.alloy` | 관측 스택 설정 |
| `infra/backup/pg_backup.sh` · `snapshot-pipeline-tables.sh` · `sync-pipeline-from-pm.sh` | 백업·동기화 (PG 계정 기본값 사용) |
| `infra/scheduler/crontab` · `pipeline-daily.sh` | 새벽 체인 일정과 단계 |
| `infra/firewall/docker-postgres-allowlist.sh` | DOCKER-USER 허용 규칙(`PORTS`, `ALLOW_FROM`) |
| `infra/replay/*.sql` | 과거 모의투자 시나리오 프리셋 |
| `frontend/next.config.ts` | `BACKEND_ORIGIN` rewrites, standalone, MSW |
| `frontend/src/lib/analytics.ts` | GA4 측정 ID(공개 값) |
| `erd.png` (루트) | ERD |
