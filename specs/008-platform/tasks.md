# Tasks: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Input**: `specs/008-platform/`의 plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md
**Tests**: 이 스펙은 애플리케이션 로직이 없어(Out of Scope) 단위/계약 테스트 대신 `quickstart.md`의 실행 시나리오가 검증 역할을 한다. 각 스토리 마지막에 해당 시나리오 실행 태스크를 둔다.
**진행 상태 표기**: `[x]`는 이미 완료(커밋 존재), `[ ]`는 미완료. 2026-08-31 개정판 — EC2 도착·서버 실명(`pm`/`pma`) 확정, HDFS+YARN 네이티브 2노드 분산 결정 반영, 태스크 재번호.

## Phase 1: Setup (공유 인프라)

- [x] T001 Docker Compose `core` 프로파일 골격 — `docker-compose.yml`(postgres·redis·backend-blue/green·frontend·nginx) (완료, 8b19395)
- [x] T002 [P] 이미지 패치 버전 고정 — `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` (완료, 8827054, FR-003)
- [x] T003 [P] `.env.example` 작성 — `.env.example` (완료)
- [x] T004 [P] `Jenkinsfile` 골격 생성 — 레포 루트, Declarative Pipeline, 5 스테이지(`build`/`test`/`lint`/`verify`/`deploy`) 이름만 선언(research.md R1) (완료, 96654a5)

**체크포인트**: Setup 완료 — Foundational 진행 가능

---

## Phase 2: Foundational (모든 스토리 차단 요소)

**⚠️ 이 phase가 끝나야 이후 스토리의 dev 머지가 헌법 IX(NF-01 게이트) 보호를 받는다**

- [x] T005 `Jenkinsfile`의 `build` 스테이지 구현 — `Jenkinsfile` (완료, 2026-08-30)
- [x] T006 [P] `Jenkinsfile`의 `lint` 스테이지 이식 — `Jenkinsfile` (완료, 2026-08-30)
- [x] T007 [P] `Jenkinsfile`의 `test` 스테이지 골격 — `Jenkinsfile` (완료, 2026-08-30)
- [ ] T008 Jenkins 에이전트 준비 — **1단계(완료, 2026-08-29)**: 인프라 담당 PC에 임시로 Docker 컨테이너 실행, Docker 소켓 마운트 + `docker`/`docker compose` CLI 설치, DinD 체인 확인. **2단계(진행 중, 완료 여부 미확정)**: EC2 도착(2026-08-31) 후 `pm`(서버 A)으로 이전 — research.md R4
- [ ] T009 `dev` 브랜치 푸시로 Jenkins 파이프라인 스모크 테스트 — `build`/`lint`/`test` 3스테이지 통과 확인 — depends on T008(2단계). Jenkins Job(Multibranch Pipeline)이 이 레포에 아직 연결 안 됨, GitLab SSH(22번)가 막혀 있어 HTTPS+Access Token 방식으로 연결 필요(진행 중)

**체크포인트**: Jenkins가 `dev` 머지마다 build/lint/test를 돈다 — 이제 스토리 작업을 시작할 수 있다

---

## Phase 3: User Story 1 - 프론트/백엔드 개발자는 core만 띄운다 (Priority: P1) 🎯 MVP

**Goal**: `core` 프로파일 한 번의 명령으로 5분·3GB 이내 기동, 목 데이터로 화면·API 개발

**Independent Test**: `quickstart.md` US1 스크립트 — 클론 → `docker compose --profile core up -d` → `/health` 200 → `docker stats` 3GB 이하

- [x] T010 [P] [US1] postgres/redis/backend-blue/backend-green/frontend/nginx 서비스 정의·헬스체크·`mem_limit` — `docker-compose.yml` (완료)
- [x] T011 [P] [US1] nginx Blue-Green 진입점 설정 — `nginx/conf.d/default.conf` (완료, `contracts/health-check.md` 계약대로 `/health` 프록시)
- [x] T012 [US1] Flyway 도입 + 001 스키마 이관 — `backend/build.gradle.kts`, `backend/src/main/resources/db/migration/V1__baseline.sql` (완료 — 001-foundation 팀원이 구현, dev 머지 확인됨 2026-08-31)
- [x] T013 [US1] 목 데이터 적재 스크립트 작성 — `seed/R__001~006_*.sql` (완료 — 001-foundation 팀원이 구현, dev 머지 확인됨 2026-08-31)
- [ ] T014 [US1] `Jenkinsfile`의 `verify` 스테이지에 `core:boot-check` 이식 — `Jenkinsfile`, `when { branch 'dev' }`, `contracts/health-check.md`의 폴링 로직 그대로 (완료, 2026-08-31 — `host.docker.internal` 네트워킹 수정 포함. Jenkins Job 연결 후 실제 파이프라인 실행 검증은 아직, T009 참고)
- [ ] T015 [US1] `quickstart.md` US1 시나리오 전체 재실행 검증 — 로컬, T012·T013 반영 후 화면이 비어 있지 않음까지 확인

**체크포인트**: core 프로파일이 완전히 독립적으로 동작·검증 가능 (MVP 완료)

---

## Phase 4: User Story 2 - 데이터 개발자는 data 프로파일로 파이프라인을 돈다 (Priority: P1)

**Goal**: `data` 프로파일(컨테이너: Kafka·Spark·ai-batch·report-generate) + 네이티브 HDFS+YARN(`pm`·`pma`)까지 기동, LLM 키는 report-generate에만

**Independent Test**: `quickstart.md` US2 스크립트 — `data` 기동 → Kafka 채널 5개 확인 → `ANTHROPIC_API_KEY` 컨테이너별 grep → `pm`·`pma` 네이티브 클러스터 `hdfs dfsadmin -report`로 2개 DataNode 확인

- [x] T016 [US2] Kafka(KRaft) 서비스 정의 — `docker-compose.yml`(`data`/`full` 프로파일), 이미지 `apache/kafka:3.9.2`(research.md R5), `mem_limit: 1g`(`arch/infra.md §2`) (완료, 2026-08-31 — 로컬에서 기동 후 `healthy` 확인)
- [x] T017 [US2] Kafka 채널 5개 초기화 — `docker-compose.yml`의 `kafka-init`(기동 1회용 잡, `infra/kafka/create-topics.sh` 별도 파일 대신 인라인 커맨드로 구현) — `ingest.news`(3파티션·7일) 등 5개, data-model.md §2 표 그대로 — depends on T016 (완료, 2026-08-31 — `kafka-topics.sh --describe`로 5개 채널 전부 파티션 수·`retention.ms`이 표와 정확히 일치 확인)
- [x] T018 [US2] `pm`·`pma` 상호 방화벽 개방 — **AWS 콘솔이 아니라 `ufw`였다**(둘 다 웹 콘솔 미제공, SSH만 가능한 환경이라 AWS 보안그룹 자체를 못 만짐; 실측 결과 AWS 계층은 이미 통과였고 각 서버 OS의 `ufw`가 `deny incoming` 기본값으로 막고 있었음). `sudo ufw allow from <상대 사설 IP>`로 `pm`↔`pma`(172.26.6.120↔172.26.7.47) 간 전체 포트 상호 허용, 그 외 출처는 여전히 차단. 규칙은 `/etc/ufw/user.rules`에 저장(`sudo ufw status verbose`로 확인). (완료, 2026-08-31 — `timeout`→`Connection refused`로 재테스트 확인)
- [x] T019 [US2] `pm`에 Hadoop 네이티브 설치 — Hadoop 3.4.3 + Java 11(OpenJDK), NameNode+SecondaryNameNode+DataNode1+ResourceManager+NodeManager1 (완료, 2026-08-31 — `hdfs dfsadmin -report`로 검증). 상세 절차는 Cushion `runbook/hadoop-native-cluster-setup.md`
- [x] T020 [US2] `pma`에 Hadoop 네이티브 설치 — DataNode2+NodeManager2가 `pm`의 NameNode/ResourceManager에 워커로 합류 (완료, 2026-08-31 — `hdfs dfsadmin -report`에 `Live datanodes (2)`, `yarn node -list`에 `Total Nodes:2` 확인)
- [x] T021 [US2] `pma` YARN 자원 캡 설정 — `yarn-site.xml`에 `yarn.nodemanager.resource.memory-mb=2048`·`cpu-vcores=1` 추가 (완료, 2026-08-31 — `yarn node -list -showDetails`로 `pma`만 `<memory:2048, vCores:1>`로 제한됨, `pm`은 `<memory:8192, vCores:8>` 그대로 확인)
- [x] T022 [US2] Spark on YARN — `spark-client` 서비스 정의 — `docker-compose.yml`, 이미지 `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`(research.md R5), `mem_limit: 1g`(`arch/infra.md §2`) — 실제 연산은 YARN이 배정하므로 컨테이너 자체는 얇은 제출 클라이언트다. Standalone `spark-master`/`spark-worker`/`spark-stream` 3종은 폐기(research.md R7 — YARN 클러스터가 안 쓰이는 모순 정정, 2026-08-31). `pm`의 `/opt/hadoop/etc/hadoop`(`core-site.xml`/`hdfs-site.xml`/`yarn-site.xml`)을 RO 마운트하고 `HADOOP_CONF_DIR`/`YARN_CONF_DIR` 환경변수를 설정해 `spark-submit --master yarn`으로 네이티브 클러스터에 제출한다. 체크포인트는 Docker 볼륨이 아니라 HDFS 경로(`hdfs://172.26.6.120:8020/checkpoints/stream`, data-model.md §5). Structured Streaming 트리거 5초 마이크로배치(FR-008) 자체는 007-pipeline 소관(analyze C5, 스코프 경계 노트). (완료, 2026-08-31 — `pm`에서 SparkPi를 `spark-submit --master yarn --deploy-mode cluster`로 제출, `application_1788148081904_0002` `FINISHED`/`SUCCEEDED` 확인, ApplicationMaster가 `pma`(172.26.7.47)에서 뜬 것으로 실제 분산 배정 검증. 도중에 `ufw`가 Docker 브리지 서브넷(172.18.0.0/16)을 막고 있던 것과 HDFS `/user/spark` 홈 디렉터리 부재를 추가로 고쳤다 — 상세 절차는 Cushion `runbook/hadoop-native-cluster-setup.md §11`)
- [ ] T023 [P] [US2] `ai-batch` Dockerfile·컨테이너 스텁 — `ai/ai-batch/Dockerfile`(Python, `sentence-transformers`·`hdbscan`, `USE_GPU=false`), `mem_limit: 4g`(`arch/infra.md §2` "2~4G" 상한). Spark/YARN 밖 단일 노드라 네이티브 클러스터와 무관(`arch/ai-pipeline.md §0`)
- [ ] T024 [P] [US2] `report-generate` Dockerfile·컨테이너 스텁 — `ai/report-generate/Dockerfile`(Python, Anthropic SDK, `ANTHROPIC_API_KEY` 전용 주입 — 헌법 IV), `mem_limit: 512m`(`arch/infra.md §2`). 마찬가지로 Spark/YARN 밖
- [ ] T025 [US2] collector-stream/collector-batch/consumer/scheduler 서비스 정의 — `docker-compose.yml`, `mem_limit: 1g`(기타, `arch/infra.md §2`) — depends on T016, T019~T022. **`scheduler`의 실제 잡 순서(spark-etl→ai-batch→report-generate, t1-scoring, mini-backfill — FR-012)와 배치 산출물 멱등 처리(FR-013)는 007-pipeline 소관 코드에서 구현한다 — 이 태스크는 컨테이너 정의까지만 책임진다(analyze C6, 스코프 경계 노트)**
- [ ] T026 [US2] LLM 키 격리 검증 스크립트 — `scripts/check-llm-key-isolation.sh`(FR-011 — `report-generate` 외 전 컨테이너에 `ANTHROPIC_API_KEY` 부재 확인, `contracts/compose-profiles.md` 계약)
- [ ] T027 [US2] `quickstart.md` US2 시나리오 전체 재실행 검증 — `data` 프로파일 + 네이티브 클러스터, T016~T026 반영 후

**체크포인트**: US1과 독립적으로 `data` 프로파일 검증 가능 — 007-pipeline 착수 조건 충족

---

## Phase 5: User Story 3 - 배포는 멈추지 않고, 검사는 자동이다 (Priority: P2)

**Goal**: dev MR마다 빌드+테스트 자동, NF-01 실패 시 머지 차단, Blue-Green 무중단 배포

**Independent Test**: `quickstart.md` US3 시나리오 — NF-01 깨는 MR 실패 확인, green 배포 후 전환 중 5xx 0건

- [x] T028 [US3] Blue-Green 전환 스크립트 — `deploy/switch-blue-green.sh` (완료 — 헬스체크·nginx upstream 전환·reload·실패 시 롤백까지 구현됨)
- [ ] T029 [US3] `Jenkinsfile`의 `deploy` 스테이지 — `pma` SSH 배포(`main`에서만 수동 승인) → `deploy/switch-blue-green.sh` 원격 실행 (`contracts/ci-pipeline.md`) — 코드 완료(2026-08-30), Jenkins Credentials `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key` 등록 대기 (`adr/0001` 체크리스트)
- [ ] T030 [US3] DB 마이그레이션 앞뒤 호환 규칙 문서화 — `backend/`README 또는 마이그레이션 디렉터리 주석(FR-015 — 컬럼 삭제는 2단계 배포로 분리)
- [ ] T031 [US3] `quickstart.md` US3 시나리오 검증 — NF-01 실패 MR 머지 차단 + green 배포 무중단 확인 (부하 스크립트는 T038과 공유)

**체크포인트**: US1·US2와 독립적으로 배포 파이프라인 검증 가능

---

## Phase 6: User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

**Goal**: `full` 프로파일에 관측(대시보드 4장)과 일일 백업, 랭킹 저장소 축출 금지

**Independent Test**: `quickstart.md` US4 시나리오 — `full` 기동 → 대시보드 4장 패널 확인 → 백업 잡 실행 → 덤프 확인

- [x] T032 [US4] Redis `noeviction`·`maxmemory` 설정 — `docker-compose.yml`(redis `command`, 완료 — FR-010)
- [ ] T033 [P] [US4] Prometheus 서비스+scrape 설정 — `docker-compose.yml`(`full` 프로파일), `infra/prometheus/prometheus.yml`(FR-018 수집 대상)
- [ ] T034 [P] [US4] Grafana 서비스+대시보드 4장 프로비저닝 — `docker-compose.yml`, `infra/grafana/dashboards/{system,pipeline,data-quality,service-fx}.json`(FR-019)
- [ ] T035 [US4] PostgreSQL 백업 스크립트(일 1회) — `infra/backup/pg_backup.sh`(`pg_dump` → 볼륨 외부, LLM 생성물 포함 확인, FR-020)
- [ ] T036 [US4] `quickstart.md` US4 시나리오 검증 — `full` 기동, 대시보드·백업 확인

**체크포인트**: US1~US3과 독립적으로 관측·백업 검증 가능

---

## Phase 7: User Story 5 - 비기능 시나리오 6종을 증명한다 (Priority: P2)

**Goal**: 환율 일관성·stale·동시주문·랭킹폭주·검색인덱스·장개폐경계 6종을 측정해 표로 기록

**Independent Test**: `quickstart.md` US5 — 시나리오별 스크립트 실행 → 목표 대비 실측 표

- [ ] T037 [P] [US5] 환율 일관성·stale 시나리오 스크립트 — `infra/nf-tests/fx-consistency.sh`(FR-022 1·2번 — 랭킹 자산=지갑 자산 차이 0원, 원천 차단 시 매매 지속)
- [ ] T038 [P] [US5] 동시 주문·랭킹 조회 폭주 부하 스크립트 — `infra/nf-tests/load-test.sh`(FR-022 3·4번, US3 T031과 공유)
- [ ] T039 [P] [US5] 검색 인덱스 유/무 비교, 장 개폐 경계 스크립트 — `infra/nf-tests/search-and-market-boundary.sh`(FR-022 5·6번). **조회/검색 p95 목표(FR-021)는 001·006 구현 완료 후에만 측정 가능하다(analyze C7, spec.md Assumptions 참고) — 그 전까지는 인프라로 보장 가능한 스트림 지연·배치 시간만 이 스크립트로 측정한다.**
- [ ] T040 [US5] 결과 기록 표 템플릿 — `infra/nf-tests/results.md`(`arch/infra.md §10`·§11 형식, "통과"만 적지 않고 측정값 기록)
- [ ] T041 [US5] `quickstart.md` US5로 6종 전체 실행·기록 — SC-009

**체크포인트**: 전체 사용자 스토리 독립 검증 완료

---

## Phase 8: Polish & 교차 관심사

- [ ] T042 [P] Cushion `runbook/ci-cd-status.md` 최신화 — Jenkins 적용 후 실측치(파이프라인 소요시간 등) 반영
- [ ] T043 [P] Frontend Next.js + Tailwind CSS 마이그레이션 — `frontend/`(Clarifications 2026-08-28 반영, 현재 Vite 스텁 — 001-foundation과 담당 조율 필요할 수 있음)
- [x] T044 서버 A/B 실체 확정 후 재검토 — **해결됨(2026-08-31)**: EC2 2대 수령, 실명 `pm`(서버 A)·`pma`(서버 B) 확정. HDFS+YARN은 컨테이너가 아니라 `pm`+`pma` 네이티브 2노드 분산으로 결정(`adr/0001-server-topology.md`, research.md R3 갱신). 후속 실행은 T018~T021.
- [ ] T045 `quickstart.md` 전체(US1~US5) 최종 재실행 — 릴리스 전 통합 검증

---

## Dependencies & Execution Order

### Phase 의존성

- **Setup(1)**: 의존 없음, 완료
- **Foundational(2)**: Setup 완료 후. **모든 스토리의 dev 머지 안전망**(NF-01 게이트) — T009(Jenkins Job 연결)만 남음
- **User Story(3~7)**: Foundational 완료 후 우선순위(P1→P2) 순, 스토리 간 상호 의존 없음(각자 독립 검증 가능)
- **Polish(8)**: 원하는 스토리 완료 후

### 스토리 간 의존성

- **US1(P1)**: Foundational 이후 착수 가능, 대부분 완료(T012·T013은 001-foundation 팀원이 완료) — 다른 스토리 선행 조건 아님
- **US2(P1)**: Foundational 이후 착수 가능, US1과 독립. 007-pipeline이 이 스토리 완료를 전제로 함. **T018~T021(네이티브 Hadoop)은 순차 진행 필요** — 방화벽(ufw) 개방 → `pm` 마스터 설치 → `pma` 워커 합류 → 자원 캡, 이 순서를 지켜야 한다(병렬 불가)
- **US3(P2)**: Foundational의 Jenkins 골격 위에 `deploy` 스테이지만 추가 — US1·US2와 독립
- **US4(P2)**: US2가 만든 서비스들의 메트릭을 수집하므로 US2 완료 후 착수 권장
- **US5(P2)**: 전 스토리의 산출물을 실측하므로 US1~US4 완료 후 착수

### 병렬 실행 기회

- Foundational의 T006·T007은 서로 다른 파일이라 병렬 가능
- US2의 T016·T022·T023·T024(서로 다른 서비스/파일)는 병렬 작성 가능. **T018~T021(네이티브 Hadoop 설치)은 순차 전용 — 병렬 불가**(방화벽 안 열고 설치해도 통신 안 됨, 마스터 없이 워커 합류 불가)
- US4의 T033·T034, US5의 T037~T039는 서로 다른 스크립트라 병렬 가능
- 이 프로젝트는 인프라 고정 담당 1인 — 순차 진행이 현실적

---

## Parallel Example: User Story 2

```bash
# 컨테이너 서비스 정의는 서로 다른 파일이라 병렬 작성 가능:
Task: "Kafka(KRaft) 서비스 정의 — docker-compose.yml"
Task: "Spark(master/worker/stream) 서비스 정의 — docker-compose.yml"
Task: "ai-batch Dockerfile — ai/ai-batch/Dockerfile"
Task: "report-generate Dockerfile — ai/report-generate/Dockerfile"

# 반대로 네이티브 Hadoop(T018~T021)은 반드시 순서대로:
# ufw 방화벽 개방 → pm 마스터 설치 → pma 워커 합류 → pma 자원 캡
```

---

## Implementation Strategy

### MVP 우선 (User Story 1)

Setup·Foundational 대부분 완료 → US1 나머지(T014~T015, boot-check 이식 검증) → **검증 후 즉시 배포/데모 가능**

### 점증적 전달

1. Setup + Foundational — Jenkins Job 연결(T009)만 남음
2. US1 마무리 → 독립 검증 → 팀 전원 core 개발 착수(MVP)
3. US2 → 네이티브 Hadoop(T018~T021) + 컨테이너(T016·T022~T026) → 007-pipeline 착수 조건 충족
4. US3 → 실배포 파이프라인(Credentials 등록만 남음)
5. US4 → 관측·백업
6. US5 → 발표 전 비기능 증명

### 인프라 고정 담당 1인 전략

Foundational(Jenkins Job 연결) 다음은 US1 마무리 → US2(네이티브 Hadoop 먼저, 그다음 컨테이너) → US3 배포 마무리 → US4 → US5 순으로 진행하는 것을 권장한다.

---

## Notes

- `[x]`는 git 이력/팀원 작업으로 확인된 완료 태스크. 재검증 없이 신뢰하지 말고 US1 마무리 시점(T015)에 한 번 더 실행 확인한다.
- `[P]` 태스크 = 다른 파일, 의존성 없음
- 이 스펙은 애플리케이션 로직이 없어 전통적 모델/서비스/엔드포인트 태스크가 아니라 compose 서비스·네이티브 설치·Jenkinsfile 스테이지·검증 스크립트로 구성했다
- 2026-08-28 `/speckit-analyze` 반영: C1~C4 수정(구버전 참고, 이번 개정으로 태스크 번호가 다시 바뀌었으니 옛 T번호는 무시)
- **2026-08-31 개정**: EC2 2대 도착, 서버 실명 `pm`(서버 A, Jenkins·데이터 파이프라인)·`pma`(서버 B, 발표·실서버) 확정. HDFS+YARN은 `docker-compose.yml` 컨테이너가 아니라 **`pm`+`pma` 네이티브 2노드 분산**으로 최종 결정(T018~T021 신설, 옛 T018·T019의 컨테이너 방식 폐기). T012·T013은 001-foundation 팀원이 이미 구현·머지해 완료 처리. 근거는 `adr/0001-server-topology.md`.
