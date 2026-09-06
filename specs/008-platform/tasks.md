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
- [x] T026 [US2] LLM 키 격리 검증 스크립트 — `scripts/check-llm-key-isolation.sh`(FR-011, `contracts/compose-profiles.md`). **남은 범위가 좁아졌다(2026-09-03 확인)**: 소스 쪽은 007이 `ai/tests/test_llm_isolation.py`로 이미 강제한다 — `GMS_KEY`·`gms.ssafy.io`·`api.anthropic.com` 문자열이 `ai/report/` 밖에 없음, report 안에는 실제로 있음(빈 통과 방지), 공통 requirements에 SDK 없음. 그 테스트는 T053으로 CI에서도 돈다. 남은 것은 **런타임 검사**다 — compose가 실수로 `GMS_KEY`를 `ai-batch`에 주입하면 소스 테스트는 통과하고 키가 새어 나간다. FR-011의 "기동 검사가 다른 컨테이너의 키 존재를 실패로 처리"가 그 부분이고, 대상 키 이름도 `ANTHROPIC_API_KEY`가 아니라 `GMS_KEY`로 바뀌었다(T056). **(완료, MR !160 — 그리고 첫 실행에서 실제 위반이 나왔다)** `scripts/check-llm-key-isolation.sh`를 compose·runtime 두 모드로 만들고 `lint` 스테이지에 게이트로 붙였다. pm 실측: `backend-blue`·`backend-green`에 `GMS_KEY` 47자 값이 들어 있었다 — 백엔드 코드는 그 키를 쓰지 않는데 `env_file: .env`가 38개 키를 통째로 주입한 것이다(헌법 IV 위반). `environment`로 빈 값을 덮어 막고, 새 키 이름이 생기면 스크립트가 CI에서 잡게 했다. 게이트가 닫히는 것은 위반을 일부러 주입해 `exit=1`로 확인했다
- [ ] T027 [US2] `quickstart.md` US2 시나리오 전체 재실행 검증 — `pm`에서 `data` 프로파일 + 네이티브 클러스터, T046 반영 후
- [x] T046 [US2] **pm Kafka 상시 기동** — `deploy/deploy-pm.sh`가 AI/DATA 변경 시 `--no-deps`로 AI 서비스만 올려 `kafka`·`kafka-init`이 뜨지 않는다(2026-09-02 실측: pm에 Kafka 컨테이너 없음). `data` 프로파일 의존 서비스(kafka → kafka-init)를 먼저 `up -d`하도록 수정. `DATA_CHANGED` 조건 밖에 뒀다 — 조건 안에 두면 프론트만 고친 배포 뒤에는 브로커가 없는 상태가 된다. (완료, MR !135 — 2026-09-03 pm 실측: `kafka` healthy, 채널 5개가 파티션·retention까지 data-model §2 표와 일치. news/price.kr/price.us/order 3파티션, fx 1파티션, retention 7d/3d/3d/30d/7d). 007 스트림 상시 실행의 전제 **2026-09-04 추가 결함 발견·수정**: `kafkadata` 볼륨이 **한 번도 쓰이지 않았다.** `apache/kafka` 이미지의 기본 `log.dirs`는 `/tmp/kafka-logs`이고 compose는 Confluent 이미지의 경로인 `/var/lib/kafka/data`에 볼륨을 붙여 두었다 — 볼륨은 비어 있었고 메타데이터는 `/tmp`에 있었다. 그래서 **채널 5개가 컨테이너를 다시 만들 때마다 사라졌다** (22:18 배포에서 실제로 사라졌고 아무도 몰랐다). `KAFKA_LOG_DIRS: /var/lib/kafka/data` 한 줄로 고치고 `kafka-init`으로 채널을 되만든 뒤 **`docker restart`를 넘기는 것까지 확인**했다 — news 3p/7d · price.kr 3p/3d · fx 1p/7d · order.placed 3p/30d로 data-model §2와 일치. T046의 첫 검증은 그 순간의 사실이었을 뿐 지속성은 보지 않았다

- [ ] T050 [US2] 새벽 배치 체인 수동 1회 실행·검증 — `docker exec <project>-scheduler-1 /opt/scheduler/pipeline-daily.sh`. **2026-09-03 실행: 단계 ① 통과, 단계 ②에서 막혔다.** 가는 길에 막힌 것 다섯을 하나씩 걷어냈다 — 각각이 실제 결함이었다. ① 체인이 실패를 아무 데도 남기지 않았다(`set -e`로 끊기면 로그가 그냥 끝났다) → `trap`으로 마지막 줄에 실패 단계·종료코드·소요를 적고 Pushgateway로도 보낸다(T051 대시보드에 패널 3장 추가). ② `collector.batch_daily`가 원천 미계약이라 `--mock` 없이는 종료코드 1로 죽는다 → `PIPELINE_COLLECTOR_MOCK`으로 붙였다. 그 결과 **단계 ①이 통과**한다(캘린더 730행 · 일봉 18,912행 · 매크로 1,576행). ③ `spark-client`에 `ai/`가 없어 `from common import config`가 죽었다 → `./ai:/opt/ai:ro` + `PYTHONPATH`. ④ `jobs/etl_news.py`가 `datetime.UTC`(3.11+)를 쓰는데 `spark-client`만 파이썬 3.10이다 → `timezone.utc`로 고쳤고 이미지 정렬은 T062. ⑤ **컨테이너 드라이버가 YARN에 컨테이너 ID를 호스트명으로 알려 줘 ApplicationMaster가 되붙지 못했다**(`UnknownHostException: 9e8683a22b51`) → `spark.driver.host`(호스트 IP)·`bindAddress`(0.0.0.0)·고정 포트 7078/7079 공개로 해결. ⑥ JDBC 드라이버 부재 → `--packages org.postgresql:postgresql:42.7.4`(백엔드 fat jar와 같은 버전) + ivy 캐시. **여기까지 오니 executor가 pm·pma 양쪽에 실제로 떴다** — R7이 의도한 2노드 분산이 처음으로 관측됐다. 남은 막힘은 T063이다 **2026-09-04 최종: 인프라 쪽 막힘은 전부 걷혔다.** T063(executor→DB 경로)·T062(파이썬 버전)까지 처리하니 단계 ②가 Kafka를 읽고 stage 1을 지나 `AnalysisException: 컬럼 url을 찾을 수 없다`에 닿았다 — **토픽이 비어 있어 JSON 스키마 추론이 되지 않는 것**이다. 확인: `ingest.news`·`ingest.price.*`·`ingest.fx`·`order.placed` 다섯 토픽 모두 오프셋 합 0이고, `collector-stream`은 `tail -f /dev/null`로 떠 있는 유휴 컨테이너다(안에서 도는 프로세스 0개). 즉 **아무것도 생산하지 않는다** — T054와 같은 "실행 주체 없음"이 소비자가 아니라 **생산자 쪽에도** 있다. 여기부터는 007 소관이다. 008이 책임지는 순서·실행 자원·도달 경로는 다 열렸다 **2026-09-04 재정정**: 앞서 "다섯 토픽 오프셋 합 0"이라고 적은 것은 **측정이 틀린 것이었다** — Kafka 3.9에서 `kafka.tools.GetOffsetShell` 클래스 경로가 바뀌어 명령이 오류를 냈고 그 오류가 `awk`에 삼켜져 0으로 보였다(올바른 도구는 `kafka-get-offsets.sh`). 생산자를 한 번 돌려(`docker exec collector-stream python -m collector.news_gdelt --once`) `ingest.news`에 16건을 넣고 체인을 다시 돌리니 **단계 ②가 stage 7까지 갔다.** 그 과정에서 층 하나를 더 걷었다 — executor는 호스트에서 돌아 `./ai` 마운트를 못 보므로 `common`을 `--py-files`로 실어 보내야 한다(`ModuleNotFoundError: common.urlnorm`). 이것도 "executor 쪽 UDF는 표준 라이브러리만 쓴다"던 내 판단이 틀린 자리다 — `dedup_key`가 `common.urlnorm`에서 온다. **지금 멈추는 곳은 007의 잡 로직이다**: `jobs/etl_news.py:38`의 `attribute_trading_day`가 `published_at.date()`를 부르는데 Kafka 메시지의 `published_at`은 문자열이라(`'2026-09-04T02:45:00+00:00'`) `AttributeError: 'str' object has no attribute 'date'`가 난다. 008이 책임지는 순서·실행 자원·도달 경로는 다 열렸다

**체크포인트**: 컨테이너 정의 완료, Kafka 상시 기동(T046)·scheduler(T025b) 완료. 체인 실제 실행(T050)이 남았다

---

## Phase 5: User Story 3 - 배포는 멈추지 않고, 검사는 자동이다 (Priority: P2)

**Goal**: dev MR마다 빌드+테스트 자동, NF-01 실패 시 머지 차단, `dev`→`pm` 자동 배포, `main`→`pma` 승인 배포, Blue-Green 무중단

**Independent Test**: `quickstart.md` US3

- [x] T028 [US3] Blue-Green 전환 스크립트 — `deploy/switch-blue-green.sh` (완료 — pm에서 매 dev 배포마다 실행 중. 증거: dev #60 로그 `전환 완료: 활성 backend-blue`)
- [x] T028a [US3] **`dev`→`pm` 자동 배포** — `Jenkinsfile` `deploy pm` 스테이지 + `deploy/deploy-pm.sh` + `deploy/compose.pm.yml` + `nginx/pm/{http,https}.conf` (완료, 5cd3a41·c8349f1·0206eb7 등. FR-025. 증거: pm `current` → 585eab7, 릴리스 34개)
- [x] T028b [US3] **pm TLS** — `deploy/enable-pm-https.sh`(webroot 발급 → `https.conf` 전환 → `PM_NGINX_CONF` 기록), `deploy/reload-nginx-after-cert-renewal.sh`(certbot deploy hook) (완료, 5741467·2ca764d. 증거: 인증서 만료 2026-11-29, `certbot.timer` 활성, hook 설치. 자동 갱신 1회 실제 성공은 미관측)
- [x] T029 [US3] **`main`→`pma` 배포 경로** — 감사(2026-09-02)에서 "코드 완료, Credentials만 대기"가 사실이 아님을 확인해 세분화했고, 2026-09-03에 a~h 전부 완료했다:
  - [x] T029a `Jenkinsfile` `deploy` 스테이지 실코드 — `withCredentials` 3개, `git archive | ssh`, `deploy/deploy-pma.sh` 원격 실행, `APP_CHANGED` 조건. `deploy/compose.pma.yml`·`deploy/deploy-pma.sh`·`nginx/pma/{http,https}.conf` 신규. (완료, MR !124 — `deploy` 스테이지가 `error 'T029 미완료'`에서 실코드로 교체됨)
  - [x] T029b pma 프로비저닝 — Docker CE 29.7.2·Compose 5.5.0(pm 동일, apt hold), `/home/ubuntu/penguinmilk-deploy/{releases,shared/certbot/www}`, `shared/.env`(pm 복사 + `GOOGLE_REDIRECT_URI`·`PMA_NGINX_CONF`), ufw 80/443 (완료, 2026-09-02 SSH 실측)
  - [x] T029c 배포 키·Jenkins Credentials — 전용 ed25519 키 발급, 공개키 pma `authorized_keys`, Jenkins에 `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key` 등록 (완료, 2026-09-02 — `credentials.xml`에 4 ID 확인)
  - [x] T029d Google 콘솔 redirect URI `https://j15e103a.p.ssafy.io/login/oauth2/code/google` 등록 (완료, 2026-09-02 — 오너 수행)
  - [x] T029e pma TLS 스크립트 일반화 — `enable-pm-https.sh`·`reload-nginx-after-cert-renewal.sh`가 `compose.pm.yml`·`/jenkins/login` 대기를 하드코딩. 서버 인자(pm|pma)로 일반화해 `deploy/enable-https.sh` 하나로 합쳤다(MR !124). (완료, 2026-09-03 — 인증서 만료 2026-12-02, `PMA_NGINX_CONF=./nginx/pma/https.conf` 기록, HTTP→HTTPS 301, 배포용 `http /health` 예외 200 유지, 갱신 hook 설치. **`certbot renew --dry-run` 통과** — pm은 아직 이 리허설을 안 해봤다)
  - [x] T029f `main`에 Jenkinsfile 확보 — origin/main(d5d1d1d, 2026-08-28)에 Jenkinsfile 없음. T029a 머지 후 dev→main MR(D5, MR !128 — 289커밋·629파일). (완료, 2026-09-03 — 머지 후에도 main 잡이 안 생겨 원인을 찾았다: Jenkins 잡의 `RegexSCMHeadFilterTrait`가 `^dev$`라 main이 이름 단계에서 걸러지고 있었다. `^(dev|main)$`로 고친 뒤 `Scan GitLab Project Now`로 main 잡 생성 확인. 주기 스캔은 꺼져 있어 새 브랜치는 수동 스캔이 필요하다)
  - [x] T029h pma `backend-green` 기동 — 첫 배포 뒤 blue만 떠 있었다. 부트스트랩이 `up -d --build nginx`로 nginx의 `depends_on`(blue·frontend)만 따라 올려 green이 빠진 것이다. ADR·FR-014는 "둘 다 상시 기동, nginx가 하나만 활성화"를 요구한다 — 대기 쪽이 없으면 Blue-Green이 성립하지 않는다. 스크립트는 `up -d --build`(core 전체)로 고쳤고(MR !135), 이미 뜬 pma는 `--no-deps`로 green만 1회 기동했다. (완료, 2026-09-03 — green healthy 21초, 활성 blue 유지, 서비스 200 유지)
  - [x] T029g pma 첫 배포 검증 — Jenkins `deploy` 승인 → 검증. **수동 부트스트랩 없이** main 경로로만 했다(Clarifications 2026-09-02). (완료, 2026-09-03 — main #3 SUCCESS 9분 44초, `Approved by admin` 01:45, 릴리스 `f42b979`가 main HEAD와 일치. `/health`·`/`·`/api/*` 200, `<title>펭귄밀크</title>`, Flyway·시드 적재(daily_price 4,320 · topic 30 · company 48), 활성 blue. TLS 후 구글 로그인 확인)
- [x] T030 [US3] DB 마이그레이션 앞뒤 호환 규칙 문서화 — `backend/src/main/resources/db/migration/README.md`에 절을 추가(FR-015). (완료, MR !160 — Blue-Green 전환 중 구·신 버전이 같은 DB를 함께 보는 구간이 원인임을 밝히고, 변경 유형별로 나눠서 해야 하는 방법을 표로 적었다: 컬럼 삭제는 사용 중지 배포 → 다음 배포에서 삭제, 이름 변경은 3단계, `NOT NULL` 부여는 3단계. Flyway도 `SchemaSyncIT`도 이 규칙을 검사하지 않는다는 사실을 명시했다 — 검사가 없는 규칙은 어디에 적혀 있는지가 분명해야 리뷰에서 걸린다)
- [ ] T031 [US3] `quickstart.md` US3 시나리오 검증 — NF-01 실패 MR 머지 차단 + pma green 배포 무중단 5xx 0건. **절반 완료(2026-09-03)**: 무중단은 `pm`에서 실측했다 — `infra/nf-tests/switch_probe.py`로 요청을 흘리면서 실제 `switch-blue-green.sh` 전 구간(이미지 빌드 → health 대기 → upstream 교체 → reload → 외부 health)을 돌렸고, **green→blue 182,671표본 · blue→green 41,601표본에서 5xx 0건**이다(SC-003 기준은 500회). 1회차의 연결 실패 4건은 reload가 닫은 놀고 있는 keep-alive였다 — 브라우저는 새 연결로 다시 보내므로 사용자 무영향이고, 프로브가 그 재시도를 하도록 고치니 2회차는 재수립조차 0이었다. 이걸 실패로 세면 통과할 수 있는 배포가 영원히 실패로 읽힌다. **남은 것 둘**: ① 같은 측정을 `pma`에서 — `main` 머지 → Jenkins 승인을 거쳐야 하므로 D7 리허설에서 ② NF-01 실패 MR이 실제로 막히는지 — 산식을 일부러 깨는 MR을 공용 레포에 올려야 하므로 오너와 시점을 맞춘다

**체크포인트**: `dev`→`pm`은 운영 중. `main`→`pma`는 T029a 머지 → T029f → T029g 순

---

## Phase 6: User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

**Goal**: `pm`의 `full` 프로파일에 관측(대시보드 4장)과 일일 백업, 랭킹 저장소 축출 금지. pma는 원격 수집(Clarifications 2026-09-02)

**Independent Test**: `quickstart.md` US4

- [x] T032 [US4] Redis `noeviction`·AOF 설정 — `docker-compose.yml` (완료 — FR-010. `maxmemory` 명시값은 T033과 함께 점검)
- [x] T033 [P] [US4] Prometheus 서비스+scrape 설정 — `docker-compose.yml`(`full`), `infra/prometheus/prometheus.yml` scrape 8종. exporter 3종(postgres·redis·kafka)+Pushgateway+node-exporter 추가 — 백엔드 지표로는 슬로우 쿼리·Redis 히트율·ZSET 크기·컨슈머 랙·호스트 자원을 볼 수 없다. pma는 nginx `location = /prometheus`에 pm 사설 IP만 allow(포트가 127.0.0.1 바인딩이라 이 경로가 유일한 통로, research R10). **p95 히스토그램 누락을 발견해 함께 고쳤다** — `http_server_requests`에 버킷이 없어 FR-021·SC-005의 p95 목표를 측정할 수 없었다(`application.yml`에 `percentiles-histogram`+SLO 버킷 추가). (완료, 2026-09-03 — pm에서 타깃 8종 중 7 UP, 버킷 106줄 확인. `backend-pma`만 DOWN — nginx/pma 변경이 main 머지 때 반영)
- [x] T034 [P] [US4] Grafana 서비스+대시보드 4장 프로비저닝 — `infra/grafana/dashboards/{system,pipeline,data-quality,service-fx}.json`(패널 28개·쿼리 32개) + `provisioning/{datasources,dashboards}`. UI 편집 차단(`allowUiUpdates: false`) — 진실은 파일이고 UI 수정은 재생성 시 사라진다. 데이터 품질 패널은 007이 정의한 `pipeline_*` 14종(`ai/common/metrics.py`) 이름을 그대로 쓴다. 임계값은 스펙 숫자(p95 200/300ms, 에러율 1%). (완료, 2026-09-03 — 살아 있는 Prometheus 엔진에 쿼리 32개 질의, 문법 오류 0개). 패널 렌더링 확인은 T051
- [x] T035 [US4] PostgreSQL 백업 스크립트(일 1회) — `infra/backup/pg_backup.sh`. 소켓으로 postgres 컨테이너의 `pg_dump`를 쓴다(클라이언트 버전이 서버와 자동 일치). `-Fc`, 산출물은 볼륨 **밖**(`/data/backups` = pm의 `shared/data`), 덤프 직후 `pg_restore --list`로 읽히는지 확인, 7일 보존 + 최신 1개는 항상 남김. crontab `30 3 * * *`(배치 05:30보다 먼저 — 배치가 망가뜨렸을 때 되돌릴 지점이 그 직전이어야 한다). (코드 완료 MR !154, 2026-09-03 pm 실측: 118KB·테이블 24개·`pg_restore --list` 통과. **pma 설치는 T048과 함께** — pma는 1단계에서 scheduler가 없다)
- [x] T047 [US4] **pm→pma 수동 스냅샷 절차·스크립트** — `infra/backup/snapshot-pipeline-tables.sh`: 파이프라인 산출 테이블만 `-t`로 덤프(`topic`·`topic_article`·`keyword*`·`financial_*`·`daily_price`·`market_calendar`·매크로), 사용자·주문·지갑·랭킹 스냅샷 테이블 포함 시 중단, 양쪽 Flyway 버전 일치 검사 후 복원. `dump`(pm)/`restore`(pma) 두 모드로 쪼갰다 — 파괴적인 쪽이 pma에서 사람 손으로만 일어나고, pm에 pma 접속 키를 둘 필요도 없다. ALLOW 15 / DENY 9로 pm의 실제 테이블 24개를 정확히 갈랐다(겹침·미분류 0). 가드 4중: 목록 겹침 검사 → Flyway 버전 대조 → 덤프 파일을 열어 금지 테이블 확인 → `TRUNCATE`에 **CASCADE 쓰지 않음**(금지 테이블이 참조하면 조용히 지우는 대신 실패해야 한다). (코드 완료 MR !154, 2026-09-03 pm 실측: dump 69KB·담긴 테이블 15개가 ALLOW와 일치·금지 0개·Flyway `V1` 기록, 가드 3종 실동작. `restore`는 미실행 — 발표 전 리허설이 첫 실행이다). 절차는 Cushion 런북에. 자동 cron은 선택(FR-020, Clarifications 2026-09-02)
- [x] T051 [US4] Grafana 대시보드 4장 렌더링 확인 — (완료, 2026-09-03) 대시보드 4장이 프로비저닝으로 등록됐고(`pm-system` 6 · `pm-pipeline` 6 · `pm-data-quality` 8 · `pm-service-fx` 8, 패널 28개), 데이터소스가 `uid=prometheus`·`http://prometheus:9090`·기본값으로 붙었다. **Grafana → Prometheus 경로를 데이터소스 프록시로 실검증** — `up` 질의에 `status=success`, 시리즈 10개. 프로비저닝 로그의 `level=error` 두 줄은 없는 `provisioning/{plugins,alerting}` 디렉터리를 읽던 것이라 `.gitkeep`으로 없앴다(MR !156). 빈 패널 분류: 파이프라인·데이터 품질은 배치 전(T050), 컨슈머 랙은 007 스트림 미실행(T054), `node pma`는 T048, `backend-pma`는 main 머지 때 반영 — 쿼리 오류로 빈 패널은 0개
- [x] T052 [US4] pm `shared/.env`에 `PUSHGATEWAY_URL` 추가 + 데이터 컨테이너 4종 재생성 — 지금 그 변수가 없어 007 배치가 지표를 Pushgateway 대신 JSON 로그로만 방출한다(`ai/common/metrics.py`). 환경 변수는 컨테이너 생성 시점에 박히므로 재생성이 필요하다. 이게 없으면 파이프라인·데이터 품질 대시보드가 영구히 빈다. (완료, 2026-09-03 — `.env` 백업 후 한 줄 추가(권한 600 유지), `ai-batch`·`report-generate`·`collector-stream`·`collector-batch` 재생성, 4종 모두 값 주입 확인, 컨테이너 안에서 Pushgateway `/-/healthy` **200** 도달 확인. 다른 서비스 무영향)
- [ ] T036 [US4] `quickstart.md` US4 시나리오 검증 — `pm` `full` 기동, 대시보드·백업·스냅샷 리허설 확인

**체크포인트**: US1~US3과 독립적으로 관측·백업 검증 가능

---

## Phase 7: User Story 5 - 비기능 시나리오 6종을 증명한다 (Priority: P2)

**Goal**: 환율 일관성·stale·동시주문·랭킹폭주·검색인덱스·장개폐경계 6종을 측정해 표로 기록

- [x] T037 [P] [US5] 환율 일관성·stale 시나리오 스크립트 — `infra/nf-tests/nf01_fx_consistency.py`·`fx-stale.sh`(FR-022 1·2번). (완료, MR !162 — pm 실측 **AC1 PASS**: 사용자 5명 전원 랭킹 자산 = 지갑 자산, 최대 차이 0원. **AC2 PASS**: `fx:usdkrw` 삭제 후 `result=miss` 2→3으로 `fx_rate`가 받아냈고 캐시가 TTL 3597로 재생성, `fx:usdkrw:last` 보존, 조회 3/3. AC2 문구의 "원천 차단"은 백엔드에서 재현되지 않는다 — 서빙 경로는 `fx:usdkrw` → `fx_rate` → `fx:usdkrw:last` → 503이고 수출입은행 호출은 007 수집기 소관이라, 계층을 하나씩 벗기는 방식으로 바꿨다. AC1은 처음 PASS가 거짓이었다 — `price:*` 키의 시장 부분이 대문자(`price:KR:005930`)인데 문서대로 소문자로만 조회해 "현금만 든 지갑"만 비교하고 있었다)
- [x] T038 [P] [US5] 동시 주문·랭킹 조회 폭주 부하 스크립트 — `infra/nf-tests/load_test.py` + `lib/harness.py`(FR-022 3·4번, T031과 공유). pm·pma에 `ab`·`wrk`·`hey`가 없어 파이썬 표준 라이브러리로 만들었다 — 서버에 아무것도 깔지 않으니 pma에서도 같은 스크립트가 돈다. (완료, MR !162 — pm 실측 **AC4 PASS**: pma→pm 종단 p95 **82.0ms**(목표 100ms), 2000건·성공률 100%. **AC3 FAIL**: 주문 100건 동시 시 조회 p95 95.0 → 445.1ms(+368.5%), 목표는 20% — 상세와 원인 좁히기는 T059. 함정 셋: ① 요청마다 TLS 핸드셰이크를 하면 서버가 아니라 클라이언트를 잰다(첫 측정 3,417ms) ② 부하 클라이언트를 pm에 두면 4 vCPU를 서버와 다퉈 AC4가 510ms(FAIL)로 나온다 — pma에서 쏘면 82ms ③ 프리뷰 응답을 200자로 자르는 버그로 확정이 건너뛰어져 "주문 100건 전부 200"이 **한 건도 들어가지 않은 상태에서** 찍혔다. 이제 `201`만 체결로 세고 DB 행 수로 교차 확인한다)
- [x] T039 [P] [US5] 검색 인덱스 유/무 비교, 장 개폐 경계 스크립트 — `infra/nf-tests/search_index_ab.py`·`market_boundary.py`(FR-022 5·6번). (완료, MR !162 — pm 실측 **AC6 PASS**: US 개장 경계를 1분 간격으로 세 번 봐서 22:29 장외·`409 MARKET_CLOSED` → **22:30 장중·프리뷰 `200`** → 22:31 장중 전환을 관측했고, 같은 시각 KR은 세 번 모두 장외로 일치했다. 판정 근거는 프리뷰의 **HTTP 코드**다 — 본문 `marketInfo`는 상태 플래그가 아니라 안내 문구 배열이었다. **AC5 부분**: 인덱스 있음 p95 109.9ms로 목표 300ms는 통과하지만 개선폭은 증명 안 됨 — `keyword`가 85행이라 플래너가 trgm을 쓸 이유가 없고, 같은 조건 재측정(70.0ms)이 유/무 차이(109.9 vs 124.7)보다 크다. 재측정은 T060. 인덱스는 `finally`에서 반드시 되살리고 프로젝트 이름에 `pma`가 있으면 거부한다)
- [x] T040 [US5] 결과 기록 표 템플릿 — `infra/nf-tests/results.md` + `README.md`(언제 돌리는지·가드). (완료, MR !162 — 템플릿이 아니라 실측값이 채워진 표다. 각 스크립트가 마지막 줄에 `NFJSON` 한 줄을 흘려 손으로 옮겨 적지 않게 했다)
- [x] T041 [US5] US5 6종 전체 실행·기록 — SC-009. (완료, 2026-09-03 — 6종 전부 실행: **PASS 4**(AC1·AC2·AC4·AC6) · **FAIL 1**(AC3 → T059) · **부분 1**(AC5 → T060). 대상은 계획의 `pma`가 아니라 **`pm`으로 바꿨다** — AC5가 `DROP INDEX`를 쓰고 AC3이 실주문 100건을 쓰므로 발표 서버에 넣을 수 없다. 부하 클라이언트는 반대로 유휴 상태인 `pma`에 뒀다. 결과는 `infra/nf-tests/results.md`. 실주문 검증에 쓴 계정은 매수 100건 뒤 매도 100건으로 되돌려 수수료·세금 차이(18,600원)만 남겼다)

---

## Phase 8: pma 최종 프로파일 · Polish

- [ ] T048 [US2/US3] **pma 최종 프로파일** — `core` + `kafka`·`kafka-init` + `collector-stream` 경량 + `spark-client`(`spark-submit --master local[*]` `stream_realtime.py`, 체크포인트 pma 로컬 볼륨). `deploy/compose.pma.yml` 확장 또는 `--profile` 조합(T048에서 택일), `deploy-pma.sh`가 해당 서비스까지 갱신, `.env` 키 추가. 메모리 ≈ 7G 확인. D7 전(Clarifications 2026-09-02, research.md R9). 007의 `stream_realtime.py`가 마스터 URL을 하드코딩하지 않는지 확인
- [x] T042 [P] Cushion `runbook/ci-cd-status.md` 최신화 (완료, 2026-09-02 — 전면 재작성. Jenkins pm·스테이지 7개·배포 경로·TLS·남은 일)
- [x] T043 [P] Frontend Next.js + Tailwind CSS 마이그레이션 — `frontend/` (완료 — 001 팀원, 5cbb1ae·1f5cc0d)
- [x] T044 서버 A/B 실체 확정 후 재검토 (완료, 2026-08-31. 2026-09-02 감사로 배치·배포 경로까지 FR-024·FR-025로 확정)
- [ ] T045 `quickstart.md` 전체(US1~US5) 최종 재실행 — 릴리스 전 통합 검증
- [x] T049 [P] 설명용 아키텍처 HTML(c1-architecture) 갱신 — 원본은 `adr/0001` mermaid, HTML은 파생물. (완료, 2026-09-03 — 전면 재작성. 09-02판은 "C1에서 새로 만드는 것"·"미구축"이 절반이었는데 그 절반이 다 돌게 됐다. 범례를 계획 상태(신규/미구축)에서 **실행 상태(도는 중 / D7 전 예정 / 막힘 / 1차 폐기)**로 바꿨다 — 막힘이라는 세 번째 상태가 생겨 pm·pma 식별색과 섞이지 않는 의미색을 하나 더 뒀다. 반영한 것: pma 단계적 프로파일(core 6종 가동 + D7 전 Kafka B·collector-stream 경량·`local[*]` 스트림 예정), pm의 `data` 7종·관측 7종 실재, `main` 배포 경로 개통, 관측은 pm 단독에 pma 원격 수집, 스냅샷 상태(dump 검증·restore 미실행), `consumer` 1차 폐기. 숫자는 전부 서버에서 읽은 값으로 표를 하나 더 뒀다 — HDFS 617.86GB·Live 2, YARN 2노드 RUNNING, Hadoop 3.4.3·OpenJDK 11.0.32, AC4 p95 82.0ms, 일봉 18,912행. T063 막힘도 도면에 그렸다)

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
- **2026-09-04 T054**: `collector-stream` 폐기·상시 수집기 4종 분리·`stream-realtime` 신설로 서비스가 22종 → 26종이 됐다(`core` 7 + `data` 12 + 관측 7). 이름을 가리키던 파생 문서를 함께 고쳤다 — `spec.md`(FR-001·002·004·008·012·024·SC-007·Key Entities·US2), `data-model.md`, `contracts/compose-profiles.md`, 007의 `quickstart.md`(실행되는 명령이었다)·`data-model.md`·`plan.md`, `ai/Dockerfile` 주석. `docker compose config`는 core·data와 pm·pma 오버레이 조합 모두 통과(로컬 검증, 2026-09-04). 로컬에 Docker 데몬이 없어 기동 검증은 pm에서 한다
- **2026-09-02 개정**: 정합성 감사 결과 반영. 신설 T028a·T028b(이미 완료된 pm 배포·TLS를 기록), T025 분할(a 완료·b 잔여, consumer 폐기), T029 세분화(a~g), T046(pm Kafka), T047(pm→pma 스냅샷), T048(pma 최종 프로파일), T049(HTML 갱신). 근거는 spec.md Clarifications 2026-09-02, FR-024·FR-025, `adr/0001` 2026-09-02 개정
- **2026-08-31 개정**: EC2 도착, 서버 실명 `pm`·`pma`, HDFS+YARN 네이티브 2노드(T018~T021). 옛 T번호는 무시

---

## Phase 9: Convergence

`/speckit-converge` 2026-09-03 — FR 25개·SC 9개·US 5개(Acceptance 25개)·plan 결정·헌법 원칙 9개를
현재 코드와 대조해 남은 일만 뽑았다. 기존 태스크는 건드리지 않는다.

- [x] T053 Jenkins `test` 스테이지에서 `ai/tests` 파이썬 테스트를 실행해 돈 경로 게이트를 닫는다 per 헌법 IX · FR-016 (partial) — **CRITICAL**. 지금 `test` 스테이지는 `backend gradlew check`와 `frontend pnpm test/lint`만 돈다. `ai/tests`에 287개가 있고 그중 `test_valuation.py` 16개가 NF-01 산식 대조(랭킹 점수 = 지갑 총 평가자산, 동일 환율 — 007 T061)인데 CI에서 돌지 않는다. 백엔드 쪽 `Nf01FxConsistencyIT`는 `gradlew check`로 돌아 게이트가 절반은 닫혀 있지만, 007이 산식을 깨뜨리면 머지가 막히지 않는다. 헌법 IX는 "NF-01 실패는 dev 머지를 차단"을 요구한다. `AI_CHANGED`일 때 `ai` 컨테이너에서 `pytest`를 돌린다. (완료, MR !158 — `scripts/ci/run-ai-tests.sh`. pm 실측 **tests=319 failures=0 errors=0, 9.7초**, junit XML 34KB 생성. 도중에 함정 셋을 넘었다: ① `ai-batch`의 entrypoint가 `tail -f /dev/null`이라 `--entrypoint sh`로 덮어야 한다(안 덮으면 영원히 매달린다) ② 이미지에 `ai/`만 있어 `jobs/`·`seed/pipeline`을 찾는 4개 모듈이 collect 단계에서 죽는다 — 작업 트리를 `/work`에 붙이고 `/work/ai`에서 돌려 해결 ③ T052로 넣은 서버 `PUSHGATEWAY_URL`을 컨테이너가 물려받아 `test_emit_falls_back_to_log_without_gateway`가 실패한다 — CI에서 그 변수를 비운다. **007 확인 필요**: 그 테스트가 환경 변수를 격리하지 않는다(`monkeypatch.delenv`가 맞는 자리))
- [x] T054 생산자·소비자 양쪽의 실행 주체를 정해 기동한다 per FR-008 · FR-012 · SC-007 — **Clarifications 2026-09-04로 결정 확정, 2026-09-04 구현 완료. 2026-09-06 pm 실측으로 T054a~T054f 전부 통과 — 관문 종료.** 생산자·소비자 SC-007 판정(T054a·T054b·T054e), 선행 조건(T054f), 상주 정책·배포 경로(T054c), 방화벽 지속성(T054d)까지 릴리스 `8e5a1b0`에서 실측했다. 원래 한 줄이었으나 범위가 둘이라 아래 T054a·T054b로 쪼갰다(`/speckit-tasks`를 돌리지 않고 본문에 적었다 — 74개 태스크에 쌓인 커밋 SHA·실측값이 템플릿 생성으로 날아간다). 원문 기록: `jobs/stream_realtime.py`는 있는데 이를 띄우는 곳이 compose에도 scheduler cron에도 없었고(상시 잡이라 cron 대상이 아닌 것은 맞다), 같은 문제가 생산자 쪽에도 있어 `collector-stream`이 `tail -f /dev/null`로 떠 있었다. 결과로 5초 마이크로배치(FR-008)·Kafka 컨슈머 랙 지표·랭킹 실시간 갱신·재시작 유실 0 검증(SC-007)이 전부 실행 주체 없이 남아 있었다. 이것이 T050 단계 ②의 마지막 막힘이기도 하다
  - [x] T054a **생산자** — `collector-stream` 1종을 데몬별 4종으로 갈랐다: `collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx`. 각각 `command`로 단일 프로세스를 띄우고 개별 `mem_limit` 512m을 갖는다 in `docker-compose.yml`. 한 컨테이너에 넷을 몰면 하나가 죽어도 컨테이너는 healthy로 남아 같은 결함이 조용히 재발한다 — supervisord·쉘 래퍼 안을 기각한 이유다(Clarifications 2026-09-04). 뉴스도 GDELT·RSS를 갈랐다: 상태가 서로 다르다(처리한 파일명 오프셋 대 피드별 ETag). **구현 중 함께 고친 것** — `--offset-file`·`--state-dir` 기본값이 상대 경로라 상태가 릴리스 디렉터리 안에 떨어졌다. 배포마다 릴리스가 바뀌므로 그대로 두면 GDELT의 "놓친 폴링 자동 회수"(007 FR-027)가 배포 때마다 끊긴다 → 공유 `./data/collector-state`로 옮겼다. 실키는 pm `shared/.env`에 이미 다 있다(`KIS_APP_KEY`·`KIS_APP_SECRET`·`KOREAEXIM_API_KEY` 실측 2026-09-04) — 목 시세로 우회할 필요가 없다. **2026-09-04 실측 통과** (릴리스 `19e5265b`, 배포 전 기준선 = news 16 · 나머지 0): `ingest.price.kr`·`ingest.price.us` 0 → **888**(24분 창), **2분마다 +48**로 일정 — 폴링 60초와 일치. `ingest.news` 16 → **442**, 15분 폴링 시점에 +147·+139로 뛴다(수집기 로그도 `published=8` GDELT · `published=132` RSS). `ingest.fx` 0 → 1 — 고시가 영업일 11:00 KST 1회뿐이라 증가로 판정하지 않고 `--once`로 발행 경로를 증명했다(`sent ingest.fx <- rate 1359.5`), 데몬은 `다음 수집 2026-09-07T11:00:00+09:00`로 대기 중. ⚠️ `collector-price`가 `KIS 재시도 1/5`를 반복한다 — 초당 거래건수 한도(EGW00201) 백오프다. 발행은 되고 있으나 주기·종목 수 조정 여지가 있다(T054 범위 밖, 007 소관)
  - [x] T054b **소비자** — 전용 서비스 `stream-realtime` 신설 in `docker-compose.yml` · `infra/stream-realtime/{Dockerfile,submit.sh}`. `spark-client`에 얹지 않은 이유: `pipeline-daily.sh`가 배치 드라이버 포트를 7078/7079로 고정하므로 같은 컨테이너에 상시 드라이버를 두면 새벽 배치와 충돌한다 → 7080/7081을 쓴다. `submit.sh`가 PID 1이 되고 마지막 줄 `exec`로 spark-submit JVM에 자리를 넘긴다 — 쉘이 PID 1로 남으면 SIGTERM이 JVM에 닿지 않아 restart 판정이 흐려진다. **이미지를 따로 빌드해야 했다**: `stream_realtime.py`의 `foreachBatch`가 배치를 드라이버로 `collect()`한 뒤 **드라이버 프로세스에서** psycopg·redis를 임포트하는데(지연 임포트라 안 드러난다) Spark 이미지에 둘 다 없다 — pm에서 확인했고(`ModuleNotFoundError` 둘, python 3.10.12) `psycopg[binary]==3.3.4`·`redis==6.4.0` 설치·임포트가 그 이미지에서 되는 것까지 확인했다(2026-09-04). jar는 Kafka 커넥터만 받는다 — 쓰기가 psycopg로 나가 JDBC를 안 쓴다. **2026-09-04 첫 배포에서 죽었고 고쳤다**: 체크포인트를 `hdfs:///`로 적어 `IllegalArgumentException: Uri without authority`로 첫 마이크로배치에서 죽었다. Hadoop이 `fs.defaultFS`로 폴백하는 것은 스킴이 **없을** 때뿐이다 — 스킴이 있고 authority만 빈 URI는 폴백 없이 실패한다. 같은 잡의 YARN 스테이징이 defaultFS로 잘 올라가서 더 헷갈렸다(그건 스킴 없는 경로였다). `hdfs://${HDFS_NAMENODE}/...`로 바꾸고 `submit.sh`에 제출 전 가드를 넣었다(커밋 `0d81152`). 완전 수식 URI로 pm에서 프로브를 돌려 체크포인트 `metadata`·`offsets`·`commits`·`sources` 생성과 `MicroBatchExecution` 시작을 확인했다(소유자 `ubuntu:supergroup` — `HADOOP_USER_NAME` 수정도 함께 검증). 드라이버는 7080에서 뜨고 YARN 앱이 RUNNING까지 갔다. **2026-09-06 pm 실측으로 관통 검증 완료(T054e)** — `docker start` 후 45시간 백로그 123,976행 단일 배치 처리, 5초 트리거 정상 복귀, 체크포인트 재개(`offsets/2` → `commits/3…`), 하류 `ranking:live`·`price:KR:*` 실시간 갱신, 강제 종료 재개 2종(운영자 `docker kill`·자연사 `kill -9`) 모두 유실 0. 상세는 T054e
  - [x] T054c **상주 정책과 배포 경로** — `restart: unless-stopped`를 본체가 아니라 `deploy/compose.pm.yml`에만 뒀다(FR-002): 로컬에는 KIS 앱키가 없어 `collector-price`가 기동을 거부하는데(D0 결정 8) 본체에 restart를 달면 키 없는 개발자의 `data` 프로파일이 무한 재시작 루프가 된다. pm 오버레이가 `STREAM_MASTER: yarn`·`STREAM_CHECKPOINT: hdfs:///checkpoints/stream_realtime`·`STREAM_DRIVER_HOST: ${SPARK_DRIVER_HOST}`도 함께 덮는다. `deploy-pm.sh`는 상시 5종을 **상주 루프**로 옮겼다 — AI_CHANGED에 걸어 두면 `ai/`가 안 바뀐 배포에서 뜨지 않은 상태가 이어지고, 한 번도 뜨지 않은 컨테이너는 restart 정책으로도 살아나지 않는다. `.env.example`에 `STREAM_*`·`PRICE_POLL_INTERVAL` 추가. `.gitignore`에 `data/` 추가(수집기 오프셋·체크포인트가 그 아래 생긴다). **2026-09-06 실측**: 자연사 크래시(호스트 `kill -9 <pid>`)에서 `unless-stopped`가 약 2초 내 자동 재기동(`RestartCount` 0→1, 재시작 루프 없음). 운영자 `docker kill`/`docker stop`은 재기동 안 함 — Docker 설계상 수동 중지 유지이고, 실 운영에서 필요한 경우는 크래시 쪽이라 **현 `restart: unless-stopped` 유지로 확정**. **상주 루프 실측(2026-09-06)**: `stream-realtime`을 `docker stop`으로 내린 뒤 `deploy-pm.sh`를 배포 커밋(`8e5a1b0`)으로 CHANGED 플래그 없이 직접 실행 → 상주 루프의 `docker compose --profile full up -d --build stream-realtime`가 죽은 컨테이너를 `Recreated → Started`로 되살렸다. 재기동 후 `Resuming at batch 96 with committed offsets {price.kr:{0:27000,1:21600,2:16200}...}` = 중지 직전 체크포인트에서 이어받음(0 리셋 없음), `ranking:updated_at` 갱신 재개, `current` 심링크 불변(`8e5a1b0`). 부수 관찰 — 상주 루프의 `--build`는 buildkit 매니페스트 재생성 때문에 수집기 4종·`scheduler`도 매번 재생성한다(상태 파일에서 재개, 무해). core(backend/frontend/nginx)는 CHANGED 플래그가 false라 무변경
  - [x] T054f **pm 선행 조건 3개 — 저장소 밖이라 배포로 반영되지 않는다.** ① `shared/.env`에 `STREAM_DRIVER_PORT=172.26.6.120:7080`·`STREAM_BLOCKMANAGER_PORT=172.26.6.120:7081` 추가. **빠뜨리면 기본값이 `127.0.0.1:7080`(루프백)이라 `--master yarn`에서 pma NodeManager가 드라이버에 붙지 못한다** — 배치가 `SPARK_DRIVER_PORT=172.26.6.120:7078`로 이미 이 형태다(실측 2026-09-04). ② `sudo infra/firewall/docker-postgres-allowlist.sh apply` 재실행(T054d). ③ 없음 — HDFS 권한은 코드로 막았다. 실측에서 `hdfs:///checkpoints`가 없고 HDFS 루트가 `ubuntu:supergroup` drwxr-xr-x인데 컨테이너는 uid 185(`spark`)로 돌아 만들 수 없었다(2026-09-04). 서버 mkdir·chown 대신 `HADOOP_USER_NAME: ubuntu`를 `stream-realtime`에 줘서 해결했다 — HDFS는 OS 계정이 아니라 클라이언트가 알려 준 이름으로 권한을 본다. 그래서 남은 선행 조건은 ①·② 둘뿐이다. **2026-09-06 pm 실측 — 둘 다 충족 확인**: `shared/.env`에 `STREAM_DRIVER_PORT`·`STREAM_BLOCKMANAGER_PORT` 값이 채워져 있고, `DOCKER-USER` 체인에 6포트(7078·7079·7080·7081·9094·5432) × (pma 허용 + deny-by-default) 12규칙이 살아 있다. 이 상태에서 `stream-realtime`이 `--master yarn`으로 정상 기동·재기동됐다(T054e)
  - [ ] T054d **방화벽** — `infra/firewall/docker-postgres-allowlist.sh`의 `PORTS`에 7080·7081을 넣었고, **T063에서 빠져 있던 7078·7079도 함께 넣었다**. 넷 다 컨테이너 안 드라이버를 pma NodeManager가 되찾아오려고 사설 IP로 공개한 것이라 5432·9094와 사정이 같다(ufw로는 표현할 수 없다 — 그 README). **2026-09-04 적용 완료** — DOCKER-USER에 6포트 × (pma 허용 + deny-by-default) 12규칙 확인. **적용하다 더 큰 결함을 찾았다**: `docker-postgres-allowlist.service`의 `ExecStart`가 스크립트를 직접 부르는데 git에 실행 비트가 없어 릴리스에도 없었고, 유닛이 `status=203/EXEC`로 실패하고 있었다 — **규칙이 재부팅 후 복원되지 않아 5432·9094·7078~7081이 사설망에 무제한 열리는 상태였다.** 유닛은 09-03 15:10 이후 한 번도 성공한 적이 없었고, 수동 실행이 되니 겉으로는 멀쩡해 보였다. `git update-index --chmod=+x`로 고쳤다(커밋 `f343165`). 유닛이 실제로 성공하는지는 배포 후 `systemctl restart`로 재확인한다(T054e 스크립트 9단계). **2026-09-06 실측 통과**: 릴리스 `8e5a1b0`의 `infra/firewall/docker-postgres-allowlist.sh`는 `git archive`가 모드를 보존해 `-rwxr-xr-x`로 풀렸고, 유닛 `ExecStart`가 `current` 심링크(→ `8e5a1b0`)를 가리킨다. `sudo systemctl restart docker-postgres-allowlist.service` → exit 0, `Result=success`·`ExecMainStatus=0`·`ActiveState=active`(203/EXEC 없음), journal `Finished ...`. `restart`는 `ExecStop`(`remove` — 12개 `-D`) → `ExecStart`(`apply`)를 돌리고, `apply()`가 `has_rule` 가드로 멱등이라 재적용 뒤 `DOCKER-USER`는 정확히 6포트 × (허용 + deny-by-default) 12규칙, 중복 0. `systemctl is-enabled` → `enabled`(재부팅 시 자동 `apply`)
  - [x] T054e **완료 판정(SC-007)** — 배포 후 실측해야 `[x]`를 찍는다. **생산자**: `kafka-get-offsets.sh`로 `ingest.news`·`ingest.price.kr`·`ingest.price.us`·`ingest.fx` 오프셋을 5분 간격 두 번 재 전부 증가(`order.placed`는 백엔드 발행이라 제외). **`kafka.tools.GetOffsetShell`을 쓰지 않는다** — Kafka 3.9에서 클래스 경로가 바뀌어 오류를 내고 그 오류가 `awk`에 삼켜지면 오프셋 0으로 잘못 읽힌다(2026-09-04 실제 오측정). **소비자**: `stream-realtime` 강제 종료·재시작 전후로 컨슈머 그룹 오프셋이 이어지고 `ranking:live`·`ranking:updated_at` 갱신 재개. 컨테이너가 떴다는 것은 판정 근거가 아니다 — 이번 결함이 정확히 그것이었다. **2026-09-04: 생산자 통과, 소비자 대기.** 판정 창을 두 번 정정했다 — 처음 쓴 "4토픽 전부 5분 안에 증가"는 정상 동작을 실패로 읽을 기준이었다(news 15분 폴링, fx 일 1회). ⚠️ **소비자 기준도 구현과 안 맞는다**: `jobs/stream_realtime.py`가 `kafka.group.id`를 주지 않아 Spark Structured Streaming이 **Kafka 컨슈머 그룹에 오프셋을 커밋하지 않는다**(체크포인트로 관리하고 커밋 안 하는 임시 그룹만 만든다). 그래서 "컨슈머 그룹 오프셋 연속성"은 측정할 수 없고, HDFS 체크포인트의 `offsets/N`·`commits/N` 연속성과 재개 로그로 판정해야 한다. 여기서 두 가지가 더 따라온다 — (a) `FR-006`의 "컨슈머는 처리 완료 후 수동 커밋"이 이 구현과 어긋난다(체크포인트가 그 역할을 한다), (b) **`FR-018`의 Kafka 컨슈머 랙 지표와 대시보드 패널은 T054로도 안 채워진다** — `kafka-exporter`가 커밋된 그룹 오프셋에서 랙을 계산하는데 커밋하는 주체가 없다. T051이 그 빈 패널을 "007 스트림 미실행(T054)"으로 분류했지만 실제 원인은 미실행이 아니다. 실측으로 확정한 뒤 SC-007과 FR-018을 정정한다. **(완료, 2026-09-06 pm 실측 — 릴리스 `8e5a1b0`)** 이 시점 `stream-realtime`은 2026-09-04 측정 세션의 `docker stop` 이후 45시간 `Exited(137)`로 죽어 있었다(OOMKilled=false·RestartCount=0 — 크래시가 아니라 의도적 중지였고 `unless-stopped`가 수동 중지는 되살리지 않는다). **생산자 판정 PASS**: `ingest.price.kr` 26260/21008/15756 → 26280/21024/15768(+48), `ingest.price.us` 23576/15720/23574 → 23594/15732/23592(+48) — 5분 간격 두 번, 둘 다 증가. `ingest.news`는 15분 폴링 주기라 창 안 정지, `ingest.fx`는 일요일이라 오프셋 1 고정 — 둘 다 판정 대상 아님(위 정정된 창). **소비자 판정 PASS**: `docker start` 후 45시간 백로그 123,976행을 batch 3 단일 마이크로배치로 처리(메모리 피크 724 MiB → 630 MiB/1 GiB 안정, OOM 없음), 이후 5초 트리거 정상 복귀. 체크포인트 `offsets/2`(9-04 커밋)에서 이어받아 `commits/3·4·5…`로 전진, `startingOffsets=earliest`는 무시됨(0 리셋 없음). 하류: `ranking:updated_at`이 18분 전 → 수 초 전으로, `price:KR:*` 기준시각 2일 전 → 7초 전으로 복귀, `ranking:live` ZSET 8명 실측 평가자산 갱신. 처리 지연 약 24건(1트리거 미만). **강제 종료 재개 시나리오 2종 실측** — ① `docker kill`(SIGKILL, 운영자 수동): 로그 `Resuming at batch 18 with committed offsets {price.kr:{0:26450,1:21160,2:15870}...}`, 다운타임 누적분 144행을 재기동 첫 배치로 처리 = 유실 0·중복 0(하류 `as_of` PK), 이후 batch 22까지 정상. ② `sudo kill -9 <host-pid>`(자연사 크래시): **`unless-stopped`가 약 2초 내 자동 재기동**, `RestartCount` 0→1, 새 PID로 교체 후 110초 안정(재시작 루프 아님), 체크포인트 `offsets/33` → `offsets/34·35·36·37` 전진, `ranking:updated_at` 재개. **restart 정책 결론**: `docker kill`/`docker stop`은 자동 재기동 안 함(Docker 설계 — 수동 중지 유지), **프로세스 예기치 않은 종료(OOM-killer·크래시·호스트 kill)에는 ~2초 자동 재기동** — 실 운영에서 필요한 경우는 후자이므로 현 `restart: unless-stopped` 유지(별도 태스크 불필요). `docker exec … kill -9 1`은 PID 네임스페이스가 같은 네임스페이스발 SIGKILL로부터 컨테이너 PID 1을 보호해 무효였다(정상 커널 동작 — 호스트발이어야 함). 위 (a)(b) 스펙 정정(SC-007 판정 지점 = HDFS 체크포인트, FR-018 컨슈머 랙 패널의 실제 원인)은 별도 docs 태스크로 남긴다 — 실측으로 확정됐다
- [x] T055 Redis `--maxmemory` 상한을 명시한다 per FR-010 · US4/AC4 (partial) — 지금 command에 `--maxmemory-policy noeviction`과 `--appendonly yes`는 있으나 `--maxmemory` 값이 없다. 상한이 없으면 `noeviction`이 걸릴 지점 자체가 없어 Redis가 호스트 메모리를 다 쓸 때까지 자란다. US4 Independent Test가 "`noeviction` + `maxmemory` 명시 + AOF 켜짐"을 요구한다. (완료, MR !160 — `--maxmemory 384mb`. `mem_limit 512m`보다 낮게 두어 축출 대신 쓰기 거절로 드러나게 했다(fork·단편화 여유 25%). 일회용 컨테이너에서 `CONFIG GET maxmemory` → `402653184`, `maxmemory-policy` → `noeviction` 확인)
- [x] T056 FR-011·SC-004의 LLM 키 이름을 코드 실상에 맞게 정정한다 per FR-011 · SC-004 (contradicts) — spec은 `ANTHROPIC_API_KEY` 기준인데(3곳) 코드와 `.env.example`은 `GMS_KEY`다(007이 GMS 경유 Gemini로 전환, `.env.example` 주석에 "구 ANTHROPIC_API_KEY는 T067로 폐기"). SC-004를 문자 그대로 재면 "키를 가진 컨테이너 수 = 1"이 아니라 **0**이라 실패 상태로 읽힌다. 키 이름에 묶지 말고 "언어 모델 API 키(현재 `GMS_KEY`)"로 적어 원천이 또 바뀌어도 스펙이 깨지지 않게 한다. T026 격리 검증 스크립트도 키 목록을 받게 만든다 (완료, MR !163 — spec의 세 곳(US2 Independent Test·AC3·SC-004)을 "언어 모델 API 키"로 바꾸고 FR-011에 "키 이름은 코드가 정한다 — 2026-09-03 현재 `GMS_KEY`"를 적었다. 이름에 묶지 않았으니 원천이 또 바뀌어도 스펙이 깨지지 않는다. T026 스크립트는 이미 `LLM_KEYS`를 공백 구분 목록으로 받아 순회한다 — 새 키 이름은 그 한 줄에 더하면 된다)
- [ ] T057 pma에 PostgreSQL 백업을 설치한다 per FR-020 (partial) — FR-020은 "pm·pma 각각"을 요구하는데 백업은 pm에만 있다. pma는 1단계에서 `core`만 띄워 scheduler가 없어 `/opt/backup`을 실행할 주체가 없다. T035가 `[x]`로 닫혀 이 남은 일이 완료 항목 본문 안에 숨어 있었다 — 별도 번호로 끌어낸다. pma에 scheduler를 올릴지(T048과 함께), 호스트 cron으로 postgres 컨테이너를 직접 부를지 정한다
- [x] T058 `kafka-init`에 `mem_limit`을 지정한다 per FR-004 (partial) — 서비스 22종 중 유일하게 상한이 없다. 1회용 잡이라 위험은 낮지만 FR-004가 "서비스별 메모리 제한"을 요구하고, 하나만 비어 있으면 다음 사람이 규칙을 규칙으로 읽지 않는다. (완료, MR !160 — `512m`. 누락 서비스 재검사 0개)
- [x] T059 [US5] AC3의 조회 지연 저하를 목표(20%) 안으로 넣거나 목표를 고친다 per FR-022 · US5/AC3 (partial) — 주문 100건 동시에 조회 p95가 95.0 → 445.1ms(+368.5%)다. **원인 하나는 재서 기각했다**: HikariCP 기본값 10을 의심해 유휴 색상만 풀 30으로 올려 A/B를 했으나 저하율이 226%(풀 10) → 238%(풀 30)로 그대로였고, 풀 30인 쪽은 30개 중 8개만 썼다 — 병목은 풀보다 앞이다. 남은 후보는 **호스트 CPU 포화**다(버스트 중 `system_cpu_usage` 0.80~0.82, 4 vCPU 위에 백엔드 2색·PostgreSQL·Redis·관측 스택이 함께 있다). 자원은 고정이므로 남는 길은 ① 주문 경로를 비동기로 바꾼다 — 003 설계 변경이라 008 범위 밖 ② FR-022의 "20%"가 어떤 자원 조건을 전제한 숫자인지 스펙에 적고 이 규모에서의 목표를 다시 정한다. **판정 자체는 확정이다** — 클라이언트를 유휴 서버(pma)에 두고 쟀고, 주문 100건은 `orders` 행 수와 `client_order_id` 100개로 확인했다 (완료, 2026-09-04 — 오너 결정: FR-022에 자원 조건을 적고 그 환경의 기준을 다시 정했다. "조회·주문이 자원을 다투지 않는 환경을 전제한다"를 명시하고, 1차 배치(4 vCPU 한 대 동거)에서는 **p50 유지**를 기준으로 하고 p95 저하는 기록한다. 실측 p50 +5.0%로 새 기준은 통과, p95 +368.5%는 기록. 기각한 가설(커넥션 풀)과 남은 후보(호스트 CPU)도 함께 적어 다음 사람이 같은 A/B를 되풀이하지 않게 했다)
- [ ] T060 [US5] `keyword`가 실데이터 규모가 된 뒤 AC5 인덱스 개선폭을 다시 잰다 per FR-009 · FR-022 · 헌법 V (partial) — 지금 `keyword`가 85행이라 플래너가 trgm 인덱스를 쓸 이유가 없다. 그 결과 유/무 차이(109.9 vs 124.7ms)가 같은 조건 회차 간 차이(70.0ms)보다 작아, 헌법 V가 Elasticsearch를 금지하고 `pg_trgm`으로 대신한 판단을 숫자로 뒷받침하지 못한다. 배치를 기다렸지만 `daily_price` 4,320 · `topic_article` 2,365 · `keyword_daily` 1,480행은 찼는데 `keyword`는 그대로다 — 수집이 키워드까지 닿지 않는다(**007 확인 필요**). 수천 행이 된 뒤 `search_index_ab.py --allow-ddl`을 다시 돌린다
- [x] T061 [US5] FR-021의 p95 목표를 **어디서 재는 값인지** 스펙에 적는다 per FR-021 (partial) — "랭킹 조회 p95 100ms"에 측정 지점이 없다. 같은 순간을 세 곳에서 재면 pm→pm 종단 510.2ms · pma→pm 종단 82.0ms · 백엔드 직접 36.4ms로 6배가 갈리고, 목표를 만족하는지가 지점에 따라 뒤집힌다. 기준점을 적지 않으면 판정이 반복 가능해지지 않는다. 사용자가 겪는 값은 공인망·TLS·nginx를 지난 종단이므로 그쪽을 기준으로 제안한다 (완료, MR !163 — FR-021에 "측정 지점은 종단"을 적고 근거로 세 지점의 실측값(36.4 / 82.0 / 510.2ms)을 남겼다. 함께 적은 것 셋: 부하 클라이언트는 대상 서버가 아닌 다른 호스트에 둔다, 연결은 재사용한다, 분위수는 성공 표본으로 계산하고 성공률을 따로 적는다 — 셋 다 이번 측정에서 판정을 뒤집었던 조건이다)
- [x] T062 `spark-client`의 파이썬을 나머지 스택과 맞춘다 per FR-008 · FR-001 (partial) — `apache/spark:3.5.7-...-ubuntu`가 Python **3.10.12**를 담는데 007 컨테이너 넷(`ai-batch`·`report-generate`·`collector-batch`·`collector-stream`)은 전부 **3.12.14**다. 007이 스택 버전에 맞춰 쓰면 `jobs/`만 깨진다 — 2026-09-03에 `datetime.UTC`(3.11+)로 실제로 깨졌고 지금은 `jobs/etl_news.py`를 `timezone.utc`로 되돌려 막아 둔 상태다. 근본 해결은 이미지 정렬이지만 Spark 3.5 계열 공식 이미지는 Ubuntu 22.04(3.10)뿐이라 Spark 4.x(Ubuntu 24.04, 3.12)로 올려야 한다 — Scala 2.13 전환과 007 잡 재검증이 따라오므로 **발표(D7) 이후에 한다**. 그때까지는 "`jobs/`는 3.10에서도 도는 문법만 쓴다"가 규칙이고 그 사실이 `jobs/etl_news.py` 주석에 있다 **(완료, 2026-09-04 — 오너 결정: 호스트에 python3.10을 깐다)** 이 태스크를 처음 "발표 후"로 미룬 판단이 틀렸다 — T050의 하드 블로커였다. 배치 단계 ②가 stage 1에서 `PYSparkRuntimeError [PYTHON_VERSION_MISMATCH] Python in worker has different version (3, 12) than that in driver 3.10`로 죽는다. 이미지를 올리는 대신 **executor 쪽을 드라이버에 맞췄다**: pm·pma에 deadsnakes PPA로 python3.10(3.10.20) 설치 + `spark.pyspark.python`. 근거를 코드에서 확인했다 — executor 쪽 UDF는 `dedup_key`(urllib.parse)와 인라인 `attribute` 둘뿐이고 `common/urlnorm.py`도 표준 라이브러리만 쓴다. 그래서 맨 python3.10으로 충분하고 추가 패키지가 필요 없다. Spark 4.x로 올리는 근본 정렬은 Scala 2.13 전환과 007 잡 재검증이 따라오므로 D7 이후로 남긴다 — 그때 이 PPA와 `SPARK_EXECUTOR_PYTHON`을 함께 걷어낸다
- [x] T063 [US2] YARN executor가 PostgreSQL에 닿는 길을 정한다 per FR-008 · R7 · 헌법 VI (missing) — **T050의 남은 유일한 막힘이다.** 잡이 실행되고 executor가 pm·pma 양쪽에 뜨는 것까지 확인했는데(2026-09-03), executor는 호스트에서 도니 `PG_DSN`의 Docker 네트워크 이름 `postgres`를 해석하지 못한다(`UnknownHostException: postgres`, 태스크 4회 재시도 후 스테이지 실패). 이것은 R7의 구조적 결과다 — 데이터는 Docker 네트워크 안에 있고 연산은 호스트 YARN에 있다. 후보 셋: ① **postgres를 사설 IP로 공개**하고 ufw로 `172.26.7.47`만 허용 — 최소 변경이고 Kafka는 이미 `0.0.0.0:9092`로 공개돼 있어 선례가 있다. 다만 DB를 사설망에 여는 것이라 **보안 판단이 필요해 오너 확인 대상으로 남긴다** ② executor를 pm에만 배정 — 2노드 분산을 만든 이유가 사라진다(R3와 모순) ③ 잡이 PostgreSQL을 직접 읽지 않고 HDFS Parquet만 다루게 하고 적재는 Docker 네트워크 안의 별도 단계가 한다 — 구조적으로 가장 깨끗하지만 007 잡 재설계다. 결정 전까지 T050은 단계 ①까지만 통과한다 **(완료, 2026-09-04 — 후보 ①로 결정. 그런데 오너가 고른 "ufw로 pma만 허용"은 이 서버에서 성립하지 않았다)** Docker가 공개한 포트로 오는 패킷은 PREROUTING DNAT 뒤 **FORWARD**를 지나가고 ufw 규칙은 **INPUT**에 있다 — pm에서 `DOCKER-USER` 체인이 비어 있고 `/etc/ufw/after.rules`에 ufw-docker 연동도 없음을 확인했다. 즉 ufw 규칙을 넣고 "pma만 허용"이라고 적으면 실제로는 사설망 /20 전체에 열려 있게 된다. 그래서 실제로 막히는 자리인 `DOCKER-USER`에 규칙을 넣었다 — `infra/firewall/docker-postgres-allowlist.sh`(`apply|status|remove`) + systemd oneshot으로 재부팅 지속. **인터페이스로 좁히는 것이 핵심이다**: `--dport`만으로 DROP하면 `backend → postgres` 같은 컨테이너 사이 통신까지 끊긴다(그것도 브리지 사이 FORWARD를 지난다) — `-i ens5`로 밖에서 들어온 것만 거른다. 호스트 자신이 만든 패킷은 FORWARD를 지나지 않아 pm NodeManager는 무영향이다. 실증: 허용 규칙 있을 때 pma 연결 성공 → 규칙을 빼면 TimeoutError → 되넣으면 성공. `spark-client`만 `SPARK_PG_HOST`로 다른 주소를 쓰고 다른 컨테이너 넷은 `postgres` 그대로다(compose는 `${A:-${B}}` 중첩 기본값을 처리하지 못해 글자값으로 적었다). Kafka도 같은 문제라 EXTERNAL 리스너(9094)를 따로 두고 같은 허용 목록에 넣었으며, **기존 9092는 `0.0.0.0` → `127.0.0.1`로 조였다** — 그때까지 사설망 전체에 제한 없이 열려 있었다
