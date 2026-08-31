# Feature Specification: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Feature Branch**: `008-platform`
(스펙 디렉터리 이름. 작업 브랜치는 `gitlab-convention`의 `<type>-<jira>-<desc>` 형식을 따른다)

**Created**: 2026-08-26

**Status**: Draft

**Input**: User description: "003-trading … 008까지 순서대로" — 런북 `runbook/sdd-guide.md` **부록 B의 008-platform 프롬프트**를 기능 설명으로 삼았다.
참고 문서(Cushion `penguin-milk`): `arch/infra.md` 전체, `spec/features.md NF`, `arch/architecture.md §4·§5`, `runbook/sdd-guide.md §6·§9-3`, `constitution.md IV·V·VI·IX·추가 제약`.

**사용자** — 이 스펙의 사용자는 팀원이다: 프론트/백엔드 개발자, 데이터 개발자, 인프라 담당, 그리고 발표·시연자. 이 스펙에서는 **기술 선택 자체가 요구사항**이다(`arch/infra.md`와 헌법 V가 지정) — 다른 스펙과 달리 구성요소 이름을 그대로 쓴다.

## Clarifications

### Session 2026-08-28

- Q: 프론트엔드 프레임워크·스타일링 스택은 무엇으로 확정하나? → A: **Next.js + React + Tailwind CSS** (오너 확정. `runbook/sdd-guide.md 부록 E`의 `React 18 / Vite`를 대체한다)
- Q: HDFS + YARN을 이번 1차 MVP의 필수 트랙 요구사항으로 포함할까요? (FR-007) → A: **포함한다** — HDFS+YARN 그대로 유지(舊 D0 결정 7 확정, `namenode`·`datanode`·`resourcemanager`·`nodemanager` 4개 컨테이너 유지)
- Q: GitLab CI 폐기·Jenkins 전환 결정을 스펙의 CI/CD 기술 가정에 반영할까요? → A: **반영한다** — Assumptions의 CI 실행 환경을 GitLab CI → Jenkins로 교체(2026-08-28). 잡 정의는 여전히 plan 단계에서 확정
- Q: 랭킹 ZSET(총 평가자산) 갱신은 틱마다 즉시 반영할까요, 일정 주기로 모아서 갱신할까요? → A: **N초 간격 마이크로배치, 5초** — Spark Structured Streaming 트리거 5초로 확정. "스트림 지연 30초 이내" 목표에 여유를 둔다

### Session 2026-08-31

- Q: EC2 2대가 도착했다 — 서버 실명과 HDFS+YARN 배치를 어떻게 확정할까요? → A: **서버 실명 = `pm`(서버 A, 스테이징·Jenkins) / `pma`(서버 B, 발표·실서버). HDFS+YARN은 컨테이너(舊 D0 결정 7/2026-08-28 결정)가 아니라 `pm`+`pma` 네이티브 2노드 분산으로 재확정** — `pma`는 YARN 자원 캡(리소스 제한 워커)으로 참여해 Blue-Green 데모 안정성을 지킨다. 실질적 성능·용량 이득은 적으나, 물리적으로 분리된 두 서버가 네트워크로 통신하는 분산 구조를 의도적으로 설계·문서화하는 것이 목적이다. 근거는 Cushion `adr/0001-server-topology.md`. **네이티브 클러스터는 실제로 구축·검증 완료**(`hdfs dfsadmin -report`에 `Live datanodes (2)`, `yarn node -list`에 `Total Nodes:2` 확인) — 절차는 `runbook/hadoop-native-cluster-setup.md`.
- Q: Spark를 이 네이티브 YARN 클러스터에서 실제로 쓰려면 어떻게 배치해야 할까요? → A: **Spark를 YARN 모드로 확정** — `spark-master`/`spark-worker`(Standalone)를 없애고 `spark-client` 컨테이너 1개로 대체, `spark-submit --master yarn`으로 제출한다. Standalone으로 두면 방금 만든 YARN 클러스터(특히 `pma` 워커)가 전혀 안 쓰이는 모순이 있어 정정했다. Structured Streaming 체크포인트도 Docker 볼륨(`streamckpt`) 대신 HDFS 경로를 쓴다. 근거는 `research.md` R7.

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

**Independent Test**: data 기동 → 5개 메시지 채널 존재 확인 → 환경 변수 검사에서 `ANTHROPIC_API_KEY`가 report-generate에만 있음 → 스트림 재시작 후 중복·유실 없음.

**Acceptance Scenarios**:

1. **Given** data 프로파일 기동, **Then** kafka(KRaft)·spark-client·ai-batch·report-generate·collector-stream·collector-batch·consumer·scheduler가 추가로 뜬다. HDFS+YARN(namenode·datanode·resourcemanager·nodemanager)은 이 기동이 띄우지 않는다 — `pm`·`pma`에 네이티브로 상시 설치돼 있어야 하며, `spark-client`가 `spark-submit --master yarn`으로 그 클러스터에 job을 제출한다(Clarifications 2026-08-31, research.md R7).
2. **Given** 메시지 채널, **Then** `ingest.news`·`ingest.price.us`·`ingest.price.kr`·`ingest.fx`·`order.placed` 5개가 지정 파티션·보존 기간으로 존재하고, 시세는 종목 키, 주문은 사용자 키로 파티션된다.
3. **Given** 컨테이너별 환경 변수, **Then** `ANTHROPIC_API_KEY`는 report-generate에만 있고 backend·ai-batch·frontend·그 외 어디에도 없다.
4. **Given** 스트림 처리 컨테이너 재시작, **Then** HDFS 체크포인트 경로에서 이어 읽어 유실·중복이 없다. 컨슈머는 처리 완료 후 위치를 기록한다.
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

---

### User Story 4 - 운영자는 대시보드와 백업을 본다 (Priority: P2)

`full` 프로파일에는 관측(수집기 + 대시보드 4장)이 포함된다 — 시스템 / 파이프라인 / **데이터 품질** / **서비스·통화**. 데이터베이스는 하루 1회 백업되고 언어 모델 생성물이 포함된다. 랭킹 저장소는 디스크에 기록되고 축출되지 않도록 설정된다.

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

## Requirements *(mandatory)*

### Functional Requirements

**Compose · 프로파일**

- **FR-001** (NF-11): Docker Compose 단일 기동. 프로파일 3종 — `core`(postgres·redis·backend blue/green·frontend(Next.js + React + Tailwind CSS)·nginx, 약 3GB), `data`(+ kafka·spark·ai-batch·report-generate·수집기·컨슈머·스케줄러 — HDFS+YARN은 제외, 아래 FR-007 참고), `full`(전부 + prometheus·grafana).
- **FR-002** (헌법 추가 제약): `core`만으로 프론트/백엔드 개발·기동이 된다. core 밖 서비스에 대한 기동 의존은 dev 머지 검사가 차단한다.
- **FR-003**: 이미지는 패치 버전으로 고정. `latest` 금지. 1주차 말까지 고정 완료.
- **FR-004**: 리소스 가이드(`arch/infra.md §2`)를 서비스별 메모리 제한으로 반영. 컨테이너 합계 약 9~11GB(HDFS+YARN은 네이티브라 별도, `pm`·`pma` 자체 자원 사용).
- **FR-005**: 목 데이터 적재 스크립트로 core 기동 직후 화면이 비어 있지 않게 한다.

**메시지 · 저장소**

- **FR-006**: Kafka(KRaft, ZooKeeper 없음) 채널 5개 — `ingest.news`(3파티션·7일), `ingest.price.us`(3·3일), `ingest.price.kr`(3·3일), `ingest.fx`(1·7일), `order.placed`(3·30일). 파티션 키: 시세 = 종목, 주문 = 사용자. 컨슈머는 처리 완료 후 수동 커밋. 개발 복제 1.
- **FR-007**: HDFS + YARN — raw 적재·Spark 자원 관리. **`pm`(서버 A) + `pma`(서버 B) 네이티브 2노드**(컨테이너 아님, `docker compose`가 관리하지 않음) — `pm`이 NameNode+ResourceManager+로컬 워커, `pma`가 리소스 캡이 걸린 두 번째 워커로 참여. (포함 확정 — Clarifications 2026-08-28, 배치 방식 재확정 — Clarifications 2026-08-31)
- **FR-008**: Spark 배치(전처리·재무 정규화) + Structured Streaming(현재가·환율 반영·총 평가자산 재계산, 트리거 5초 마이크로배치 — Clarifications 2026-08-28). `spark-client` 단일 컨테이너가 `spark-submit --master yarn`으로 네이티브 YARN 클러스터에 제출한다(Standalone `spark-master`/`spark-worker` 폐기, Clarifications 2026-08-31, research.md R7). 스트림 체크포인트는 HDFS 경로 필수(Docker 볼륨 아님).
- **FR-009**: PostgreSQL 16 — `pg_trgm` 확장, 핵심 인덱스(키워드 trgm·토픽-키워드·토픽 시각·토픽 국가/업종·일봉·토픽-종목·주문 사용자/지갑·랭킹 스냅샷) + 2차 대비 `financial_fact(company_id, disclosed_at)`. 1차는 파티셔닝 없음.
- **FR-010**: Redis 7 — AOF 활성, `noeviction`, `maxmemory` 명시. 키·TTL은 `arch/infra.md §5` 표를 따른다. `fx:usdkrw:last`·`ranking:live`는 TTL 없음.
- **FR-011**: `ai-batch`·`report-generate`는 별도 Python 컨테이너. 언어 모델 API 키는 `report-generate`에만 주입(헌법 IV). 기동 검사가 다른 컨테이너의 키 존재를 실패로 처리.

**배치 · 스케줄**

- **FR-012**: 스케줄러 — 새벽 `spark-etl` → `ai-batch` → `report-generate` 순차, `financial-normalize`, `quality-qa`(매 배치 후), `t1-scoring`(거래일 종가 확정 후), `stream-realtime`(상시), `mini-backfill`(수동 1회).
- **FR-013** (NF-05): 배치 산출물은 날짜 파티션 덮어쓰기(멱등). `report-generate`는 이미 생성된 토픽 건너뜀.

**배포 · CI/CD**

- **FR-014** (NF-06): Nginx Blue-Green — 대기 쪽 배포 → `/health` 통과 → upstream 교체·reload → 이전 활성은 대기로. 전환 중 요청 실패 0.
- **FR-015**: DB 마이그레이션은 앞뒤 호환. 컬럼 삭제는 2회 배포로 분리.
- **FR-016** (NF-12): dev 대상 MR마다 빌드 + 테스트 자동 실행. NF-01 환율 일관성 테스트 실패는 머지 차단(헌법 IX). dev 머지마다 core 기동 검사.
- **FR-017**: `.env.example`만 저장소에. 실제 값은 `.env`(git 제외). 환경 변수 목록은 `arch/infra.md §7`.

**관측 · 백업**

- **FR-018** (NF-07): Prometheus 수집 대상 — 백엔드(요청·p95·에러율·검색 지연·환율 캐시 히트율), Kafka 컨슈머 랙, Spark/ai-batch 잡 성공·실패·소요, PostgreSQL 커넥션·슬로우 쿼리, Redis 메모리·히트율·ZSET 크기.
- **FR-019**: Grafana 대시보드 4장 — 시스템 / 파이프라인 / 데이터 품질(null·중복·군집 노이즈 비율·블랙리스트 히트율·근거 ID 검증 통과율) / 서비스·통화(응답 지연·에러율·환율 stale 횟수·랭킹 갱신 주기).
- **FR-020**: 백업 — PostgreSQL `pg_dump` 일 1회 볼륨 외부(언어 모델 생성물 포함). Redis는 AOF + 랭킹 스냅샷. HDFS raw·Spark 산출물은 백업하지 않는다(재수집·재계산).

**성능 · 검증**

- **FR-021** (NF-02, NF-03): 성능 목표 — 토픽·종목 조회 p95 200ms, 키워드 검색 p95 300ms, 랭킹 조회 p95 100ms, 환율 조회 캐시 히트 1ms 미만, 일일 배치 1시간, 스트림 지연 30초, 미니 백필 1시간.
- **FR-022** (NF-13): 비기능 검증 시나리오 6종 — 환율 일관성, 환율 stale, 주문 동시 제출, 랭킹 조회 폭주, 검색 인덱스 유/무, 장 개폐 경계. 결과를 표로 기록.
- **FR-023** (헌법 VI, `arch/infra.md §12`): 2차 대비 — 조회는 리포지토리 계층, `getUsdKrwRate(at?)` 시그니처, `wallet.kind`·`run_id`, `idx_fact_disclosed`, 재개 가능 백필. 이 다섯을 1차에 해 둔다.

### Key Entities

애플리케이션 엔티티를 만들지 않는다. 이 스펙의 대상은 **실행 자원**이다.

- 서비스(컨테이너) 16종과 프로파일 3종 — `arch/infra.md §1`. HDFS+YARN 4종은 컨테이너가 아니라 `pm`+`pma` 네이티브 2노드(Clarifications 2026-08-31, `data-model.md` 네이티브 인프라 절 참고). Spark는 `spark-client` 단일 컨테이너로 YARN에 제출(舊 `spark-master`/`spark-worker`/`spark-stream` 3종 폐기, research.md R7).
- Kafka 채널 5개, Redis 키 10종, PostgreSQL 인덱스 12개, Docker 볼륨(pgdata·redisdata·kafkadata·promdata·grafanadata). Structured Streaming 체크포인트는 Docker 볼륨이 아니라 HDFS 경로(`data-model.md §5`).
- 환경 변수 목록(`arch/infra.md §7`), 대시보드 4장, 백업 아티팩트.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 깨끗한 노트북에서 core 기동 → 헬스체크 통과 5분 이내(이미지 다운로드 제외), 메모리 3GB 이하.
- **SC-002**: dev MR 파이프라인 10분 이내 완료. NF-01 실패 MR 머지 0건. dev 머지 후 core 기동 검사 통과율 100%.
- **SC-003**: Blue-Green 전환 중 사용자 요청 5xx 0건(요청 500회 기준).
- **SC-004**: `ANTHROPIC_API_KEY`가 존재하는 컨테이너 수 = 1. `latest` 태그 이미지 0개.
- **SC-005**: 성능 목표 7개 항목 전부 충족(FR-021).
- **SC-006**: 백업 성공률 100%(일 1회), 복원 리허설 1회에서 토픽 제목·요약 손실 0건.
- **SC-007**: 스트림 컨테이너 재시작 후 유실·중복 0건.
- **SC-008**: 대시보드 4장이 존재하고 각 장의 핵심 패널이 데이터로 채워진다.
- **SC-009**: 비기능 시나리오 6종 전부 실행·기록. 환율 일관성 차이 0원.

## Assumptions

- **HDFS + YARN**: 포함 확정(Clarifications 2026-08-28, 舊 D0 결정 7). **배치 방식은 2026-08-31 재확정** — 컨테이너가 아니라 `pm`(서버 A)+`pma`(서버 B) 네이티브 2노드 분산. `pma`는 YARN 자원 캡(`yarn.nodemanager.resource.memory-mb`·`cpu-vcores` 하향 고정)으로 참여해 Blue-Green 데모 자원과 공존한다. 근거·트레이드오프는 `adr/0001-server-topology.md`.
- Backend 언어·프레임워크(D0 결정 1, 기본 Spring Boot 3)는 plan Technical Context에서 확정. 이 스펙은 컨테이너 경계만 정한다.
- Frontend 스택은 **Next.js + React + Tailwind CSS**로 확정(Clarifications 2026-08-28). `runbook/sdd-guide.md 부록 E`의 공통 Technical Context(`TypeScript 5 / React 18 / Vite`)와 `arch/infra.md §1`의 `frontend` 행은 이 결정에 맞춰 갱신해야 한다(Cushion 원본, 별도 docs MR).
- 발표용 서버는 **2026-08-31 도착 완료** — EC2 2대, 서버 실명 `pm`(서버 A)·`pma`(서버 B) 확정(Clarifications 2026-08-31). 사양(vCPU·RAM 등)은 실제 인스턴스 확인 후 `arch/infra.md`에 반영 예정.
- 랭킹 ZSET 갱신 주기는 5초 마이크로배치로 확정(Clarifications 2026-08-28). 스트림 지연 30초 목표에 여유를 둔다.
- CI 실행 환경은 Jenkins(전환 결정 2026-08-28 — 기존 GitLab CI `.gitlab-ci.yml` 폐기, `runbook/ci-cd-status.md` 참고). 잡 정의는 plan 단계.
- 의존: 없음(플랫폼). 001~007 전부가 이 위에서 실행된다. 007의 스케줄·채널·저장소 요구를 이 스펙이 제공한다.
- FR-021의 "조회 p95 200ms·검색 p95 300ms"는 001·006의 백엔드/DB 쿼리 코드가 있어야 측정 가능하다(analyze finding C7, 2026-08-28) — 008은 그 코드를 만들지 않으므로(Out of Scope), 인프라로 직접 보장 가능한 항목(스트림 지연 30초·일일 배치 1시간·환율 캐시 히트 1ms)만 008 tasks.md에서 다루고 나머지 두 항목은 001·006 완료 후 US5에서 함께 측정한다.

## Out of Scope

- 애플리케이션 로직 전부 (001~007)
- Kubernetes·클라우드 관리형 서비스·오토스케일링 (4~5주 규모에 과함, `arch/architecture.md §5`)
- Elasticsearch (헌법 V 금지)
- 발표용 서버 정확한 사양(vCPU·RAM) 확인 — 조달은 완료(2026-08-31, `pm`·`pma`), 사양 확인만 남음
