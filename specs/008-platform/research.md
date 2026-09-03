# Research: 008-platform

Phase 0. Technical Context의 항목 대부분은 헌법·`arch/infra.md`·`runbook/sdd-guide.md` 부록 E·오늘 Clarifications로 이미 확정되어 NEEDS CLARIFICATION이 남지 않는다. 아래는 plan 단계에서 실제로 "어떻게 구현할지"를 결정해야 하는 항목만 다룬다.

## R1. Jenkins 파이프라인 구조

- **Decision**: Declarative Pipeline(`Jenkinsfile`, 레포 루트). 스테이지는 폐기된 `.gitlab-ci.yml`과 동일하게 `build → test → lint → verify(core:boot-check) → deploy`. `verify` 스테이지는 `dev` 브랜치에서만 실행(`when { branch 'dev' }`), `deploy`는 `main`에서만 수동 승인(`input` 스텝).
- **2026-09-02 현행**: 앞에 `detect changes`(변경 영역 플래그, `scripts/ci/detect-changes.sh`)가 붙고, `verify` 뒤에 **`deploy pm`**(`dev` && 앱 변경 시 pm 자동 배포)이 추가돼 7스테이지다. 전 스테이지가 built-in 한 워크스페이스에서 돈다(연속 빌드 시 `@2` 분리 방지). 계약은 `contracts/ci-pipeline.md`.
- **Rationale**: 팀이 이미 GitLab CI에서 이 5단계 구조를 검증했다(`runbook/ci-cd-status.md`) — 도구만 바뀌었지 워크플로 자체를 다시 설계할 이유가 없다. Declarative Pipeline은 Scripted보다 Jenkinsfile이 짧고 팀 전원이 읽기 쉽다.
- **Alternatives considered**: Scripted Pipeline — 유연하지만 이 정도 규모(5 스테이지, 조건 분기 2개)에는 과하다. Multibranch Pipeline 자동 감지 — 브랜치별 Jenkinsfile 트리거는 유용하지만 지금은 `dev`/`main` 두 갈래만 다르게 동작하면 되므로 단일 Jenkinsfile의 `when` 조건으로 충분.

## R2. Backend 통합 테스트 전략

- **Decision**: Testcontainers(PostgreSQL 16, Redis 7 공식 이미지)로 Jenkins 에이전트 안에서 실제 컨테이너를 띄워 통합 테스트를 돈다. Docker-in-Docker(에이전트에 Docker 소켓 마운트) 필요.
- **Rationale**: 헌법 IX가 "돈 경로 테스트는 구현보다 먼저" + 실제 목표는 "실제 PostgreSQL·Redis 컨테이너" — Testcontainers는 JVM 테스트 안에서 컨테이너 생명주기를 관리해 Jenkins 파이프라인에 별도 compose 기동 스텝을 추가하지 않아도 된다.
- **Alternatives considered**: `docker compose --profile core up`을 테스트 전 별도 스텝으로 띄우고 고정 포트로 접속 — 파이프라인 스텝이 늘고 포트 충돌·정리(teardown) 책임이 CI 스크립트로 넘어간다. Testcontainers는 JUnit 생명주기에 정리를 맡길 수 있어 더 단순하다(헌법 V — 단순성).

## R3. HDFS + YARN 설치 방식 — 네이티브 vs 컨테이너 (2026-08-31 재결정)

- **Decision**: **네이티브 설치**(Apache "Cluster Setup" 가이드), 컨테이너 아님. `pm`(서버 A) = NameNode + ResourceManager + DataNode1/NodeManager1(마스터+로컬 워커), `pma`(서버 B) = DataNode2 + NodeManager2(두 번째 워커, YARN 자원 캡).
- **이전 결정 폐기**: 2026-08-28에는 `apache/hadoop:3.4.3` 컨테이너로 `docker-compose.yml` 안에서 4개 서비스(namenode/datanode/resourcemanager/nodemanager)를 띄우기로 했었다. EC2 2대가 실제로 도착(2026-08-31)한 뒤 "두 서버에 걸친 진짜 분산 클러스터"를 원하는 것으로 방향이 바뀌면서 이 결정은 무효가 됐다.
- **Rationale**: Docker Compose는 기본적으로 한 호스트 전제라 두 EC2에 걸친 분산을 컨테이너로 하려면 `network_mode: host`나 Docker Swarm 같은 별도 멀티호스트 네트워킹이 필요하다. 처음 해보는 Hadoop 멀티노드 설정에 컨테이너 멀티호스트 네트워킹까지 동시에 얹는 리스크를 피하고자 네이티브를 택했다 — Hadoop 멀티노드는 원래 네이티브가 표준 경로라 공식 문서 그대로 따라갈 수 있다.
- **트레이드오프**: 실질 이득(복제·용량)은 데이터량이 작아 거의 없다. 목적은 "필요해서"가 아니라 물리적으로 분리된 두 서버가 네트워크로 통신하는 분산 처리 구조를 실제로 다뤄보고 문서화하는 것. `pma`는 YARN 자원 캡으로 Blue-Green 데모 안정성을 지킨다. 상세는 `adr/0001-server-topology.md`.
- **Alternatives considered**: 컨테이너 + `network_mode: host` — 컨테이너의 이점(이미지 버전 고정)은 유지하면서 분산도 가능한 절충안이었으나, 로컬 개발용 `docker-compose.yml`과 서버용 설정을 분리해야 하는 추가 복잡도 대비 이득이 크지 않다고 판단해 보류. Docker Swarm — 오버레이 네트워크로 정석대로 되지만 이거 하나 때문에 Swarm 개념을 새로 들여오는 게 배보다 배꼽이 크다. 컨테이너 1대(기존 R3, 2026-08-28) — 분산 자체가 없어져 이번 목표(2노드 분산 경험)를 못 채운다.

## R4. Jenkins 에이전트 실행 위치

- **Decision**: Jenkins 컨트롤러는 **`pm`(서버 A)에서 실행**한다(EC2 도착 즉시 확정, 2026-08-31). 컨트롤러 내장 노드(`built-in`)를 그대로 실행 노드로 쓴다 — 별도 에이전트 노드 추가 안 함.
- **Rationale**: GitLab CI 때 인프라 담당 PC에 임시로 Docker 컨테이너로 Jenkins를 띄워 Docker 소켓 마운트 + `docker`/`docker compose` CLI 설치까지 검증한 구성(`runbook/ci-cd-status.md`, 2026-08-29)을 그대로 `pm`으로 옮긴다 — 로컬 PC 의존을 없애는 게 원래 목적이었던 이전이라, EC2가 왔으니 그대로 실행한다.
- **진행 상태**: **완료(2026-09-01)** — `pm`의 `infra/jenkins/compose.yml` 컨테이너로 운영 중. GitLab Multibranch Pipeline `penguinmilk` 연결, `dev` 빌드 #60(2026-09-02) 전 스테이지 SUCCESS로 확인. 로컬 PC 의존은 끝났다(tasks.md T008·T009).
- **Alternatives considered**: 별도 에이전트 노드 추가 — 지금 규모(파이프라인 1개, 담당자 1인)에는 과하다. 컨트롤러가 직접 도는 것으로 충분.

## R5. Kafka · Spark 이미지 정확한 패치 버전 (analyze 후속 조치, C3)

- **Decision**: Kafka = `apache/kafka:3.9.2`, Spark = `apache/spark:3.5.7-scala2.12-java17-python3-r-ubuntu`.
- **Rationale**: 이미 합의된 메이저 라인(Kafka 3.x KRaft, Spark 3.5)을 유지하면서 2026-08-28 기준 각 라인의 최신 패치를 골랐다. Kafka 3.9는 3.x 라인의 마지막이자 가장 성숙한 버전(ZK 마이그레이션 기능까지 포함하지만 우리는 KRaft 전용으로만 씀). Kafka 4.x·Spark 4.x로의 메이저 업그레이드는 호환성 재검증이 필요한 별도 결정이라 이번 patch-pin 범위에 넣지 않았다.
- **Alternatives considered**: Kafka/Spark 4.x 최신 메이저로 바로 감 — 성능·기능상 이점이 있을 수 있으나 스펙(FR-006 "Kafka(KRaft, ZooKeeper 없음)")·plan.md Technical Context가 이미 3.x/3.5 기준으로 서술돼 있어, 메이저 업그레이드는 별도 clarify·plan 갱신이 필요한 스코프 확장으로 보고 보류.

## R6. PostgreSQL 스키마 적용 메커니즘 (analyze 후속 조치, C2)

- **Decision**: Flyway 도입. `backend`에 `flyway-core`·`flyway-database-postgresql` 의존성을 추가하고, 이미 작성된 `specs/001-foundation/schema.sql`을 `backend/src/main/resources/db/migration/V1__init.sql`로 이관해 앱 기동 시 자동 적용한다.
- **Rationale**: `specs/001-foundation/schema.sql`에 FR-009가 요구하는 인덱스 12개(`pg_trgm` 포함)가 이미 전부 구현돼 있었지만, 이를 실제 컨테이너의 PostgreSQL에 적용하는 메커니즘이 008에 없었다(analyze finding C2). Flyway는 버전드 마이그레이션이라 FR-015(DB 마이그레이션 앞뒤 호환, 컬럼 삭제 2단계)와 자연스럽게 맞물리고, `backend-blue`/`backend-green` 중 먼저 뜨는 쪽이 마이그레이션을 실행하는 표준 패턴을 그대로 쓸 수 있다.
- **Alternatives considered**: `postgres` 컨테이너의 `docker-entrypoint-initdb.d`에 `schema.sql`을 볼륨 마운트 — 별도 의존성 없이 바로 되지만, 컨테이너 최초 생성 시 1회만 실행돼 이후 스키마 변경(FR-015가 예정하는 컬럼 삭제 2단계 배포 등)을 반영할 수 없다. Liquibase — Flyway와 기능상 대동소이하나 XML/YAML 위주라 SQL 그대로 재사용하려는 이번 케이스엔 Flyway가 더 직접적이다.

## R7. Spark 실행 모드 — YARN vs Standalone (2026-08-31)

- **Decision**: **YARN 모드**(`spark-submit --master yarn`). `spark-master`·`spark-worker`·`spark-stream` 3개 컨테이너를 **`spark-client` 1개**로 대체 — Spark 클라이언트 라이브러리 + `pm`의 Hadoop 설정(`core-site.xml`·`hdfs-site.xml`·`yarn-site.xml`)을 마운트한 가벼운 컨테이너 하나만 두고, 실제 연산 자원은 네이티브 YARN(`pm`+`pma`)이 배정한다.
- **왜 재검토했나**: 기존 설계(`spark-master`/`spark-worker`)는 Spark Standalone 모드 — Spark가 자기 자신의 클러스터 매니저를 쓴다는 뜻이다. 그런데 R3에서 `pm`+`pma`에 네이티브 YARN을 따로 만든 이유가 "Spark 작업을 두 서버에 분산 실행"이었다 — Standalone으로 두면 Spark가 YARN의 존재 자체를 모르니, 방금 만든 YARN 클러스터(특히 `pma` 워커)가 한 번도 안 쓰이는 모순이 생긴다.
- **Rationale**: YARN 모드는 Spark 애플리케이션(드라이버)이 `pm`의 ResourceManager에 작업을 제출하면, ResourceManager가 `pm`·`pma` NodeManager 양쪽에 실행기(executor)를 배정한다 — R3에서 의도한 "두 서버가 실제로 나눠 계산"이 이 경로로만 실현된다. 부수 효과로 컨테이너 자원 예산도 줄었다(`spark-master` 512M + `spark-worker` 2G×1~2 + `spark-stream` 1G → `spark-client` 1G, 실제 연산 자원은 YARN 쪽에서 이미 배정하므로 컨테이너 쪽엔 거의 필요 없음).
- **체크포인트 위치도 변경**: `spark-stream`(Structured Streaming)의 체크포인트를 기존엔 Docker 볼륨(`streamckpt`)에 뒀는데, 이제 실제 HDFS가 있으니 **HDFS 경로**(`hdfs://172.26.6.120:8020/checkpoints/stream`)에 두는 게 더 자연스럽다 — 컨테이너 재생성과 무관하게 살아남고, Spark Structured Streaming의 정석적인 체크포인트 저장 위치이기도 하다.
- **Alternatives considered**: Standalone 유지 — 네이티브 YARN을 만든 이유 자체가 없어짐(R3와 정면 모순). Standalone + YARN 둘 다 유지 — 관리 부담만 늘고 실제로 쓸 이유가 없다(단순성, 헌법 V).

## R8. pma 배포 전송 방식 — git archive vs 레포 클론 (2026-09-02)

- **Decision**: `pma`에는 레포를 두지 않는다. Jenkins가 검증한 커밋을 `git archive <sha> | ssh pma "tar -x -C releases/<sha>"`로 스트리밍하고 `.release-complete` 마커를 남긴 뒤 `deploy/deploy-pma.sh`를 원격 실행한다. `pm`도 같은 릴리스 디렉터리 구조(`releases/<sha>` + `current` 심링크 + `shared/.env` 심링크)를 쓴다.
- **Rationale**: 배포물과 검증된 커밋이 어긋날 수 없다 — pma에서 `git pull`을 하면 검증 안 된 최신 커밋이 배포될 수 있고, GitLab 자격증명도 pma에 둬야 한다. 릴리스가 SHA로 갈리므로 재전송은 멱등이고 롤백은 `current`를 이전 SHA로 돌리는 것으로 끝난다.
- **Alternatives considered**: 레포 클론 + `git checkout <sha>`(ADR 2026-08-30 원안) — pma에 GitLab 토큰이 필요하고 작업 트리 오염 가능. Docker 이미지 레지스트리 push/pull — 레지스트리 운영이 추가되고 nginx 설정·compose 파일도 어차피 전송해야 해 이점이 적다.

## R9. pma 실시간 경로 — Spark 실행 모드 (2026-09-02)

- **Decision**: `pma` 최종 단계의 `stream-realtime`은 pma의 `spark-client`에서 **`spark-submit --master local[*]`**로 돈다. Kafka B·collector-stream 경량도 pma 로컬. pm의 YARN에는 제출하지 않는다. 1단계(D5)는 이 셋을 두지 않고 `core`만이다.
- **왜 재검토했나**: ADR 2026-08-31 원문은 "pma에서 collector-stream 경량 → Structured Streaming → Redis B"였는데, R7로 Spark가 YARN 전용이 되면서 pma의 스트림도 pm ResourceManager에 제출하게 됐다 — 발표 중 pma의 랭킹 갱신이 pm 생존에 걸리는 모순이었다.
- **Rationale**: 데이터량(시세 약 2만 행, 종목 48개)에 분산은 필요 없다. `local[*]`는 같은 `stream_realtime.py`를 마스터 URL만 바꿔 돌릴 수 있어 007 코드 변경이 거의 없다. 체크포인트는 pma 로컬 볼륨(HDFS는 pm 것). 메모리는 core 3G + Kafka 1G + spark 1G + NodeManager 캡 2G ≈ 7G로 15G 안.
- **Alternatives considered**: core only가 최종 — 현재가가 영구히 목값이라 "실시간 모의투자"라는 1차 정의(`spec/plan.md §7`)와 어긋난다. pm YARN 제출 유지 — 위 모순. pm의 스트림이 pma Redis에 직접 쓰기 — 서버 간 실시간 공유 금지(ADR) 위반.

## R10. 관측 위치 (2026-09-02)

- **Decision**: Prometheus·Grafana는 `pm`에만(`full`). pma 백엔드는 pm Prometheus가 사설망(172.26.x)으로 원격 scrape. 배치·수집 컨테이너는 Pushgateway(`PUSHGATEWAY_URL`).
- **Rationale**: 대시보드 4장 중 시스템·파이프라인·데이터 품질 3장이 pm 데이터다. pma에 관측을 두면 파이프라인 지표를 거꾸로 원격 수집해야 한다. ufw는 이미 상호 허용. 서비스·통화 대시보드만 서버 라벨로 pm/pma를 구분한다.
- **pma 노출 방식 확정(T033)**: nginx에 정확 일치 `location = /prometheus`를 두고 `allow <pm 사설 IP>; deny all;`로 pm만 통과시킨다. 포트 바인딩을 사설 IP로 바꾸는 안은 컨테이너 재생성이 필요해 활성 백엔드를 건드리므로 기각했다. scrape 대상이 도메인이 아니라 사설 IP라 인증서 CN이 맞지 않아 `insecure_skip_verify`를 쓴다 — 공인 도메인으로 긁으면 pm의 출발지가 공인 IP가 되어 allow 목록이 무의미해진다.
- **exporter 3종 + Pushgateway + node-exporter를 넣은 이유**: FR-018이 요구하는 "PostgreSQL 슬로우 쿼리", "Redis 메모리·히트율·ZSET 크기", "Kafka 컨슈머 랙"은 백엔드 지표로 나오지 않는다 — `hikaricp_*`는 커넥션 풀만, `lettuce_command_*`는 클라이언트 지연만 보여준다. FR-019 시스템 대시보드의 "CPU·메모리·디스크"도 호스트 지표라 JVM 지표로 대체할 수 없고, 특히 디스크는 볼 수단이 아예 없었다(HDFS raw와 Docker 이미지가 함께 먹는 값 — 배치 실패의 첫 원인이 대개 여기다). 단명 배치·수집 잡은 scrape 자체가 불가능해 Pushgateway가 유일한 경로다.
- **p95를 측정할 수 없던 문제(T033에서 발견)**: 백엔드 `/prometheus` 136종을 조사해보니 `http_server_requests`에 `_count`·`_sum`·`_max`만 있고 히스토그램 버킷이 없었다. FR-021·SC-005의 성능 목표가 전부 p95 기준이라 이 상태로는 US5를 측정할 방법이 없었다. `management.metrics.distribution.percentiles-histogram` + SLO 버킷(100ms·200ms·300ms·500ms·1s)으로 켰다 — 버킷은 시계열을 늘리므로 FR-021이 재는 구간에만 두고 관측 범위를 5ms~5s로 좁혔다.

## R11. 새벽 배치 스케줄러 — 컨테이너 vs 호스트 crontab (2026-09-03)

- **Decision**: **compose `scheduler` 서비스**(cron 컨테이너). `infra/scheduler/`에 Dockerfile
  (docker CLI + busybox crond + tzdata)·crontab(05:30 KST)·`pipeline-daily.sh`를 두고,
  잡은 직접 실행하지 않고 Docker 소켓으로 `docker exec`한다(`arch/infra.md §1`이 지정한 방식).
- **호스트 crontab 기각**: `/usr/local/bin/pipeline-daily.sh` + 호스트 cron이 더 빠르지만,
  스크립트가 레포 밖에 남아 Jenkins 배포에 포함되지 않는다(plan Structure Decision — 실행 자원은
  `infra/`·`deploy/`에 둔다). FR-001·data-model이 `scheduler`를 컨테이너로 명시한 것과도 어긋난다.
  컨테이너로 두면 배포·리뷰·롤백이 코드와 같은 경로를 탄다.
- **왜 파이썬·Spark 런타임을 품지 않는가**: 007의 의존성을 두 곳에서 관리하게 되고 이미지가 수 GB로
  불어난다. 소켓으로 이미 떠 있는 컨테이너를 부르면 실행 환경이 한 벌로 유지되고 스케줄러는 256MB다.
- **`docker compose exec`가 아니라 `docker exec`**: compose는 파일 경로와 프로젝트명이 맞아떨어져야
  하는데, 릴리스 디렉터리가 커밋 SHA로 갈려 스케줄러 안에서 그 경로를 알 수 없다.
  `<project>-<service>-1` 규칙으로 부르면 소켓 하나만 있으면 된다.
- **FR-012 여섯 잡 중 둘은 넣지 않았다**: `quality-qa`는 `ai/batch/run.py`가 파티션마다 이미 부르고
  (FR-012 "매 배치 후" 충족), `t1-scoring`은 백엔드 `T1ScoringTrigger`가 폴링한다 — 채점 조건이
  "T+1 일봉이 들어왔는가"라 정각 cron이 아닌 폴링을 택했다고 코드가 밝힌다. cron으로 또 부르면
  중복 채점 위험이 있다.

## R12. 배포 스크립트의 서비스 존재 검사 (2026-09-03, 사고 후 정정)

- **문제**: `docker compose config --services | grep -qx "$svc"`가 `set -o pipefail` 아래에서
  **확률적으로 거짓**이 됐다. `grep -q`가 첫 매치에서 즉시 끝나며 파이프를 닫으면 왼쪽
  `docker compose`가 SIGPIPE로 죽고, `pipefail`이 그 실패를 파이프라인 결과로 올린다.
  pm에서 같은 조건을 8회 돌려 `pushgateway` 3회·`scheduler` 1회 실패를 재현했다.
- **드러난 증상**: MR !143 머지 후 첫 배포에서 `redis-exporter`가 오류 없이 누락됐다.
- **더 위험했던 곳**: `is_running()`도 같은 패턴이었다. 이쪽이 거짓이 되면 이미 떠 있는 스택을
  최초 기동으로 오인해 `bootstrapped=true`가 되고, `BACKEND_CHANGED` 분기를 건너뛰어
  **새 백엔드 코드가 배포되지 않은 채 빌드가 성공으로 끝난다.**
- **Decision**: 목록을 변수에 담고 파이프 없이 heredoc으로 읽는 `has_line()` 헬퍼로 교체.
  `printf | grep -q`도 파이프가 남아 원리상 같은 경합이 있어 택하지 않았다. `-F`·`-x`로 서비스
  이름의 부분 일치 사고도 막는다. 부수 효과로 `docker compose config` 호출이 배포당 6회에서
  2회로 줄었다.
- **검증**: pm 실제 배포 환경에서 9개 검사 × 20회 = 180회 전부 결정적으로 통과.

## 해결됨 (참고용 — 상세는 spec.md·tasks.md)

**서버 배치·배포 경로 확정 2026-09-02** (spec.md Clarifications, FR-024·FR-025, `adr/0001` 개정):
- pma 프로파일 단계적(1단계 core → 최종 core + Kafka B + collector 경량 + `local[*]` 스트림) — R9
- `order.placed` 컨슈머 1차 폐기 — FR-001·infra §1·§3·data-model에서 제거
- pm→pma 스냅샷: 발표 전 수동 1회 필수, 자동 선택, 파이프라인 테이블만 — FR-020
- 관측은 pm 통합, pma 원격 scrape — R10, FR-018
- 첫 pma 배포는 dev→main 머지 후 Jenkins 승인으로만 — FR-025
- Jenkins pm 이전 완료 확인(R4), 전송 방식 git archive(R8)


**Clarifications 2026-08-28** (spec.md):
- HDFS+YARN 포함 확정
- CI 실행 환경 GitLab CI → Jenkins
- 랭킹 ZSET 갱신 주기 5초 마이크로배치

**Analyze 후속 조치 2026-08-28** (tasks.md, 이후 2026-08-31 재번호됨 — 옛 T번호는 무시):
- C1: 태스크 상호 참조 오류 수정
- C2: PostgreSQL 스키마 적용 메커니즘 = Flyway (R6) — 이후 001-foundation 팀원이 실제 구현
- C3: Kafka·Spark 이미지 정확한 패치 버전 고정 (R5). Hadoop 이미지 결정(옛 R3)은 2026-08-31 네이티브 결정으로 대체됨
- C4: data/full 프로파일 신규 서비스에 `arch/infra.md §2` 메모리 가이드 반영
- C5·C6·C7: 007/001/006 애플리케이션 코드 경계로 남겨두고 008 tasks.md에는 스코프 노트만 남김(신규 태스크 추가 안 함)

**서버 토폴로지 확정 2026-08-31** (spec.md·plan.md·data-model.md·research.md·tasks.md·contracts/):
- 서버 실명 확정: 서버 A = `pm`, 서버 B = `pma`(Jenkins는 `pm`)
- HDFS+YARN: 컨테이너(옛 R3) 폐기 → **네이티브 2노드 분산**(`pm`+`pma`, `pma`는 YARN 자원 캡) 확정 — 근거는 `adr/0001-server-topology.md`
- 네이티브 클러스터 실제 구축·검증 완료(T018~T021) — 상세 절차는 Cushion `runbook/hadoop-native-cluster-setup.md`
- Spark 실행 모드: Standalone(`spark-master`/`spark-worker`) 폐기 → **YARN 모드**(`spark-client` 1개) 확정(R7) — 안 그러면 네이티브 YARN이 안 쓰임
