# Tasks: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Input**: `specs/008-platform/`의 plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md
**Tests**: 이 스펙은 애플리케이션 로직이 없어(Out of Scope) 단위/계약 테스트 대신 `quickstart.md`의 실행 시나리오가 검증 역할을 한다. 각 스토리 마지막에 해당 시나리오 실행 태스크를 둔다.
**진행 상태 표기**: `[x]`는 완료 — **커밋 또는 서버 실측 증거를 괄호에 적는다.** `[ ]`는 미완료. **2026-09-03 개정판**(pma 배포 개통·관측·스케줄러 반영). 2026-09-02 개정판 — 정합성 감사(문서·코드·pm/pma 서버 대조) 결과로 상태를 실제와 맞췄다. 감사 전 표기와 다른 항목은 "(감사 정정)"으로 표시. 서버 배치·배포 경로는 FR-024·FR-025, 결정 근거는 Clarifications 2026-09-02·`adr/0001`.

## Phase 1: Setup (공유 인프라)

- [x] T001 Docker Compose `core` 프로파일 골격 — `docker-compose.yml`(postgres·redis·backend-blue/green·frontend·nginx) (완료, 8b19395)
- [x] T002 [P] 이미지 패치 버전 고정 — `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile` (완료, 8827054, FR-003)
- [x] T003 [P] `.env.example` 작성 — `.env.example` (완료)
- [x] T004 [P] `Jenkinsfile` 골격 생성 — 레포 루트, Declarative Pipeline (완료, 96654a5)

**체크포인트**: Setup 완료

---

## Phase 2: Foundational (모든 스토리 차단 요소)

- [x] T005 `Jenkinsfile`의 `build` 스테이지 구현 — `Jenkinsfile` (완료, 2026-08-30. 이후 변경 영역별 조건 실행·AI 이미지 빌드 추가 45d3ed3 등)
- [x] T006 [P] `Jenkinsfile`의 `lint` 스테이지 이식 — `Jenkinsfile`, `scripts/check-image-tags.sh` (완료, 2026-08-30)
- [x] T007 [P] `Jenkinsfile`의 `test` 스테이지 골격 — `Jenkinsfile` (완료, 2026-08-30. backend `gradlew check` = Testcontainers + verifySchemaSync)
- [x] T008 Jenkins 컨트롤러 — **(감사 정정, 완료 2026-09-01)** 1단계 인프라 담당 PC 임시 컨테이너(2026-08-29) → 2단계 `pm`으로 이전 완료. `infra/jenkins/{compose.yml,Dockerfile,plugins.txt,init.groovy.d}`로 `pm`에 컨테이너 운영, Docker 소켓 마운트, built-in 1 executor, nginx `/jenkins/` 프록시(5741467·5cd3a41·b028b12). 증거: pm `docker ps`에 `jenkins-jenkins-1` healthy, `https://j15e103.p.ssafy.io/jenkins/login` 200 — research.md R4
- [x] T009 `dev` 브랜치 Jenkins 파이프라인 스모크 — **(감사 정정, 완료)** GitLab Multibranch Pipeline `penguinmilk`(HTTPS + `gitlab-api-token`) 연결. 증거: dev 빌드 #60(2026-09-02 08:58Z) detect changes→build→test→lint→verify→deploy pm 전부 SUCCESS

**체크포인트**: Jenkins가 `dev` 머지마다 build/lint/test/verify를 돈다 — 달성

---

## Phase 3: User Story 1 - 프론트/백엔드 개발자는 core만 띄운다 (Priority: P1) 🎯 MVP

**Goal**: `core` 프로파일 한 번의 명령으로 5분·3GB 이내 기동, 목 데이터로 화면·API 개발

**Independent Test**: `quickstart.md` US1 스크립트

- [x] T010 [P] [US1] postgres/redis/backend-blue/backend-green/frontend/nginx 서비스 정의·헬스체크·`mem_limit` — `docker-compose.yml` (완료. frontend는 Next.js standalone, 호스트 3100→3000, `nginx-config-init`로 활성 색상 볼륨화)
- [x] T011 [P] [US1] nginx Blue-Green 진입점 설정 — `nginx/conf.d/default.conf` (완료. `/health`·`/api/`·OAuth 경로·프록시 헤더 8b8df03)
- [x] T012 [US1] Flyway 도입 + 001 스키마 이관 (완료 — 001 팀원, 2026-08-31)
- [x] T013 [US1] 목 데이터 적재 — `seed/R__*.sql` + SeedRunner (완료 — 001 팀원, 2026-08-31)
- [x] T014 [US1] `Jenkinsfile`의 `verify` 스테이지 — **(감사 정정, 완료)** 임시 프로젝트명·서브넷 172.28/16·포트 2xxxx로 pm 상시 스택과 격리(20bc2c9), 컨테이너 health 기반(7a831ba), host-gateway 경유(598c79a). 증거: dev #60 verify 통과
- [ ] T015 [US1] `quickstart.md` US1 시나리오 전체 재실행 검증 — 깨끗한 노트북에서 5분·3GB 실측값 기록

**체크포인트**: core 프로파일이 pm에서 상시 운영 중(MVP 달성). 로컬 실측 기록만 남음

---

## Phase 4: User Story 2 - 데이터 개발자는 data 프로파일로 파이프라인을 돈다 (Priority: P1)

**Goal**: `data` 프로파일(컨테이너) + 네이티브 HDFS+YARN(`pm`·`pma`)까지 기동, LLM 키는 report-generate에만

**Independent Test**: `quickstart.md` US2 스크립트

- [x] T016 [US2] Kafka(KRaft) 서비스 정의 — `docker-compose.yml` `apache/kafka:3.9.2`, `mem_limit: 1g` (완료, 35af137 — **로컬 검증**. pm 상시 기동은 T046)
- [x] T017 [US2] Kafka 채널 5개 초기화 — `kafka-init` 인라인 커맨드 (완료, 35af137 — 로컬에서 파티션·retention 일치 확인)
- [x] T018 [US2] `pm`·`pma` 상호 방화벽(`ufw`) 개방 (완료, 2026-08-31 — 절차 원본은 Cushion `runbook/hadoop-native-cluster-setup.md §1`)
- [x] T019 [US2] `pm`에 Hadoop 네이티브 설치 — NN·SNN·DN1·RM·NM1 (완료, 2026-08-31 — 2026-09-02 재확인: 5 프로세스 기동)
- [x] T020 [US2] `pma`에 Hadoop 네이티브 설치 — DN2·NM2 (완료, 2026-08-31 — 2026-09-02 재확인: `Live datanodes (2)`, `Total Nodes:2`)
- [x] T021 [US2] `pma` YARN 자원 캡 — `memory-mb=2048`·`cpu-vcores=1` (완료, 2026-08-31 — 2026-09-02 `yarn-site.xml` 재확인)
- [x] T022 [US2] Spark on YARN — `spark-client` 서비스 정의·SparkPi 제출 검증 (완료, 960cb5e·f031fa7 — 절차 `runbook/hadoop-native-cluster-setup.md §11`)
- [x] T023 [P] [US2] `ai-batch` 컨테이너 — **(감사 정정, 완료 — 007이 구현)** 경로는 `ai/ai-batch/Dockerfile`이 아니라 `ai/Dockerfile` 단일 이미지 + `ai/batch/` 소스. `docker-compose.yml`에 `ai-batch` 서비스(data·full). 증거: pm `s15p21e103-ai-batch-1` 기동 중(잡은 수동 exec)
- [x] T024 [P] [US2] `report-generate` 컨테이너 — **(감사 정정, 완료 — 007이 구현)** `ai/Dockerfile` + `ai/report/`, `ANTHROPIC_API_KEY`는 이 서비스에만 주입. 증거: pm `s15p21e103-report-generate-1` 기동 중
- [x] T025a [US2] `collector-stream`·`collector-batch` 서비스 정의 — **(감사 정정, 완료 — 007이 구현)** `docker-compose.yml`, `ai/collector/`. 증거: pm에 두 컨테이너 기동 중(대기 스텁)
- [x] T025b [US2] `scheduler` 서비스 정의 — **cron 컨테이너로 확정**(호스트 crontab 기각 — 스크립트가 레포 밖에 남아 배포에 포함되지 않고 FR-001·data-model이 컨테이너로 명시). `infra/scheduler/{Dockerfile,crontab,pipeline-daily.sh}` + `docker-compose.yml` `scheduler`(`data`·`full`, `mem_limit: 256m`). 잡을 직접 실행하지 않고 Docker 소켓으로 `docker exec`(`arch/infra.md §1`). 체인 = collector-batch → etl_news → financial_normalize → batch.run×5국 → report.run, 05:30 KST + `flock -n`. **FR-012의 `quality-qa`·`t1-scoring`은 넣지 않았다** — 전자는 `ai/batch/run.py:272`가 파티션마다 `qa.check_partition`을 이미 부르고, 후자는 백엔드 `T1ScoringTrigger`가 `@Scheduled(fixedDelay PT10M)`로 폴링한다(중복 채점 위험). (완료, 2026-09-03 — pm에서 이미지 빌드·TZ(KST)·crontab 등록·소켓 경유 `docker exec`·대상 컨테이너 4종 running 확인). 체인 실제 실행 검증은 T050 **잡 순서(FR-012)·멱등(FR-013)은 007 소관 — 이 태스크는 컨테이너 정의와 `docker exec spark-client spark-submit ...` 호출 골격까지**. `consumer`는 Clarifications 2026-09-02로 폐기 — 만들지 않는다
- [ ] T026 [US2] LLM 키 격리 검증 스크립트 — `scripts/check-llm-key-isolation.sh`(FR-011, `contracts/compose-profiles.md`)
- [ ] T027 [US2] `quickstart.md` US2 시나리오 전체 재실행 검증 — `pm`에서 `data` 프로파일 + 네이티브 클러스터, T046 반영 후
- [ ] T046 [US2] **pm Kafka 상시 기동** — `deploy/deploy-pm.sh`가 AI/DATA 변경 시 `--no-deps`로 AI 서비스만 올려 `kafka`·`kafka-init`이 뜨지 않는다(2026-09-02 실측: pm에 Kafka 컨테이너 없음). `data` 프로파일 의존 서비스(kafka → kafka-init)를 먼저 `up -d`하도록 수정, `KAFKA_BOOTSTRAP_SERVERS` 연결 확인. 007 스트림 상시 실행의 전제

- [ ] T050 [US2] 새벽 배치 체인 수동 1회 실행·검증 — `docker exec <project>-scheduler-1 /opt/scheduler/pipeline-daily.sh`. 외부 API(GDELT·KIS·DART·ECOS)와 LLM을 실제로 부르므로 비용·시간이 든다 — 별도 합의 후 실행. 정상이면 `/data/pipeline-logs/daily-<날짜>.log`에 `=== 완료 ===`, PostgreSQL `topic` 증가, Pushgateway에 `pipeline_*` 지표 등장(T052 선행 필요). 이후 05:30 KST 자동

**체크포인트**: 컨테이너 정의 완료, Kafka 상시 기동(T046)·scheduler(T025b) 완료. 체인 실제 실행(T050)이 남았다

---

## Phase 5: User Story 3 - 배포는 멈추지 않고, 검사는 자동이다 (Priority: P2)

**Goal**: dev MR마다 빌드+테스트 자동, NF-01 실패 시 머지 차단, `dev`→`pm` 자동 배포, `main`→`pma` 승인 배포, Blue-Green 무중단

**Independent Test**: `quickstart.md` US3

- [x] T028 [US3] Blue-Green 전환 스크립트 — `deploy/switch-blue-green.sh` (완료 — pm에서 매 dev 배포마다 실행 중. 증거: dev #60 로그 `전환 완료: 활성 backend-blue`)
- [x] T028a [US3] **`dev`→`pm` 자동 배포** — `Jenkinsfile` `deploy pm` 스테이지 + `deploy/deploy-pm.sh` + `deploy/compose.pm.yml` + `nginx/pm/{http,https}.conf` (완료, 5cd3a41·c8349f1·0206eb7 등. FR-025. 증거: pm `current` → 585eab7, 릴리스 34개)
- [x] T028b [US3] **pm TLS** — `deploy/enable-pm-https.sh`(webroot 발급 → `https.conf` 전환 → `PM_NGINX_CONF` 기록), `deploy/reload-nginx-after-cert-renewal.sh`(certbot deploy hook) (완료, 5741467·2ca764d. 증거: 인증서 만료 2026-11-29, `certbot.timer` 활성, hook 설치. 자동 갱신 1회 실제 성공은 미관측)
- [ ] T029 [US3] **`main`→`pma` 배포 경로** — 감사(2026-09-02)에서 "코드 완료, Credentials만 대기"가 사실이 아님을 확인해 세분화:
  - [ ] T029a `Jenkinsfile` `deploy` 스테이지 실코드 — `withCredentials` 3개, `git archive | ssh`, `deploy/deploy-pma.sh` 원격 실행, `APP_CHANGED` 조건. `deploy/compose.pma.yml`·`deploy/deploy-pma.sh`·`nginx/pma/{http,https}.conf` 신규. **작업 트리에 작성돼 있으나 미커밋** — MR로 `dev`에 넣어야 한다(origin/dev의 `deploy`는 아직 `error 'T029 미완료'`)
  - [x] T029b pma 프로비저닝 — Docker CE 29.7.2·Compose 5.5.0(pm 동일, apt hold), `/home/ubuntu/penguinmilk-deploy/{releases,shared/certbot/www}`, `shared/.env`(pm 복사 + `GOOGLE_REDIRECT_URI`·`PMA_NGINX_CONF`), ufw 80/443 (완료, 2026-09-02 SSH 실측)
  - [x] T029c 배포 키·Jenkins Credentials — 전용 ed25519 키 발급, 공개키 pma `authorized_keys`, Jenkins에 `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key` 등록 (완료, 2026-09-02 — `credentials.xml`에 4 ID 확인)
  - [x] T029d Google 콘솔 redirect URI `https://j15e103a.p.ssafy.io/login/oauth2/code/google` 등록 (완료, 2026-09-02 — 오너 수행)
  - [ ] T029e pma TLS 스크립트 일반화 — `enable-pm-https.sh`·`reload-nginx-after-cert-renewal.sh`가 `compose.pm.yml`·`/jenkins/login` 대기를 하드코딩. 서버 인자(pm|pma)로 일반화한 뒤 pma 첫 core 기동 후 발급 → `PMA_NGINX_CONF=./nginx/pma/https.conf`
  - [ ] T029f `main`에 Jenkinsfile 확보 — origin/main(d5d1d1d, 2026-08-28)에 Jenkinsfile 없음. T029a 머지 후 dev→main MR(D5). Jenkins가 main 잡을 만드는지 확인
  - [ ] T029g pma 첫 배포 검증 — Jenkins `deploy` 승인 → `https://j15e103a.p.ssafy.io/health` 200 · 화면 진입 · 구글 로그인 1회. **수동 부트스트랩 금지**(Clarifications 2026-09-02)
- [ ] T030 [US3] DB 마이그레이션 앞뒤 호환 규칙 문서화 — `backend/`README 또는 마이그레이션 디렉터리 주석(FR-015)
- [ ] T031 [US3] `quickstart.md` US3 시나리오 검증 — NF-01 실패 MR 머지 차단 + pma green 배포 무중단 5xx 0건(부하 스크립트는 T038과 공유)

**체크포인트**: `dev`→`pm`은 운영 중. `main`→`pma`는 T029a 머지 → T029f → T029g 순

---

## Phase 6: User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

**Goal**: `pm`의 `full` 프로파일에 관측(대시보드 4장)과 일일 백업, 랭킹 저장소 축출 금지. pma는 원격 수집(Clarifications 2026-09-02)

**Independent Test**: `quickstart.md` US4

- [x] T032 [US4] Redis `noeviction`·AOF 설정 — `docker-compose.yml` (완료 — FR-010. `maxmemory` 명시값은 T033과 함께 점검)
- [x] T033 [P] [US4] Prometheus 서비스+scrape 설정 — `docker-compose.yml`(`full`), `infra/prometheus/prometheus.yml` scrape 8종. exporter 3종(postgres·redis·kafka)+Pushgateway+node-exporter 추가 — 백엔드 지표로는 슬로우 쿼리·Redis 히트율·ZSET 크기·컨슈머 랙·호스트 자원을 볼 수 없다. pma는 nginx `location = /prometheus`에 pm 사설 IP만 allow(포트가 127.0.0.1 바인딩이라 이 경로가 유일한 통로, research R10). **p95 히스토그램 누락을 발견해 함께 고쳤다** — `http_server_requests`에 버킷이 없어 FR-021·SC-005의 p95 목표를 측정할 수 없었다(`application.yml`에 `percentiles-histogram`+SLO 버킷 추가). (완료, 2026-09-03 — pm에서 타깃 8종 중 7 UP, 버킷 106줄 확인. `backend-pma`만 DOWN — nginx/pma 변경이 main 머지 때 반영)
- [x] T034 [P] [US4] Grafana 서비스+대시보드 4장 프로비저닝 — `infra/grafana/dashboards/{system,pipeline,data-quality,service-fx}.json`(패널 28개·쿼리 32개) + `provisioning/{datasources,dashboards}`. UI 편집 차단(`allowUiUpdates: false`) — 진실은 파일이고 UI 수정은 재생성 시 사라진다. 데이터 품질 패널은 007이 정의한 `pipeline_*` 14종(`ai/common/metrics.py`) 이름을 그대로 쓴다. 임계값은 스펙 숫자(p95 200/300ms, 에러율 1%). (완료, 2026-09-03 — 살아 있는 Prometheus 엔진에 쿼리 32개 질의, 문법 오류 0개). 패널 렌더링 확인은 T051
- [ ] T035 [US4] PostgreSQL 백업 스크립트(일 1회) — `infra/backup/pg_backup.sh`(`pg_dump` → 볼륨 외부, LLM 생성물 포함 확인, FR-020). **pm·pma 양쪽에 설치**
- [ ] T047 [US4] **pm→pma 수동 스냅샷 절차·스크립트** — `infra/backup/snapshot-pipeline-tables.sh`: 파이프라인 산출 테이블만 `-t`로 덤프(`topic`·`topic_article`·`keyword*`·`financial_*`·`daily_price`·`market_calendar`·매크로), 사용자·주문·지갑·랭킹 스냅샷 테이블 포함 시 중단, 양쪽 Flyway 버전 일치 검사 후 복원. 절차는 Cushion 런북에. 자동 cron은 선택(FR-020, Clarifications 2026-09-02)
- [ ] T051 [US4] Grafana 대시보드 4장 렌더링 확인 — `pm`에서 접속해 패널이 그려지는지, 데이터소스 연결·임계값 색이 맞는지. 빈 패널은 원인별로 분류(배치 전 / 007 미실행 / 쿼리 오류)
- [ ] T052 [US4] pm `shared/.env`에 `PUSHGATEWAY_URL` 추가 + 데이터 컨테이너 4종 재생성 — 지금 그 변수가 없어 007 배치가 지표를 Pushgateway 대신 JSON 로그로만 방출한다(`ai/common/metrics.py`). 환경 변수는 컨테이너 생성 시점에 박히므로 재생성이 필요하다. 이게 없으면 파이프라인·데이터 품질 대시보드가 영구히 빈다
- [ ] T036 [US4] `quickstart.md` US4 시나리오 검증 — `pm` `full` 기동, 대시보드·백업·스냅샷 리허설 확인

**체크포인트**: US1~US3과 독립적으로 관측·백업 검증 가능

---

## Phase 7: User Story 5 - 비기능 시나리오 6종을 증명한다 (Priority: P2)

**Goal**: 환율 일관성·stale·동시주문·랭킹폭주·검색인덱스·장개폐경계 6종을 측정해 표로 기록

- [ ] T037 [P] [US5] 환율 일관성·stale 시나리오 스크립트 — `infra/nf-tests/fx-consistency.sh`(FR-022 1·2번)
- [ ] T038 [P] [US5] 동시 주문·랭킹 조회 폭주 부하 스크립트 — `infra/nf-tests/load-test.sh`(FR-022 3·4번, T031과 공유)
- [ ] T039 [P] [US5] 검색 인덱스 유/무 비교, 장 개폐 경계 스크립트 — `infra/nf-tests/search-and-market-boundary.sh`(FR-022 5·6번). 조회/검색 p95(FR-021)는 001·006 구현 완료 후 측정
- [ ] T040 [US5] 결과 기록 표 템플릿 — `infra/nf-tests/results.md`
- [ ] T041 [US5] `quickstart.md` US5로 6종 전체 실행·기록 — SC-009. 대상은 `pma`(부하 생성은 `pm`에서)

---

## Phase 8: pma 최종 프로파일 · Polish

- [ ] T048 [US2/US3] **pma 최종 프로파일** — `core` + `kafka`·`kafka-init` + `collector-stream` 경량 + `spark-client`(`spark-submit --master local[*]` `stream_realtime.py`, 체크포인트 pma 로컬 볼륨). `deploy/compose.pma.yml` 확장 또는 `--profile` 조합(T048에서 택일), `deploy-pma.sh`가 해당 서비스까지 갱신, `.env` 키 추가. 메모리 ≈ 7G 확인. D7 전(Clarifications 2026-09-02, research.md R9). 007의 `stream_realtime.py`가 마스터 URL을 하드코딩하지 않는지 확인
- [x] T042 [P] Cushion `runbook/ci-cd-status.md` 최신화 (완료, 2026-09-02 — 전면 재작성. Jenkins pm·스테이지 7개·배포 경로·TLS·남은 일)
- [x] T043 [P] Frontend Next.js + Tailwind CSS 마이그레이션 — `frontend/` (완료 — 001 팀원, 5cbb1ae·1f5cc0d)
- [x] T044 서버 A/B 실체 확정 후 재검토 (완료, 2026-08-31. 2026-09-02 감사로 배치·배포 경로까지 FR-024·FR-025로 확정)
- [ ] T045 `quickstart.md` 전체(US1~US5) 최종 재실행 — 릴리스 전 통합 검증
- [ ] T049 [P] 설명용 아키텍처 HTML(c1-architecture) 갱신 — 원본은 `adr/0001` mermaid, HTML은 파생물. pma 단계적 프로파일·pm ai 컨테이너 존재·main 배포 경로 상태·관측 위치·스냅샷 링크를 ADR과 맞춘다

---

## Dependencies & Execution Order

### Phase 의존성

- **Setup(1)·Foundational(2)**: 완료
- **US1(3)**: 운영 중. T015 실측만 남음
- **US2(4)**: T046(pm Kafka 상시) → T027. T025b는 007 잡 순서 확정 후
- **US3(5)**: T029a(MR) → dev 머지 → T029f(dev→main) → T029g(첫 pma 배포) → T029e(pma TLS). T029e는 T029a에 스크립트 일반화를 함께 담아도 된다
- **US4(6)**: T033·T034는 US2와 독립 착수 가능(pm 백엔드 지표부터). T047은 T029g 이후
- **US5(7)**: 전 스토리 산출물 실측 — US1~US4 완료 후
- **Phase 8**: T048은 T029g 이후, T046과 007 스트림 상시 실행이 전제

### 병렬 실행 기회

- T033·T034(관측)와 T029a(pma 배포 MR)는 서로 다른 파일 — 병렬 가능
- T046·T025b·T026은 `docker-compose.yml`·`deploy-pm.sh`를 함께 건드려 순차 권장
- 인프라 고정 담당 1인 — 순차 진행이 현실적

---

## Implementation Strategy

### 지금 순서 (2026-09-02 기준)

1. **T029a** — pma 배포 코드 MR(`feat-S15P21E103-51-008-pma-deploy`) → dev. TLS 스크립트 일반화(T029e 코드 부분) 포함
2. **T029f** — dev→main MR(D5). Jenkins main 잡 생성 확인
3. **T029g** — `deploy` 승인 → pma core 기동 검증. 이어서 T029e 발급
4. **T046** — pm Kafka 상시 기동 → 007 스트림 상시 실행
5. **T033·T034·T035·T047** — 관측·백업·스냅샷
6. **T048** — pma 최종 프로파일(D7 전)
7. **T037~T041·T045** — 발표 전 비기능 증명

---

## Notes

- `[x]`는 커밋 또는 2026-09-02 서버 실측으로 확인된 완료. 실측 없이 `[x]`를 찍지 않는다 — 2026-08-31판의 T008·T009·T014·T023·T024·T025는 표기와 실제가 어긋나 있었다(Jenkins는 이미 pm에 있었고, ai 컨테이너는 이미 존재했으며, Kafka는 pm에 없었다)
- `[P]` 태스크 = 다른 파일, 의존성 없음
- **2026-09-03 개정**: `main`→`pma` 배포 경로 개통(T029 a~g 완료, TLS 발급·구글 로그인 확인), pma `backend-green` 기동(T029h), pm Kafka 상시 기동(T046, 채널 5개 스펙 일치 확인), 관측 수집·대시보드(T033·T034), 스케줄러 컨테이너(T025b) 완료. 신설 T050(배치 체인 실행)·T051(대시보드 렌더링)·T052(`PUSHGATEWAY_URL`).
  발견해 고친 결함 3건 — ① 부트스트랩이 `backend-green`을 안 띄움(nginx `depends_on`에 없어서), ② `deploy-pm.sh`가 `full` 프로파일을 안 올려 관측이 배포돼도 뜨지 않음, ③ **`docker compose config --services | grep -qx`가 `pipefail` 아래에서 확률적으로 거짓**(grep 조기 종료 → 상류 SIGPIPE). ③은 `is_running()`에도 있어 백엔드 변경이 배포되지 않은 채 빌드가 성공할 수 있었다 — 파이프 없는 `has_line()` 헬퍼로 교체(pm에서 180회 반복 검증).
- **2026-09-02 개정**: 정합성 감사 결과 반영. 신설 T028a·T028b(이미 완료된 pm 배포·TLS를 기록), T025 분할(a 완료·b 잔여, consumer 폐기), T029 세분화(a~g), T046(pm Kafka), T047(pm→pma 스냅샷), T048(pma 최종 프로파일), T049(HTML 갱신). 근거는 spec.md Clarifications 2026-09-02, FR-024·FR-025, `adr/0001` 2026-09-02 개정
- **2026-08-31 개정**: EC2 도착, 서버 실명 `pm`·`pma`, HDFS+YARN 네이티브 2노드(T018~T021). 옛 T번호는 무시
