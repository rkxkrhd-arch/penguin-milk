# Tasks: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Input**: `specs/008-platform/`의 plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md
**Tests**: 이 스펙은 애플리케이션 로직이 없어(Out of Scope) 단위/계약 테스트 대신 `quickstart.md`의 실행 시나리오가 검증 역할을 한다. 각 스토리 마지막에 해당 시나리오 실행 태스크를 둔다.
**진행 상태 표기**: `[x]`는 이미 완료(커밋 존재), `[ ]`는 미완료. 2026-08-28 `/speckit-analyze` 반영 후 버전 — C1~C4 수정 및 태스크 재번호.

## Phase 1: Setup (공유 인프라)

- [x] T001 Docker Compose `core` 프로파일 골격 — `docker-compose.yml`(postgres·redis·backend-blue/green·frontend·nginx) (완료, 8b19395)
- [x] T002 [P] 이미지 패치 버전 고정 — `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` (완료, 8827054, FR-003)
- [x] T003 [P] `.env.example` 작성 — `.env.example` (완료)
- [x] T004 [P] `Jenkinsfile` 골격 생성 — 레포 루트, Declarative Pipeline, 5 스테이지(`build`/`test`/`lint`/`verify`/`deploy`) 이름만 선언(research.md R1) (완료, 96654a5)

**체크포인트**: Setup 완료 — Foundational 진행 가능

---

## Phase 2: Foundational (모든 스토리 차단 요소)

**⚠️ 이 phase가 끝나야 이후 스토리의 dev 머지가 헌법 IX(NF-01 게이트) 보호를 받는다**

- [x] T005 `Jenkinsfile`의 `build` 스테이지 구현 — `Jenkinsfile` (`backend:build`=`gradle bootJar --no-daemon`, `frontend:build`=`npm install && npm run build`, 각각 `gradle:8.10.2-jdk21`·`node:20.17.0-alpine` 도커 에이전트, 폐기된 `.gitlab-ci.yml`과 동일 커맨드) (완료, 2026-08-30)
- [x] T006 [P] `Jenkinsfile`의 `lint` 스테이지 이식 — `Jenkinsfile` (`image-tag:lint`의 grep 기반 검사 로직을 셸 스텝으로 그대로 이식, FR-003 — data 프로파일 이미지도 전부 정확한 패치 버전이어야 통과: `apache/kafka:3.9.2`·`apache/hadoop:3.4.3`·`apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`, research.md R3·R5) (완료, 2026-08-30)
- [x] T007 [P] `Jenkinsfile`의 `test` 스테이지 골격 — `Jenkinsfile` (`gradle test --no-daemon` + `npx eslint .`, `catchError(stageResult: 'UNSTABLE')`로 non-blocking 처리 — 001부터 테스트 실질화 전까지 결과 기록만) (완료, 2026-08-30)
- [x] T008 Jenkins 에이전트 등록(임시) — 로컬 PC, Docker 컨테이너로 Jenkins 컨트롤러 실행(`docker run jenkins/jenkins:lts`, Docker 소켓 마운트 + `docker`/`docker compose` CLI 컨테이너 내 설치, `jenkins` 유저를 `root` 그룹에 추가해 소켓 권한 확보) — 별도 에이전트 노드 없이 컨트롤러 내장 노드(`built-in`)를 그대로 씀(research.md R4, 임시) (완료, 2026-08-29)
- [ ] T009 `dev` 브랜치 푸시로 Jenkins 파이프라인 스모크 테스트 — `build`/`lint`/`test` 3스테이지 통과 확인 — **Jenkins Job(Multibranch Pipeline 등)이 이 레포에 아직 연결 안 됨, 그거부터 필요**

**체크포인트**: Jenkins가 `dev` 머지마다 build/lint/test를 돈다 — 이제 스토리 작업을 시작할 수 있다

---

## Phase 3: User Story 1 - 프론트/백엔드 개발자는 core만 띄운다 (Priority: P1) 🎯 MVP

**Goal**: `core` 프로파일 한 번의 명령으로 5분·3GB 이내 기동, 목 데이터로 화면·API 개발

**Independent Test**: `quickstart.md` US1 스크립트 — 클론 → `docker compose --profile core up -d` → `/health` 200 → `docker stats` 3GB 이하

- [x] T010 [P] [US1] postgres/redis/backend-blue/backend-green/frontend/nginx 서비스 정의·헬스체크·`mem_limit` — `docker-compose.yml` (완료)
- [x] T011 [P] [US1] nginx Blue-Green 진입점 설정 — `nginx/conf.d/default.conf` (완료, `contracts/health-check.md` 계약대로 `/health` 프록시)
- [ ] T012 [US1] Flyway 도입 + 001 스키마 이관 — `backend/build.gradle.kts`(`flyway-core`·`flyway-database-postgresql` 추가), `backend/src/main/resources/db/migration/V1__init.sql`(`specs/001-foundation/schema.sql` 내용 그대로 이관) (FR-009, research.md R6, analyze C2 수정)
- [ ] T013 [US1] 목 데이터 적재 스크립트 작성 — `seed/load-mock-data.sh`(신규) + backend 기동 시 자동 실행 훅, 시세·환율·토픽·재무 목 데이터 (FR-005 — 현재 미구현, 화면이 비어 있음) — depends on T012(스키마가 있어야 삽입 가능)
- [x] T014 [US1] `Jenkinsfile`의 `verify` 스테이지에 `core:boot-check` 이식 — `Jenkinsfile`, `when { branch 'dev' }`, `contracts/health-check.md`의 폴링 로직(3초 간격 30회) 그대로 (완료, 2026-08-31 — Docker-outside-of-Docker 특성상 `localhost`가 아니라 `host.docker.internal`로 접근해야 함을 로컬 실측으로 확인·수정. Jenkins Job 연결 후 실제 파이프라인 실행 검증은 아직, T009 참고)
- [ ] T015 [US1] `quickstart.md` US1 시나리오 전체 재실행 검증 — 로컬, T012·T013 반영 후 화면이 비어 있지 않음까지 확인

**체크포인트**: core 프로파일이 완전히 독립적으로 동작·검증 가능 (MVP 완료)

---

## Phase 4: User Story 2 - 데이터 개발자는 data 프로파일로 파이프라인을 돈다 (Priority: P1)

**Goal**: `data` 프로파일로 Kafka·HDFS+YARN·Spark·ai-batch·report-generate까지 기동, LLM 키는 report-generate에만

**Independent Test**: `quickstart.md` US2 스크립트 — `data` 기동 → Kafka 채널 5개 확인 → `ANTHROPIC_API_KEY` 컨테이너별 grep

- [ ] T016 [P] [US2] Kafka(KRaft) 서비스 정의 — `docker-compose.yml`(`data`/`full` 프로파일), 이미지 `apache/kafka:3.9.2`(research.md R5), `mem_limit: 1g`(`arch/infra.md §2`)
- [ ] T017 [US2] Kafka 채널 5개 초기화 스크립트 — `infra/kafka/create-topics.sh` (`ingest.news`(3파티션·7일) 등 5개, data-model.md §2 표 그대로) — depends on T016
- [ ] T018 [P] [US2] HDFS(namenode/datanode) 서비스 정의 — `docker-compose.yml`, 이미지 `apache/hadoop:3.4.3`(research.md R3), `mem_limit: 1.5g`(namenode+datanode 합, `arch/infra.md §2`), 설정 `infra/hadoop/*.xml`
- [ ] T019 [P] [US2] YARN(resourcemanager/nodemanager) 서비스 정의 — `docker-compose.yml`, T018과 같은 이미지(`apache/hadoop:3.4.3`), `mem_limit: 1.5g`(resourcemanager+nodemanager 합, `arch/infra.md §2`)
- [ ] T020 [P] [US2] Spark(master/worker/stream) 서비스 정의 — `docker-compose.yml`, 이미지 `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`(research.md R5), `mem_limit`: master 512m / worker 2g×1~2 / stream 1g(`arch/infra.md §2`), `streamckpt` 볼륨 필수(체크포인트). **`spark-stream`의 Structured Streaming 트리거 5초 마이크로배치(FR-008) 설정 자체는 스트리밍 잡 코드(007-pipeline 소관)에서 한다 — 이 태스크는 컨테이너·체크포인트 볼륨까지만 책임진다(analyze C5, 스코프 경계 노트)**
- [ ] T021 [P] [US2] `ai-batch` Dockerfile·컨테이너 스텁 — `ai/ai-batch/Dockerfile`(Python, `sentence-transformers`·`hdbscan`, `USE_GPU=false`), `mem_limit: 4g`(`arch/infra.md §2` "2~4G" 상한)
- [ ] T022 [P] [US2] `report-generate` Dockerfile·컨테이너 스텁 — `ai/report-generate/Dockerfile`(Python, Anthropic SDK, `ANTHROPIC_API_KEY` 전용 주입 — 헌법 IV), `mem_limit: 512m`(`arch/infra.md §2`)
- [ ] T023 [US2] collector-stream/collector-batch/consumer/scheduler 서비스 정의 — `docker-compose.yml`, `mem_limit: 1g`(기타, `arch/infra.md §2`) — depends on T016, T018~T020. **`scheduler`의 실제 잡 순서(spark-etl→ai-batch→report-generate, t1-scoring, mini-backfill — FR-012)와 배치 산출물 멱등 처리(FR-013)는 007-pipeline 소관 코드에서 구현한다 — 이 태스크는 컨테이너 정의까지만 책임진다(analyze C6, 스코프 경계 노트)**
- [ ] T024 [US2] LLM 키 격리 검증 스크립트 — `scripts/check-llm-key-isolation.sh`(FR-011 — `report-generate` 외 전 컨테이너에 `ANTHROPIC_API_KEY` 부재 확인, `contracts/compose-profiles.md` 계약)
- [ ] T025 [US2] `quickstart.md` US2 시나리오 전체 재실행 검증 — `data` 프로파일, T016~T024 반영 후

**체크포인트**: US1과 독립적으로 `data` 프로파일 검증 가능 — 007-pipeline 착수 조건 충족

---

## Phase 5: User Story 3 - 배포는 멈추지 않고, 검사는 자동이다 (Priority: P2)

**Goal**: dev MR마다 빌드+테스트 자동, NF-01 실패 시 머지 차단, Blue-Green 무중단 배포

**Independent Test**: `quickstart.md` US3 시나리오 — NF-01 깨는 MR 실패 확인, green 배포 후 전환 중 5xx 0건

- [x] T026 [US3] Blue-Green 전환 스크립트 — `deploy/switch-blue-green.sh` (완료 — 헬스체크·nginx upstream 전환·reload·실패 시 롤백까지 구현됨)
- [x] T027 [US3] `Jenkinsfile`의 `deploy` 스테이지 — 서버 B SSH 배포(`main`에서만 수동 승인 `input`) → `deploy/switch-blue-green.sh` 원격 실행 (`contracts/ci-pipeline.md`) — 코드 완료(2026-08-30). Jenkins Credentials ID `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key`를 참조하도록 `withCredentials`까지 다 짜뒀다 — **EC2 도착 후 `adr/0001-server-topology.md`의 체크리스트대로 이 3개 Credential만 등록하면 코드 수정 없이 바로 동작.** 등록 전까지는 `withCredentials` 자체에서 실패하는 게 의도된 동작
- [ ] T028 [US3] DB 마이그레이션 앞뒤 호환 규칙 문서화 — `backend/`README 또는 마이그레이션 디렉터리 주석(FR-015 — 컬럼 삭제는 2단계 배포로 분리, T012의 Flyway 마이그레이션 파일 작성 규칙에 포함)
- [ ] T029 [US3] `quickstart.md` US3 시나리오 검증 — NF-01 실패 MR 머지 차단 + green 배포 무중단 확인 (부하 스크립트는 T036과 공유)

**체크포인트**: US1·US2와 독립적으로 배포 파이프라인 검증 가능

---

## Phase 6: User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

**Goal**: `full` 프로파일에 관측(대시보드 4장)과 일일 백업, 랭킹 저장소 축출 금지

**Independent Test**: `quickstart.md` US4 시나리오 — `full` 기동 → 대시보드 4장 패널 확인 → 백업 잡 실행 → 덤프 확인

- [x] T030 [US4] Redis `noeviction`·`maxmemory` 설정 — `docker-compose.yml`(redis `command`, 완료 — FR-010)
- [ ] T031 [P] [US4] Prometheus 서비스+scrape 설정 — `docker-compose.yml`(`full` 프로파일), `infra/prometheus/prometheus.yml`(FR-018 수집 대상)
- [ ] T032 [P] [US4] Grafana 서비스+대시보드 4장 프로비저닝 — `docker-compose.yml`, `infra/grafana/dashboards/{system,pipeline,data-quality,service-fx}.json`(FR-019)
- [ ] T033 [US4] PostgreSQL 백업 스크립트(일 1회) — `infra/backup/pg_backup.sh`(`pg_dump` → 볼륨 외부, LLM 생성물 포함 확인, FR-020)
- [ ] T034 [US4] `quickstart.md` US4 시나리오 검증 — `full` 기동, 대시보드·백업 확인

**체크포인트**: US1~US3과 독립적으로 관측·백업 검증 가능

---

## Phase 7: User Story 5 - 비기능 시나리오 6종을 증명한다 (Priority: P2)

**Goal**: 환율 일관성·stale·동시주문·랭킹폭주·검색인덱스·장개폐경계 6종을 측정해 표로 기록

**Independent Test**: `quickstart.md` US5 — 시나리오별 스크립트 실행 → 목표 대비 실측 표

- [ ] T035 [P] [US5] 환율 일관성·stale 시나리오 스크립트 — `infra/nf-tests/fx-consistency.sh`(FR-022 1·2번 — 랭킹 자산=지갑 자산 차이 0원, 원천 차단 시 매매 지속)
- [ ] T036 [P] [US5] 동시 주문·랭킹 조회 폭주 부하 스크립트 — `infra/nf-tests/load-test.sh`(FR-022 3·4번, US3 T029와 공유)
- [ ] T037 [P] [US5] 검색 인덱스 유/무 비교, 장 개폐 경계 스크립트 — `infra/nf-tests/search-and-market-boundary.sh`(FR-022 5·6번). **조회/검색 p95 목표(FR-021)는 001·006 구현 완료 후에만 측정 가능하다(analyze C7, spec.md Assumptions 참고) — 그 전까지는 인프라로 보장 가능한 스트림 지연·배치 시간만 이 스크립트로 측정한다.**
- [ ] T038 [US5] 결과 기록 표 템플릿 — `infra/nf-tests/results.md`(`arch/infra.md §10`·§11 형식, "통과"만 적지 않고 측정값 기록)
- [ ] T039 [US5] `quickstart.md` US5로 6종 전체 실행·기록 — SC-009

**체크포인트**: 전체 사용자 스토리 독립 검증 완료

---

## Phase 8: Polish & 교차 관심사

- [ ] T040 [P] Cushion `runbook/ci-cd-status.md`·`adr/0001-server-topology.md` 최신화 — Jenkins 적용 후 실측치(파이프라인 소요시간 등) 반영
- [ ] T041 [P] Frontend Next.js + Tailwind CSS 마이그레이션 — `frontend/`(Clarifications 2026-08-28 반영, 현재 Vite 스텁 — 001-foundation과 담당 조율 필요할 수 있음)
- [ ] T042 서버 A/B 실체 확정 후 재검토 — research.md R3·R5(HDFS·Kafka·Spark 자체 호스팅 가정)·R4(에이전트 이전) 유효성 재확인 (관리형 Hadoop 서버로 판명 시 T018~T019 재설계)
- [ ] T043 `quickstart.md` 전체(US1~US5) 최종 재실행 — 릴리스 전 통합 검증

---

## Dependencies & Execution Order

### Phase 의존성

- **Setup(1)**: 의존 없음, 대부분 이미 완료
- **Foundational(2)**: Setup 완료 후. **모든 스토리의 dev 머지 안전망**(NF-01 게이트) — T005~T009 끝나야 이후 스토리 결과물이 CI 보호를 받는다
- **User Story(3~7)**: Foundational 완료 후 우선순위(P1→P2) 순, 스토리 간 상호 의존 없음(각자 독립 검증 가능)
- **Polish(8)**: 원하는 스토리 완료 후

### 스토리 간 의존성

- **US1(P1)**: Foundational 이후 착수 가능, 이미 대부분 완료 — 다른 스토리 선행 조건 아님(단, `core` 밖 서비스가 `core`에 의존하면 안 된다는 게 반대 방향 제약)
- **US2(P1)**: Foundational 이후 착수 가능, US1과 독립. 007-pipeline이 이 스토리 완료를 전제로 함
- **US3(P2)**: Foundational의 Jenkins 골격 위에 `deploy` 스테이지만 추가 — US1·US2와 독립
- **US4(P2)**: US2가 만든 서비스들의 메트릭을 수집하므로 US2 완료 후 착수 권장(엄밀히는 독립 검증 가능하지만 관측 대상이 없으면 대시보드가 빈다)
- **US5(P2)**: 전 스토리의 산출물을 실측하므로 US1~US4 완료 후 착수

### 병렬 실행 기회

- Setup의 T002·T003, Foundational의 T006·T007은 서로 다른 파일이라 병렬 가능
- US2의 T016·T018·T019·T020·T021·T022(서로 다른 서비스/파일)은 인프라 담당 내에서도 순서 없이 병렬 작성 가능, 단 T017·T023은 선행 서비스 정의 이후
- US4의 T031·T032, US5의 T035~T037은 서로 다른 스크립트라 병렬 가능
- US2·US3·US4(관측 제외)·US5 준비 작업은 서로 다른 담당자가 동시에 진행 가능(단, 이 프로젝트는 인프라 고정 담당 1인 — 순차 진행이 현실적)

---

## Parallel Example: User Story 2

```bash
# data 프로파일 서비스 정의는 서로 다른 서비스 블록이라 병렬 작성 가능:
Task: "Kafka(KRaft) 서비스 정의 — docker-compose.yml"
Task: "HDFS(namenode/datanode) 서비스 정의 — docker-compose.yml"
Task: "Spark(master/worker/stream) 서비스 정의 — docker-compose.yml"
Task: "ai-batch Dockerfile — ai/ai-batch/Dockerfile"
Task: "report-generate Dockerfile — ai/report-generate/Dockerfile"
```

---

## Implementation Strategy

### MVP 우선 (User Story 1)

Setup(대부분 완료) → Foundational(Jenkins 전환, T005~T009) → US1 나머지(T012~T015, Flyway·목 데이터·boot-check 이식) → **검증 후 즉시 배포/데모 가능** — core는 이미 거의 다 돼 있어 이 경로가 가장 빠르다.

### 점증적 전달

1. Setup + Foundational — Jenkins가 dev를 지킨다
2. US1 마무리 → 독립 검증 → 팀 전원 core 개발 착수(MVP)
3. US2 → 007-pipeline 착수 조건 충족
4. US3 → 실배포 파이프라인(EC2 도착 후 완전 동작)
5. US4 → 관측·백업
6. US5 → 발표 전 비기능 증명

### 인프라 고정 담당 1인 전략

이 프로젝트는 "고정 담당: 인프라 1명"이라 병렬 팀 분배가 아니라 **우선순위 순차 진행**이 현실적이다. Foundational(Jenkins) 다음은 US1 마무리 → US2 → (서버 도착 대기 없이) US3 CI 부분 → 서버 도착 후 US3 배포 부분 → US4 → US5 순으로 진행하는 것을 권장한다.

---

## Notes

- `[x]`는 git 이력으로 확인된 완료 태스크. 재검증 없이 신뢰하지 말고 US1 마무리 시점(T015)에 한 번 더 실행 확인한다.
- `[P]` 태스크 = 다른 파일, 의존성 없음
- 서버 A/B 실체(EC2 vs 관리형 Hadoop) 확정 전까지 T018·T019·T042는 가정 위에 있다 — 확정 즉시 재검토
- 이 스펙은 애플리케이션 로직이 없어 전통적 모델/서비스/엔드포인트 태스크가 아니라 compose 서비스·Dockerfile·Jenkinsfile 스테이지·검증 스크립트로 구성했다
- 2026-08-28 `/speckit-analyze` 반영: C1(T028→T033 참조 오류, 현 T029→T036으로 수정) · C2(Flyway, T012) · C3(이미지 정확한 패치 버전, T016·T018·T019·T020) · C4(data/full `mem_limit`, T016·T018~T022) 전부 이번 개정에 포함. C5~C7은 스코프 경계 노트만 추가(T020·T023·T037), 신규 태스크는 만들지 않음(007/001/006 소관).
