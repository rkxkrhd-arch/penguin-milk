# Feature Specification: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Feature Branch**: `008-platform`
(스펙 디렉터리 이름. 작업 브랜치는 `gitlab-convention`의 `<type>-<jira>-<desc>` 형식을 따른다)

**Created**: 2026-08-26

**Status**: Active — 구현 진행 중 (2026-09-02, 서버 배치 확정)

**Input**: User description: "003-trading … 008까지 순서대로" — 런북 `runbook/sdd-guide.md` **부록 B의 008-platform 프롬프트**를 기능 설명으로 삼았다.
참고 문서: `arch/infra.md` 전체, `spec/features.md NF`, `arch/architecture.md §4·§5`, `runbook/sdd-guide.md §6·§9-3`, `constitution.md IV·V·VI·IX·추가 제약`.

**사용자** — 이 스펙의 사용자는 팀원이다: 프론트/백엔드 개발자, 데이터 개발자, 인프라 담당, 그리고 발표·시연자. 이 스펙에서는 **기술 선택 자체가 요구사항**이다(`arch/infra.md`와 헌법 V가 지정) — 다른 스펙과 달리 구성요소 이름을 그대로 쓴다.

## Clarifications

### Session 2026-08-28

- Q: 프론트엔드 프레임워크·스타일링 스택은 무엇으로 확정하나? → A: **Next.js + React + Tailwind CSS** (오너 확정. `runbook/sdd-guide.md 부록 E`의 `React 18 / Vite`를 대체한다)
- Q: HDFS + YARN을 이번 1차 MVP의 필수 트랙 요구사항으로 포함할까요? (FR-007) → A: **포함한다** — HDFS+YARN 그대로 유지(舊 D0 결정 7 확정, `namenode`·`datanode`·`resourcemanager`·`nodemanager` 4개 컨테이너 유지)
- Q: GitLab CI 폐기·Jenkins 전환 결정을 스펙의 CI/CD 기술 가정에 반영할까요? → A: **반영한다** — Assumptions의 CI 실행 환경을 GitLab CI → Jenkins로 교체(2026-08-28). 잡 정의는 여전히 plan 단계에서 확정
- Q: 랭킹 ZSET(총 평가자산) 갱신은 틱마다 즉시 반영할까요, 일정 주기로 모아서 갱신할까요? → A: **N초 간격 마이크로배치, 5초** — Spark Structured Streaming 트리거 5초로 확정. "스트림 지연 30초 이내" 목표에 여유를 둔다

### Session 2026-08-31

- Q: EC2 2대가 도착했다 — 서버 실명과 HDFS+YARN 배치를 어떻게 확정할까요? → A: **서버 실명 = `pm`(서버 A, 스테이징·Jenkins) / `pma`(서버 B, 발표·실서버). HDFS+YARN은 컨테이너(舊 D0 결정 7/2026-08-28 결정)가 아니라 `pm`+`pma` 네이티브 2노드 분산으로 재확정** — `pma`는 YARN 자원 캡(리소스 제한 워커)으로 참여해 Blue-Green 데모 안정성을 지킨다. 실질적 성능·용량 이득은 적으나, 물리적으로 분리된 두 서버가 네트워크로 통신하는 분산 구조를 의도적으로 설계·문서화하는 것이 목적이다. 근거는 `adr/0001-server-topology.md`. **네이티브 클러스터는 실제로 구축·검증 완료**(`hdfs dfsadmin -report`에 `Live datanodes (2)`, `yarn node -list`에 `Total Nodes:2` 확인) — 절차는 `runbook/hadoop-native-cluster-setup.md`.
- Q: Spark를 이 네이티브 YARN 클러스터에서 실제로 쓰려면 어떻게 배치해야 할까요? → A: **Spark를 YARN 모드로 확정** — `spark-master`/`spark-worker`(Standalone)를 없애고 `spark-client` 컨테이너 1개로 대체, `spark-submit --master yarn`으로 제출한다. Standalone으로 두면 방금 만든 YARN 클러스터(특히 `pma` 워커)가 전혀 안 쓰이는 모순이 있어 정정했다. Structured Streaming 체크포인트도 Docker 볼륨(`streamckpt`) 대신 HDFS 경로를 쓴다. 근거는 `research.md` R7.

### Session 2026-09-02

문서(ADR·infra)·코드(compose 오버레이·Jenkinsfile)·서버 실상(pm·pma SSH 스냅샷)을 대조한 정합성 감사에서 드러난 충돌 5개를 오너가 확정했다. 근거·트레이드오프는 `adr/0001-server-topology.md` 2026-09-02 개정.

- Q: `pma`의 최종 프로파일은 무엇인가? ADR은 "full에 준함(오프라인 배치 제외)", 코드는 "core only"였다. → A: **단계적.** **1단계(D5까지) = `core`만.** **최종(D7 전) = `core` + `kafka`(Kafka B) + `collector-stream` 경량 + `stream-realtime`을 pma의 `spark-client`에서 `--master local[*]`로 실행(YARN 비의존).** 1단계에서 pma의 현재가는 SeedRunner 목값이고 랭킹은 004 백엔드 트리거(가입·체결·매시 스냅샷·자가 복구)로 갱신된다 — "실시간 시세"가 아니라 "실시간 체결·랭킹" 데모임을 발표에서 숨기지 않는다. pma의 스트림을 pm YARN에 제출하는 안은 기각(발표 시 pma가 pm에 의존하면 환경 쌍 원칙이 깨진다). 근거 `research.md` R9. **(2026-09-04 개정: 여기 적힌 `collector-stream` 경량은 `collector-price`·`collector-fx` 두 서비스로 갈렸다(pm은 뉴스 2종까지 넷). 단계 구분과 `local[*]` 결정은 그대로다 — FR-024 참조.)**
- Q: `order.placed` 이벤트 컨슈머(`consumer` 서비스)는 누가 만드나? 003은 "004 소관", 004 문서에는 없고 004는 체결 직후 동기 갱신으로 구현됐다. → A: **1차에서 삭제.** `order.placed`는 백엔드가 발행만 하고 2차 대비 감사 로그로 남긴다. FR-001의 서비스 목록에서 `consumer`를 뺀다(헌법 V).
- Q: ADR의 "pm → pma 매일 09:00 pg_dump 동기화"는 필수인가? → A: **발표 전 수동 1회는 필수, 매일 자동은 선택.** 덤프 대상은 **파이프라인 산출 테이블만**(`topic`·`topic_article`·`keyword*`·`financial_*`·`daily_price`·`market_calendar`·매크로). **사용자·주문·지갑·랭킹 스냅샷 테이블은 절대 포함하지 않는다** — pma의 계정·거래 데이터가 원본이다. FR-020에 반영.
- Q: Prometheus·Grafana(`full`)는 어디에 두나? US4는 "full = 발표", c1 자료는 "전부 pm"이었다. → A: **`pm`에 하나로 통합.** pma 백엔드 지표는 pm Prometheus가 사설망으로 원격 scrape한다. 대시보드 4장 중 3장이 pm 데이터다. FR-018·US4에 반영.
- Q: `main` 브랜치에 Jenkinsfile이 없어(마지막 main 머지 08-28, Jenkinsfile은 08-30 추가) Jenkins가 main 잡을 만들지 못한다. pma 첫 배포를 어떻게 시작하나? → A: **수동 부트스트랩 없이 dev→main 머지 후 Jenkins 승인 버튼으로만 배포한다.** main 3회(D1·D5·D7) 원칙의 1회를 여기에 쓴다.

### Session 2026-09-04

T050(새벽 배치 체인)이 단계 ②에서 멈춘 원인을 좇다 드러난 것을 오너가 확정했다: 파이프라인의 **생산자·소비자 양쪽에 실행 주체가 없다**. `collector-stream`은 `tail -f /dev/null`로 떠 있는 유휴 컨테이너였고(내부 프로세스 0개), `jobs/stream_realtime.py`를 띄우는 곳은 compose에도 crontab에도 없었다. T054가 이 둘을 함께 정한다.

- Q: 상시 잡 `stream_realtime.py`를 실제로 띄우고 살려 두는 주체는 무엇인가? → A: **compose 전용 서비스 `stream-realtime` 신설.** `spark-client`와 같은 Spark 이미지에 `command`를 `spark-submit ... jobs/stream_realtime.py`로 두고 `restart: unless-stopped`로 Docker가 감독한다. 드라이버 포트는 배치와 겹치지 않는 별 쌍(7080/7081)을 쓴다 — `pipeline-daily.sh`가 배치 드라이버를 7078/7079로 고정하므로 같은 컨테이너에 상시 드라이버를 함께 두면 새벽 배치와 충돌한다. cron은 상시 잡을 표현할 수 없어 `scheduler` 워치독 안은 기각(죽고 1분 뒤 살아나면 SC-007 판정이 흐려진다), 호스트 systemd 안도 기각(FR-001의 compose 단일 기동과 어긋난다).
- Q: 생산자 쪽 — `collector-stream`의 상시 데몬 4개(`news_gdelt`·`news_rss`·`price_kis`·`fx_koreaexim`)를 무엇이 띄우고 감독하는가? → A: **수집기별 compose 서비스로 분리한다.** `collector-news-gdelt`·`collector-news-rss`·`collector-price`(KIS)·`collector-fx`(수출입은행) 네 서비스가 각각 단일 프로세스를 `command`로 띄우고 `restart: unless-stopped`·개별 `mem_limit`을 갖는다. `collector-stream`이라는 이름은 없어진다. 이유는 이번에 겪은 결함이 "컨테이너는 healthy인데 안에서 아무 프로세스도 안 돈다"였다는 것이다 — 감독 단위를 데몬별로 갈라야 하나가 죽었을 때 `docker ps`·compose 상태·로그·재시작이 그 하나에 걸린다. 한 컨테이너에 supervisord나 쉘 래퍼를 두는 안은 상태가 밖에서 안 보여 같은 결함이 재발할 수 있어 기각. 뉴스도 GDELT·RSS를 갈랐다 — 상태 파일이 서로 다르고(처리 파일명 오프셋 대 피드별 ETag) 한 서비스로 묶으면 뉴스 쪽에만 상자가 하나 남기 때문이다(구현 시 확인, 2026-09-04). 뉴스 15분 폴링을 `scheduler` cron으로 옮기는 안도 기각(GDELT는 마지막 처리 파일명을 오프셋으로 이어 읽는 상주 데몬이다).
- Q: 상시 수집기·상시 스트림을 로컬 `data` 프로파일에서도 기본으로 상주시키는가? → A: **아니다 — 상주는 서버 오버레이에서만 켠다.** `docker-compose.yml` 본체에는 서비스 정의만 두고 `restart: unless-stopped`는 `deploy/compose.pm.yml`·`deploy/compose.pma.yml`에서만 붙인다. 로컬 `data`에서는 프로세스가 죽으면 그대로 두고, 개발자는 컨테이너 안에서 `python -m collector.<모듈> --once`로 필요한 것만 돌린다. 이유는 `price_kis`가 앱키 없이는 기동을 거부하기 때문이다(D0 결정 8) — 키 없는 로컬에 상주 정책을 붙이면 무한 재시작 루프가 되어 "data 프로파일이 깨졌다"로 읽힌다. 실키는 `pm`의 `shared/.env`에만 있다. 새 프로파일 `stream` 신설(프로파일 3종 유지가 낫다)과 목 시세 자동 폴백(007 코드·D0 결정 8 재검토가 필요하다)은 기각.
- Q: 실행 주체가 실제로 붙었다는 것을 무엇으로 통과 판정하는가? → A: **생산자·소비자를 따로 센다.** 생산자 = **원천 주기보다 긴 창**에서 오프셋 증가를 본다 — 시세 2토픽은 5분(폴링 60초), `ingest.news`는 20분 이상(GDELT·RSS 폴링 15분). `ingest.fx`는 매 영업일 11:00 KST 1회 발행이라 증가로 판정할 수 없어 대기 상태 확인 + `--once` 발행으로 대신한다. 처음엔 "4토픽 전부 5분 안에 증가"로 적었는데 실측에서 news가 15분 주기라 3분 창에서 늘지 않았다 — 정상 동작을 실패로 읽을 기준이었다(2026-09-04 정정). 소비자 = `stream-realtime`을 강제 종료·재시작한 전후로 컨슈머 그룹 오프셋이 이어지고 `ranking:live`·`ranking:updated_at` 갱신이 재개. `order.placed`는 백엔드 발행이라 제외한다(Clarifications 2026-09-02). 오프셋 측정 도구는 **`kafka-get-offsets.sh`** 로 고정한다 — `kafka.tools.GetOffsetShell`은 Kafka 3.9에서 클래스 경로가 바뀌어 오류를 내고, 그 오류가 파이프에 삼켜지면 오프셋이 0으로 잘못 읽힌다(2026-09-04 실제 오측정). "컨테이너가 떴다"는 판정 근거가 아니다 — 이번 결함이 정확히 "떠 있지만 아무 프로세스도 안 돈다"였다. SC-007에 반영.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 프론트/백엔드 개발자는 core만 띄운다 (Priority: P1)

새 팀원이 저장소를 받아 한 명령으로 `core` 프로파일(데이터베이스·캐시·백엔드 blue/green·프론트·프록시)을 띄운다. 약 3GB 메모리, 5분 안에 뜬다. 목 데이터로 화면과 API를 개발한다. 메시지 브로커·분산 처리·파이프라인은 필요 없다.

**Why this priority**: 헌법 추가 제약 — "core만으로 프론트/백엔드가 기동·개발된다". 프론트 개발자가 Spark를 띄우게 만들면 안 된다. `dev`가 항상 core로 뜨는 것이 런북의 P1 조건이다.

**Independent Test**: 깨끗한 16GB 노트북에서 `.env.example` 복사 → core 기동 → 5분 이내 헬스체크 통과 → 목 데이터로 로그인·종목 화면 진입.

**Acceptance Scenarios**:

1. **Given** 저장소 클론 + `.env.example` 복사, **When** core 프로파일 기동, **Then** postgres·redis·backend(blue)·frontend·nginx가 뜨고 `/health`가 200을 반환한다. 이미지 다운로드 제외 5분 이내.
2. **Given** core만 기동, **Then** 메모리 사용 약 3GB 이하이고, 백엔드·프론트가 브로커·분산 처리 없이 정상 동작한다(기동 의존 없음).
3. **Given** core 기동, **Then** 목 데이터(시세·환율·토픽·재무)가 적재되어 화면이 비어 있지 않다(`runbook/sdd-guide.md §10`).
4. **Given** 코드에 브로커·분산 처리를 기동 조건으로 삼는 변경, **When** dev 머지 검사, **Then** core 기동 검사가 실패해 머지되지 않는다.

---

### User Story 2 - 데이터 개발자는 data 프로파일로 파이프라인을 돈다 (Priority: P1)

데이터 담당이 `data` 프로파일(core + 메시지 브로커 + 분산 저장/자원 관리 + 배치/스트림 처리 + ai-batch + report-generate)을 띄워 007을 개발한다. 언어 모델 API 키는 report-generate 컨테이너에만 주입된다. 스트림 처리 위치는 HDFS 경로(체크포인트)에 보존되어 재시작해도 이어서 읽는다(Clarifications 2026-08-31, research.md R7).

**Why this priority**: 007의 실행 기반. 헌법 IV(키 격리)가 컨테이너 경계로 구현되는 곳.

**Independent Test**: data 기동 → 5개 메시지 채널 존재 확인 → 환경 변수 검사에서 언어 모델 API 키가 report-generate에만 있음 → 스트림 재시작 후 중복·유실 없음.

**Acceptance Scenarios**:

1. **Given** data 프로파일 기동, **Then** kafka(KRaft)·spark-client·`stream-realtime`·ai-batch·report-generate·상시 수집기 4종(`collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx`)·collector-batch·scheduler가 추가로 뜬다(`consumer`는 1차 폐기 — Clarifications 2026-09-02. 舊 `collector-stream` 단일 서비스는 2026-09-04 분리로 폐기). **로컬에서는 상시 수집기·`stream-realtime`이 뜨기만 하고 상주 정책은 붙지 않는다** — 상주는 서버 오버레이 소관이다(FR-002). HDFS+YARN(namenode·datanode·resourcemanager·nodemanager)은 이 기동이 띄우지 않는다 — `pm`·`pma`에 네이티브로 상시 설치돼 있어야 하며, `spark-client`가 `spark-submit --master yarn`으로 그 클러스터에 job을 제출한다(Clarifications 2026-08-31, research.md R7).
2. **Given** 메시지 채널, **Then** `ingest.news`·`ingest.price.us`·`ingest.price.kr`·`ingest.fx`·`order.placed` 5개가 지정 파티션·보존 기간으로 존재하고, 시세는 종목 키, 주문은 사용자 키로 파티션된다.
3. **Given** 컨테이너별 환경 변수, **Then** 언어 모델 API 키는 report-generate에만 있고 backend·ai-batch·frontend·그 외 어디에도 없다.
4. **Given** 스트림 처리 컨테이너 재시작, **Then** HDFS 체크포인트 경로에서 이어 읽어 유실·중복이 없다. 위치 기록은 Structured Streaming의 체크포인트(`offsets/N`·`commits/N`)가 맡는다 — Kafka 컨슈머 그룹 오프셋 커밋은 하지 않는다(2026-09-06 실측 확정, T054e).
5. **Given** 저장소에 `latest` 태그 이미지, **When** 검사, **Then** 실패한다. 모든 이미지는 패치 버전으로 고정.

---

### User Story 3 - 배포는 멈추지 않고, 검사는 자동이다 (Priority: P2)

dev로 오는 모든 MR은 빌드+테스트가 자동으로 돌고, NF-01 환율 일관성 테스트가 실패하면 머지가 막힌다. dev 머지마다 core 기동 검사가 돈다. 배포는 Blue-Green — 대기 쪽에 새 버전을 올리고 헬스체크가 통과하면 프록시를 전환한다. 두 버전이 잠시 함께 뜨므로 DB 변경은 앞뒤 호환이어야 한다.

**Why this priority**: 헌법 IX(NF-01 머지 차단)와 NF-06·NF-12의 구현. 시연 중 배포가 서비스를 끊으면 안 된다.

**Independent Test**: NF-01을 고의로 깨는 MR → 파이프라인 실패·머지 불가. 새 버전 green 배포 → 전환 중 요청 500회에 5xx 0건. 컬럼 삭제 마이그레이션 1회 시도 → 규칙 위반 경고.

**Acceptance Scenarios**:

1. **Given** dev 대상 MR, **Then** 빌드·단위/통합 테스트가 자동 실행되고 결과가 MR에 표시된다. NF-01 실패 시 머지 버튼이 막힌다.
2. **Given** dev 머지, **Then** core 프로파일 기동 검사(기동 + `/health`)가 자동 실행되고 실패 시 알림이 간다.
3. **Given** 활성 blue, **When** green에 새 버전 배포 → `/health` 통과 → 프록시 전환, **Then** 전환 동안 사용자 요청 실패 0건. 이전 blue는 다음 배포의 대기로 남는다.
4. **Given** DB 마이그레이션, **Then** 두 버전이 동시에 동작 가능한 앞뒤 호환 변경만 허용된다. 컬럼 삭제는 사용 중지 배포 → 다음 배포에서 삭제, 2단계.
5. **Given** 저장소, **Then** `.env.example`만 커밋되고 실제 `.env`는 커밋되지 않는다.
6. **Given** `dev` 머지, **Then** `pm`의 Jenkins가 검사 통과 직후 `pm` 자신에게 자동 배포한다(변경된 서비스만, backend는 Blue-Green 전환). **Given** `main` 머지, **Then** Jenkins가 사람의 승인을 기다린 뒤 검증된 커밋만 `git archive`로 `pma`에 전송해 배포한다 — `pma`에는 레포도 Jenkins도 없다(Clarifications 2026-09-02, FR-025).

---

### User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

`full` 프로파일에는 관측(수집기 + 대시보드 4장)이 포함된다 — 시스템 / 파이프라인 / **데이터 품질** / **서비스·통화**. 관측은 **`pm`에 하나만** 두고 `pma` 백엔드 지표는 사설망으로 원격 수집한다(Clarifications 2026-09-02). 데이터베이스는 하루 1회 백업되고 언어 모델 생성물이 포함된다. 랭킹 저장소는 디스크에 기록되고 축출되지 않도록 설정된다.

**Why this priority**: NF-07. 데이터 품질 대시보드(군집 노이즈·근거 ID 통과율)가 이 프로젝트의 차별점이다. 랭킹 ZSET이 캐시와 함께 증발하면 정확성이 무너진다.

**Independent Test**: full 기동 → 대시보드 4장 존재·패널 채워짐 → 백업 잡 수동 실행 → 덤프에 토픽 제목·요약 포함 → Redis 설정 `noeviction` + `maxmemory` 명시 + AOF 켜짐.

**Acceptance Scenarios**:

1. **Given** full 프로파일, **Then** 수집 대상 — 백엔드 요청 수·p95·에러율·검색 지연·환율 캐시 히트율, 컨슈머 랙, 잡 성공/실패·소요, DB 커넥션·슬로우 쿼리, Redis 메모리·히트율·ZSET 크기.
2. **Given** 대시보드, **Then** 4장 — 시스템(CPU·메모리·디스크), 파이프라인(배치 소요·컨슈머 랙·스트림 처리량), 데이터 품질(null·중복·군집 노이즈 비율·블랙리스트 히트율·근거 ID 검증 통과율), 서비스·통화(응답 지연·에러율·환율 stale 횟수·랭킹 갱신 주기).
3. **Given** 매일 백업, **Then** 데이터베이스 전체(언어 모델 생성물 포함)가 볼륨 외부로 덤프된다. Redis는 AOF + 랭킹 스냅샷(DB)으로 복구한다. 원천 raw·배치 산출물은 재수집·재계산 가능해 백업하지 않는다.
4. **Given** Redis 설정, **Then** `noeviction`·`maxmemory` 명시·AOF 활성. `fx:usdkrw:last`·`ranking:live`에는 TTL이 없고 나머지 키는 개별 TTL을 갖는다(`arch/infra.md §5` 표).

---

### User Story 5 - 비기능 시나리오 6종을 증명한다 (Priority: P2)

발표 전 `full` 환경에서 시나리오를 돌려 증명한다 — 환율 일관성(랭킹 자산 = 지갑 자산), 환율 원천 장애 시 매매 지속·경고, 주문 동시 제출 시 읽기 지연 무영향, 랭킹 조회 폭주, 검색 인덱스 유/무 비교, 장 개폐 경계 전환. 성능 목표는 `arch/infra.md §10`.

**Why this priority**: NF-13. "CQRS 분리 효과"와 "단일 게이트 설계"는 측정으로만 보여줄 수 있다.

**Independent Test**: 시나리오별 스크립트 실행 → 결과 표(목표 vs 측정).

**Acceptance Scenarios**:

1. **Given** 환율 일관성 시나리오, **Then** 사용자 100명 랭킹 자산 = 지갑 자산, 차이 0원.
2. **Given** 환율 원천 차단, **Then** 매매 성공률 100%, 화면 경고 100%, `환율 stale 발생 횟수` 지표 증가.
3. **Given** 주문 100건 동시 제출, **Then** 같은 시간대 조회 p95가 평시 대비 20% 이상 나빠지지 않는다.
4. **Given** 랭킹 조회 초당 200건, **Then** p95 100ms 이내.
5. **Given** 검색 인덱스 유/무, **Then** 인덱스 있을 때 p95 300ms 이내, 없을 때 대비 개선폭이 기록된다.
6. **Given** 개장/마감 경계 시각 ±1분, **Then** 매매 가부가 정확히 전환된다.

---

### Edge Cases

- HDFS 체크포인트 경로를 지우고 재기동: 스트림이 처음부터 다시 읽어 중복 처리가 생길 수 있다 — 체크포인트 삭제는 운영 절차상 금지, 실수 시 멱등 덮어쓰기가 흡수.
- Redis 축출 정책이 LRU로 바뀜: 기동 검사가 `noeviction`을 확인해 실패시킨다.
- 16GB 노트북에서 full 기동: 컨테이너만 약 9~11GB(HDFS+YARN 네이티브 제외)라 이전보다는 여유 있지만 여전히 빡빡하다. data/full은 발표용 서버 또는 메모리 여유 머신에서.
- Blue-Green 전환 중 헬스체크 실패: 전환하지 않고 대기 쪽만 롤백. 활성은 그대로.
- 두 백엔드 버전이 다른 스키마 가정: 마이그레이션 규칙 위반. 리뷰에서 차단.
- KIS·네이버·DART 키가 없는 개발자: 목 데이터로 core 개발 가능. 키 필요 컨테이너만 기동 실패 안내.
- 이미지 패치 버전 고정 전(1주차): 메이저 계열 태그 허용, 1주차 말까지 고정. `latest`는 처음부터 금지.
- 디스크 부족으로 백업 실패: 알림 + 이전 백업 보존.
- HDFS+YARN이 트랙 요구사항이 아니라고 확정될 경우: Spark 단독 모드로 축소(Assumptions).
- `pma` 1단계(core only)에서 시세 화면: 현재가는 SeedRunner 목값(`daily_price` 종가)이다. 체결·랭킹은 실시간이지만 시세는 아니다 — 시연 대본에 명시하고, 최종 단계(Kafka B + collector 경량 + `local[*]` 스트림)에서 실시간으로 바뀐다(Clarifications 2026-09-02).
- `pm` 스냅샷을 `pma`에 복원할 때 사용자·주문·지갑 테이블이 덤프에 섞임: pma의 계정·거래 데이터가 덮어써진다. 덤프는 파이프라인 산출 테이블만 `-t`로 지정하고, 복원 전 테이블 목록을 검사해 금지 테이블이 있으면 중단한다(FR-020).

## Requirements *(mandatory)*

### Functional Requirements

**Compose · 프로파일**

- **FR-001** (NF-11): Docker Compose 단일 기동. 프로파일 3종 — `core`(postgres·redis·backend blue/green·frontend(Next.js + React + Tailwind CSS)·nginx, 약 3GB), `data`(+ kafka·spark-client·`stream-realtime`(FR-008)·ai-batch·report-generate·수집기 5종(상시 `collector-news-gdelt`·`collector-news-rss`·`collector-price`·`collector-fx` + 일별 `collector-batch`, Clarifications 2026-09-04 — 舊 `collector-stream` 단일 서비스 폐기)·스케줄러 — HDFS+YARN은 제외, 아래 FR-007 참고. `consumer`는 1차 폐기, Clarifications 2026-09-02), `full`(전부 + 관측 7종 — prometheus·grafana·pushgateway·node-exporter·postgres-exporter·redis-exporter·kafka-exporter, T033·T034).
- **FR-002** (헌법 추가 제약): `core`만으로 프론트/백엔드 개발·기동이 된다. core 밖 서비스에 대한 기동 의존은 dev 머지 검사가 차단한다. 상시 수집기 4종과 `stream-realtime`의 **상주 정책(`restart: unless-stopped`)은 `docker-compose.yml` 본체에 두지 않는다** — 서버 오버레이에서만 켜고 로컬 `data`에서는 붙이지 않는다(Clarifications 2026-09-04). 앱키 없는 로컬에서 시세 수집기가 기동을 거부해 무한 재시작하는 것을 막기 위한 것이다.
- **FR-003**: 이미지는 패치 버전으로 고정. `latest` 금지. 1주차 말까지 고정 완료.
- **FR-004**: 리소스 가이드(`arch/infra.md §2`)를 서비스별 메모리 제한으로 반영. 컨테이너 합계 약 9~11GB(HDFS+YARN은 네이티브라 별도, `pm`·`pma` 자체 자원 사용). 상시 수집기 4종은 舊 `collector-stream` 한 벌에 걸려 있던 제한을 나눠 갖고, `stream-realtime`은 상주 Spark 드라이버 몫을 따로 갖는다 — 분리로 합계가 이 범위를 넘지 않는지 T054에서 실측해 확인한다(Clarifications 2026-09-04).
- **FR-005**: 목 데이터 적재 스크립트로 core 기동 직후 화면이 비어 있지 않게 한다.

**메시지 · 저장소**

- **FR-006**: Kafka(KRaft, ZooKeeper 없음) 채널 5개 — `ingest.news`(3파티션·7일), `ingest.price.us`(3·3일), `ingest.price.kr`(3·3일), `ingest.fx`(1·7일), `order.placed`(3·30일). 파티션 키: 시세 = 종목, 주문 = 사용자. 개발 복제 1. 컨슈머 오프셋 관리: 유일한 스트림 컨슈머 `stream-realtime`은 Spark Structured Streaming이라 Kafka 컨슈머 그룹에 오프셋을 커밋하지 않는다 — 위치는 HDFS 체크포인트(`offsets/N`·`commits/N`)가 갖고, 재시작 연속성도 그것으로 보장된다(2026-09-06 실측 확정, T054e). `order.placed`는 소비하지 않는다(1차 폐기, Clarifications 2026-09-02).
- **FR-007**: HDFS + YARN — raw 적재·Spark 자원 관리. **`pm`(서버 A) + `pma`(서버 B) 네이티브 2노드**(컨테이너 아님, `docker compose`가 관리하지 않음) — `pm`이 NameNode+ResourceManager+로컬 워커, `pma`가 리소스 캡이 걸린 두 번째 워커로 참여. (포함 확정 — Clarifications 2026-08-28, 배치 방식 재확정 — Clarifications 2026-08-31)
- **FR-008**: Spark 배치(전처리·재무 정규화) + Structured Streaming(환율 반영·**랭킹 점수 재계산**, 트리거 5초 마이크로배치 — Clarifications 2026-08-28). ⚠️ **현재가를 화면까지 나르는 일은 2026-09-17부터 이 경로가 아니다**(011) — 백엔드의 전파 계층이 수집 채널을 직접 소비해 상시 연결로 내보내고, 5초 마이크로배치는 랭킹 소관으로 남는다. 자산 푸시는 이 잡의 결과를 읽지도 쓰지도 않는다(011 FR-010): 같은 키에 두 곳이 쓰면 값이 갈린다. `spark-client` 단일 컨테이너가 `spark-submit --master yarn`으로 네이티브 YARN 클러스터에 제출한다(Standalone `spark-master`/`spark-worker` 폐기, Clarifications 2026-08-31, research.md R7). 스트림 체크포인트는 HDFS 경로 필수(Docker 볼륨 아님). **상시 스트림의 실행 주체는 compose 서비스 `stream-realtime`이다**(Clarifications 2026-09-04) — `spark-client`와 같은 이미지에 `command`로 `spark-submit ... jobs/stream_realtime.py`를 두고 `restart: unless-stopped`로 Docker가 감독한다. 드라이버 포트는 새벽 배치(7078/7079)와 겹치지 않는 별 쌍을 쓴다 — 같은 컨테이너에 배치 드라이버와 상시 드라이버를 함께 두지 않는다. `pma`에서는 같은 서비스를 오버레이로 `--master local[*]`·pma 로컬 체크포인트로만 바꿔 재사용한다(FR-024).
- **FR-009**: PostgreSQL 16 — `pg_trgm` 확장, 핵심 인덱스(키워드 trgm·토픽-키워드·토픽 시각·토픽 국가/업종·일봉·토픽-종목·주문 사용자/지갑·랭킹 스냅샷) + 2차 대비 `financial_fact(company_id, disclosed_on)`. 1차는 파티셔닝 없음.
- **FR-010**: Redis 7 — AOF 활성, `noeviction`, `maxmemory` 명시. 키·TTL은 `arch/infra.md §5` 표를 따른다. `fx:usdkrw:last`·`ranking:live`는 TTL 없음.
- **FR-011**: `ai-batch`·`report-generate`는 별도 Python 컨테이너. 언어 모델 API 키는 `report-generate`에만 주입(헌법 IV). **키 이름은 코드가 정한다** — 2026-09-03 현재 `GMS_KEY`(007이 GMS 경유 Gemini로 전환, 구 `ANTHROPIC_API_KEY`는 폐기)이고, 원천이 또 바뀌어도 이 스펙이 깨지지 않도록 이름으로 묶지 않는다. 검증 스크립트가 키 목록을 받아 검사한다(`scripts/check-llm-key-isolation.sh`의 `LLM_KEYS`). 기동 검사가 다른 컨테이너의 키 존재를 실패로 처리.

**배치 · 스케줄**

- **FR-012**: 스케줄러 — 새벽 `spark-etl` → `ai-batch` → `report-generate` 순차, `financial-normalize`, `quality-qa`(매 배치 후), `t1-scoring`(거래일 종가 확정 후), `mini-backfill`(수동 1회). **`stream-realtime`(상시)은 스케줄러 소관이 아니다**(Clarifications 2026-09-04) — cron은 상시 잡을 표현할 수 없으므로 전용 compose 서비스가 `restart: unless-stopped`로 상주하며, 스케줄러는 이 잡을 띄우지도 되살리지도 않는다(FR-008).
- **FR-013** (NF-05): 배치 산출물은 날짜 파티션 덮어쓰기(멱등). `report-generate`는 이미 생성된 토픽 건너뜀.

**배포 · CI/CD**

- **FR-014** (NF-06): Nginx Blue-Green — 대기 쪽 배포 → `/health` 통과 → upstream 교체·reload → 이전 활성은 대기로. 전환 중 요청 실패 0.
- **FR-015**: DB 마이그레이션은 앞뒤 호환. 컬럼 삭제는 2회 배포로 분리.
- **FR-016** (NF-12): dev 대상 MR마다 빌드 + 테스트 자동 실행. NF-01 환율 일관성 테스트 실패는 머지 차단(헌법 IX). **core 런타임에 닿는 dev 머지마다 core 기동 검사**(2026-09-10 정정, S15P21E103-214 — 종전에는 "dev 머지마다"였다). 판정은 `scripts/ci/detect-changes.sh`의 `CORE_CHANGED`가 하고, 그 기준은 "이 변경이 `core` 프로파일의 build·기동·health를 깨뜨릴 수 있는가" 하나다. `backend`(`seed/` 포함)·`frontend`·`platform`이 켜지면 검사하고, ai·data·관측만 바뀐 머지와 문서만 바뀐 머지에서는 검사하지 않는다 — 그 컨테이너들은 `data`·`full` 프로파일에만 있어 core 기동에 관여하지 않는다. 기준 커밋을 찾지 못하면 전체가 켜져 검사한다.
- **FR-017**: `.env.example`만 저장소에. 실제 값은 `.env`(git 제외). 환경 변수 목록은 `arch/infra.md §7`. 서버에서는 `/home/ubuntu/penguinmilk-deploy/shared/.env` 한 벌을 모든 릴리스가 심링크로 공유한다.
- **FR-024** (서버 배치, Clarifications 2026-09-02, `adr/0001`): 서버 2대는 환경 쌍이다. **`pm`** = `dev` 추적 · `full`에 준함(data + 관측) · Jenkins 컨트롤러 · Hadoop 마스터+로컬 워커. **`pma`** = `main` 추적 · **1단계 `core`만, 최종 `core` + `kafka` + 상시 수집기 경량(`collector-price`·`collector-fx`만 — `collector-news-*`는 두지 않는다, Clarifications 2026-09-04) + `stream-realtime`(`local[*]`)** · 독립 PostgreSQL/Redis · Hadoop 자원 캡 워커. `pma`에 두지 않는 것: ai-batch · report-generate · collector-batch · collector-news-* · scheduler · prometheus · grafana · Jenkins. 서버별 차이는 `deploy/compose.pm.yml`·`deploy/compose.pma.yml` 오버레이와 `nginx/pm/*`·`nginx/pma/*`로만 표현하고 `docker-compose.yml` 본체는 공용이다. **상시 수집기·`stream-realtime`의 상주 정책과 `stream-realtime`의 마스터 URL·체크포인트 경로도 이 오버레이 차이에 포함된다**(`pm` = `--master yarn`·HDFS 체크포인트, `pma` = `--master local[*]`·pma 로컬 볼륨. Clarifications 2026-09-04).
- **FR-025** (배포 경로, Clarifications 2026-09-02): `dev` 머지마다 `pm`의 Jenkins가 `deploy/deploy-pm.sh`로 `pm` 자신에게 자동 배포한다(로컬 Docker 소켓, SSH 없음). `main` 머지는 Jenkins `input` 승인 뒤 `git archive <sha> | ssh pma`로 검증된 커밋만 전송하고 `deploy/deploy-pma.sh`를 원격 실행한다. 두 경로 모두 릴리스를 `releases/<sha>`에 풀고 `current` 심링크를 바꾸며, backend 갱신은 `deploy/switch-blue-green.sh`(FR-014) 공용이다. 첫 pma 배포도 이 경로로만 한다(수동 부트스트랩 금지).

**관측 · 백업**

- **FR-018** (NF-07): Prometheus 수집 대상 — 백엔드(요청·p95·에러율·검색 지연·환율 캐시 히트율, **`pm`·`pma` 양쪽**), Kafka 컨슈머 랙, Spark/ai-batch 잡 성공·실패·소요(Pushgateway), PostgreSQL 커넥션·슬로우 쿼리, Redis 메모리·히트율·ZSET 크기. Prometheus·Grafana는 **`pm`에만** 두고 `pma` 백엔드는 사설망으로 원격 scrape한다(Clarifications 2026-09-02, `arch/infra.md §9`). 수집 방식 3종 — 백엔드·exporter는 **scrape**, 짧게 죽는 배치·수집 잡은 **Pushgateway**(`PUSHGATEWAY_URL`), 호스트 CPU·메모리·디스크는 **node-exporter**. 백엔드 지표로는 저장소 내부(슬로우 쿼리·Redis 히트율·ZSET 크기)와 호스트 자원을 볼 수 없어 exporter가 필요하다. p95는 `management.metrics.distribution.percentiles-histogram`으로 히스토그램 버킷을 켜야 계산된다 — 기본값은 `_count`/`_sum`/`_max`뿐이다(T033에서 확인·적용). **Kafka 컨슈머 랙 패널은 현재 채울 수 없다**(2026-09-06 실측 확정, T054e): `kafka-exporter`는 커밋된 컨슈머 그룹 오프셋에서 랙을 계산하는데, 유일한 스트림 컨슈머 `stream-realtime`이 Structured Streaming이라 그룹 커밋을 하지 않는다(FR-006). 커밋하는 컨슈머가 생기기 전까지 이 패널은 빈다 — T051이 "007 스트림 미실행"으로 분류했지만 실제 원인은 미실행이 아니라 커밋 부재다.
- **FR-019**: Grafana 대시보드 4장 — 시스템 / 파이프라인 / 데이터 품질(null·중복·군집 노이즈 비율·블랙리스트 히트율·근거 ID 검증 통과율) / 서비스·통화(응답 지연·에러율·환율 stale 횟수·랭킹 갱신 주기). **파일 프로비저닝**으로 등록하고 UI 편집은 막는다(`allowUiUpdates: false`) — 진실은 `infra/grafana/dashboards/*.json`이고, UI에서 고친 것은 컨테이너 재생성 시 사라진다. 데이터 품질 패널의 지표 이름은 007이 정의한 `pipeline_*` 14종을 그대로 쓴다(`ai/common/metrics.py` = 007 `data-model.md §4`). 임계값은 스펙 숫자에 맞춘다 — p95 200ms·300ms(FR-021), 에러율 1%(SC-003).
- **FR-020**: 백업 — PostgreSQL `pg_dump` 일 1회 볼륨 외부(언어 모델 생성물 포함), **`pm`·`pma` 각각**. Redis는 AOF + 랭킹 스냅샷. HDFS raw·Spark 산출물은 백업하지 않는다(재수집·재계산). **`pm` → `pma` 스냅샷**(Clarifications 2026-09-02): 발표 전 수동 1회 필수, 매일 자동은 선택. 덤프는 파이프라인 산출 테이블만(`topic`·`topic_article`·`keyword*`·`financial_*`·`daily_price`·`market_calendar`·매크로) `-t`로 지정하고, **사용자·주문·지갑·랭킹 스냅샷 테이블은 금지**. 양쪽 Flyway 버전이 같을 때만 복원한다.

**성능 · 검증**

- **FR-021** (NF-02, NF-03): 성능 목표 — 토픽·종목 조회 p95 200ms, 키워드 검색 p95 300ms, 랭킹 조회 p95 100ms, 환율 조회 캐시 히트 1ms 미만, 일일 배치 1시간, 스트림 지연 30초, 미니 백필 1시간.
  **측정 지점은 종단이다** — 공인 도메인에 HTTPS로 붙어 nginx를 지나 응답을 다 받기까지를 잰다. 지점을 적어 두지 않으면 판정이 반복 가능해지지 않는다: 2026-09-03에 같은 순간의 랭킹 조회를 세 곳에서 재니 백엔드 직접 36.4ms · 종단 82.0ms · 부하 클라이언트를 서버와 같은 호스트에 둔 종단 510.2ms로 여섯 배가 갈렸다. 사용자가 겪는 값은 종단이므로 그쪽을 기준으로 삼는다. **부하를 만드는 클라이언트는 대상 서버가 아닌 다른 호스트에 둔다** — 같은 호스트에 두면 클라이언트가 서버와 CPU를 다투어 서버가 아니라 클라이언트를 재게 된다. 연결은 재사용한다(요청마다 TLS 핸드셰이크를 하면 그 비용이 지연의 대부분이 된다). 분위수는 성공 표본으로 계산하고 성공률을 따로 적는다.
- **FR-022** (NF-13): 비기능 검증 시나리오 6종 — 환율 일관성, 환율 stale, 주문 동시 제출, 랭킹 조회 폭주, 검색 인덱스 유/무, 장 개폐 경계. 결과를 표로 기록.
  **시나리오 3(주문 동시 제출)의 "조회 p95가 20% 이상 나빠지지 않는다"는 조회와 주문이 자원을 다투지 않는 환경을 전제한다.** 1차 배치는 그 전제를 만족하지 않는다 — 4 vCPU 한 대에 백엔드 2색·PostgreSQL·Redis·관측이 함께 산다. 그 환경에서의 기준은 **p50 유지**로 하고 p95 저하는 숫자로 기록한다. 2026-09-03 실측: p50 61.6 → 64.7ms(+5.0%, 기준 통과) · p95 95.0 → 445.1ms(+368.5%, 기록). 원인 후보에서 커넥션 풀은 A/B로 기각했다(10 → 30에서 저하율 226% → 238%, 풀 30인 쪽은 30개 중 8개만 사용) — 남은 후보는 호스트 CPU 포화다(버스트 중 `system_cpu_usage` 0.80~0.82). 자원을 늘리거나 주문 경로를 비동기로 바꾸면 원래 기준으로 되돌린다.
- **FR-023** (헌법 VI, `arch/infra.md §12`): 2차 대비 — 조회는 리포지토리 계층, `getUsdKrwRate(at?)` 시그니처, `wallet.kind`·`run_id`, `idx_fact_disclosed`, 재개 가능 백필. 이 다섯을 1차에 해 둔다.

### Key Entities

애플리케이션 엔티티를 만들지 않는다. 이 스펙의 대상은 **실행 자원**이다.

- 서비스(컨테이너) 26종(`core` 7 + `data` 12 + `full` 관측 7. `nginx-config-init`·`kafka-init` 포함, `consumer` 폐기). `data` 12종은 2026-09-04 실행 주체 확정으로 8종에서 늘어난 것이다 — `stream-realtime` 신설(+1)과 `collector-stream` 1종 → 상시 수집기 4종 분리(+3). 프로파일 3종 — `arch/infra.md §1`. 서버 오버레이 2종(`deploy/compose.pm.yml`·`deploy/compose.pma.yml`)과 nginx 설정 4종(`nginx/{pm,pma}/{http,https}.conf`) — FR-024. HDFS+YARN 4종은 컨테이너가 아니라 `pm`+`pma` 네이티브 2노드(Clarifications 2026-08-31, `data-model.md` 네이티브 인프라 절 참고). Spark는 `spark-client` 단일 컨테이너로 YARN에 제출(舊 `spark-master`/`spark-worker`/`spark-stream` 3종 폐기, research.md R7).
- Kafka 채널 5개, Redis 키 10종, PostgreSQL 인덱스 12개, Docker 볼륨(pgdata·redisdata·kafkadata·promdata·grafanadata). Structured Streaming 체크포인트는 Docker 볼륨이 아니라 HDFS 경로(`data-model.md §5`).
- 환경 변수 목록(`arch/infra.md §7`), 대시보드 4장, 백업 아티팩트.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 깨끗한 노트북에서 core 기동 → 헬스체크 통과 5분 이내(이미지 다운로드 제외), 메모리 3GB 이하.
- **SC-002**: dev MR 파이프라인 10분 이내 완료. NF-01 실패 MR 머지 0건. **core 기동 검사가 도는 dev 머지에서** 통과율 100%(2026-09-10 정정 — 검사 자체가 `CORE_CHANGED`일 때만 돈다. FR-016 참고).
- **SC-003**: Blue-Green 전환 중 사용자 요청 5xx 0건(요청 500회 기준).
- **SC-004**: 언어 모델 API 키가 존재하는 컨테이너 수 = 1. `latest` 태그 이미지 0개.
- **SC-005**: 성능 목표 7개 항목 전부 충족(FR-021).
- **SC-006**: 백업 성공률 100%(일 1회), 복원 리허설 1회에서 토픽 제목·요약 손실 0건.
- **SC-007**: 생산자·소비자 양쪽에 실행 주체가 붙었음을 실측으로 확인한다(Clarifications 2026-09-04, 2026-09-04 실측에서 판정 창을 원천 주기에 맞게 정정). **생산자 — 측정 창은 그 토픽 원천의 폴링 주기보다 길어야 한다.** 이것을 지키지 않으면 정상 동작을 실패로 읽는다. `ingest.price.kr`·`ingest.price.us`는 KIS 폴링 60초이므로 **5분 간격 두 측정에서 증가**. `ingest.news`는 GDELT·RSS가 **15분 폴링**이므로 **20분 이상 간격 두 측정에서 증가**(또는 수집기 로그의 `published=N` 두 번). `ingest.fx`는 수출입은행 고시가 **매 영업일 11:00 KST 1회**뿐이라 증가로 판정하지 않는다 — 로그의 `다음 수집 <다음 영업일>T11:00`으로 대기 중임을 확인하고 발행 경로는 `--once` 1회로 증명한다. `order.placed`는 백엔드 발행이라 제외. **소비자** — `stream-realtime` 강제 종료·재시작 전후로 **HDFS 체크포인트(`offsets/N`·`commits/N`)가 이어지고**(Kafka 컨슈머 그룹 오프셋이 아니다 — Structured Streaming은 그룹 커밋을 하지 않는다) `ranking:live`·`ranking:updated_at` 갱신이 재개되어 **유실·중복 0건**. 토픽 오프셋 측정은 `kafka-get-offsets.sh`로 한다(`kafka.tools.GetOffsetShell`은 Kafka 3.9에서 경로가 바뀌어 오류가 0으로 잘못 읽힌다). 컨테이너 기동 자체는 판정 근거가 아니다. (2026-09-06 pm 실측으로 T054a·b·e 통과 — 판정 지점을 컨슈머 그룹 오프셋에서 HDFS 체크포인트로 정정.)
- **SC-008**: 대시보드 4장이 존재하고 각 장의 핵심 패널이 데이터로 채워진다.
- **SC-009**: 비기능 시나리오 6종 전부 실행·기록. 환율 일관성 차이 0원.

## Assumptions

- **HDFS + YARN**: 포함 확정(Clarifications 2026-08-28, 舊 D0 결정 7). **배치 방식은 2026-08-31 재확정** — 컨테이너가 아니라 `pm`(서버 A)+`pma`(서버 B) 네이티브 2노드 분산. `pma`는 YARN 자원 캡(`yarn.nodemanager.resource.memory-mb`·`cpu-vcores` 하향 고정)으로 참여해 Blue-Green 데모 자원과 공존한다. 근거·트레이드오프는 `adr/0001-server-topology.md`.
- Backend 언어·프레임워크(D0 결정 1, 기본 Spring Boot 3)는 plan Technical Context에서 확정. 이 스펙은 컨테이너 경계만 정한다.
- Frontend 스택은 **Next.js 15 + React 19 + Tailwind CSS 4**로 확정(Clarifications 2026-08-28). `arch/infra.md §1`의 `frontend` 행은 2026-09-01·09-02 개정으로 갱신됨(컨테이너 3000, 호스트 기본 3100). `runbook/sdd-guide.md 부록 E`의 `React 18 / Vite`는 낡은 채로 남았다 — 2026-09-17에 기획 문서를 더 두지 않기로 해서 고치지 않는다. 스택의 진실은 이 스펙과 `frontend/package.json`이다.
- 발표용 서버는 **2026-08-31 도착 완료** — EC2 2대, 서버 실명 `pm`(서버 A)·`pma`(서버 B). 사양 실측 **4 vCPU · 15GB RAM · 309GB, Ubuntu 24.04, 웹 콘솔 없음(SSH 전용)** — `adr/0001` 배경에 반영(2026-09-02).
- 랭킹 ZSET 갱신 주기는 5초 마이크로배치로 확정(Clarifications 2026-08-28). 스트림 지연 30초 목표에 여유를 둔다. `pma` 1단계에서는 스트림이 없어 004 백엔드 트리거로만 갱신된다(Clarifications 2026-09-02).
- CI 실행 환경은 Jenkins — **`pm`의 컨테이너에서 운영 중**(2026-09-01 이전 완료, `research.md` R4). GitLab Multibranch Pipeline `penguinmilk`, 스테이지 계약은 `contracts/ci-pipeline.md`, 운영 상태는 `runbook/ci-cd-status.md`.
- 서버 배치의 진실 원본은 `adr/0001-server-topology.md`다. 이 스펙의 FR-024·FR-025는 그 결정을 요구사항으로 옮긴 것이고, 설명용 다이어그램(HTML 등)은 파생물이다.
- 의존: 없음(플랫폼). 001~007 전부가 이 위에서 실행된다. 007의 스케줄·채널·저장소 요구를 이 스펙이 제공한다.
- FR-021의 "조회 p95 200ms·검색 p95 300ms"는 001·006의 백엔드/DB 쿼리 코드가 있어야 측정 가능하다(analyze finding C7, 2026-08-28) — 008은 그 코드를 만들지 않으므로(Out of Scope), 인프라로 직접 보장 가능한 항목(스트림 지연 30초·일일 배치 1시간·환율 캐시 히트 1ms)만 008 tasks.md에서 다루고 나머지 두 항목은 001·006 완료 후 US5에서 함께 측정한다.

## Out of Scope

- 애플리케이션 로직 전부 (001~007)
- Kubernetes·클라우드 관리형 서비스·오토스케일링 (4~5주 규모에 과함, `arch/architecture.md §5`)
- Elasticsearch (헌법 V 금지)
- `order.placed` 이벤트 컨슈머 — 1차 폐기(Clarifications 2026-09-02). 2차에서 필요해지면 그때 스펙에 추가
- `pm` → `pma` 매일 자동 스냅샷 cron — 선택 사항(FR-020). 수동 1회 절차가 안정된 뒤 붙여도 된다
