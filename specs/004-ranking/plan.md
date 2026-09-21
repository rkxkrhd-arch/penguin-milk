# Implementation Plan: 펭귄밀크 랭킹 · 라이벌 · 포트폴리오 · 채점 (004-ranking)

**Branch**: `004-ranking` (스펙 디렉터리. 작업 브랜치는 `gitlab-convention` `<type>-<jira>-<desc>`) | **Date**: 2026-09-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification `specs/004-ranking/spec.md` (checklist 2026-08-26 전 항목 통과, `NEEDS CLARIFICATION` 0건)

**baseline**: `origin/dev` `69897a8`(2026-09-02). 001(인증·환율 게이트·`AssetValuationService`·탈퇴)·002(종목 화면)·003(주문·비용·컷인 ①②④⑧) 백엔드와 001·002·003 프론트가 **머지되어 코드로 존재**한다. 이 plan은 004를 **그 위에 얹는 것**으로 세운다 — 003 rev2와 같은 방식. `main`에는 001 계약·스키마만 있으므로 구현 브랜치는 `origin/dev`에서 딴다.

**참고 문서**: `spec/plan.md §8·§9·§14`, `spec/features.md §8(RK)·§9(SC)`, `spec/screens.md S8·S9·§7`, `arch/architecture.md §1-2·§2-3·§3-3·§3-4·§8`, `arch/infra.md §5·§6·§10·§11`, `arch/api.md §0·§5·§6`, `.specify/memory/constitution.md` v1.0.2 III·V·VI·VII·IX.

**로컬 baseline 문서**: `specs/001-foundation/{spec,plan,research,data-model,schema.sql,contracts/openapi.yaml}` · `specs/003-trading/{plan,research,data-model,contracts/constants.md}` · `specs/007-pipeline/{plan,tasks,data-model}` · `specs/008-platform/{plan,contracts/compose-profiles.md}` — 전부 `origin/dev`에 존재.

## Summary

로그인 사용자가 헤더의 랭킹 버튼으로 **총 평가자산(원화) 기준 전체 순위**를 보고, 1위부터 이어 내려가는 목록과 화면에 고정된 내 순위 줄로 100등이어도 자기 자리를 찾는다. 각 행에 **확인율**이 병기되어 "확인 없이 번 사람"이 드러나되 정렬에는 관여하지 않는다. `+ 라이벌`로 최대 20명을 단방향 등록해 **나 + 라이벌만의 순위**를 따로 보고, 닉네임을 누르면 그 사람의 **포트폴리오**(비중·수익률·평가액 — 수량·주문 시각·체결 이력 없음)가 열린다. 주문은 **T+1 종가로 채점**되어 내 성적표에 확인 체크리스트·T+1 성과·누적 수익률·MDD·종목별 기여도가 쌓인다. 핵심 넷:

1. **점수는 계산하지 않는다** — `ranking:live` ZSET 점수는 001 `AssetValuationService.valuate()`(Java)와 007 `total_asset_krw`(Python, 같은 산식·같은 환율)에서만 나온다. 004는 **체결 직후 내 점수 1건**과 **매시 전체 재계산 + 스냅샷**을 더하고, 조회·정렬·라이벌 필터·복원을 만든다(R-01·R-02·R-06).
2. **동점 규칙은 애플리케이션에서** — ZSET 전량(사용자 수백)을 읽어 `자산 DESC → 확인율 DESC → 닉네임 ASC`로 정렬한다. 신규 사용자는 전부 ₩10,000,000 동점이라 Redis 순서로는 스펙을 못 지킨다(R-02).
3. **채점 엔진은 트리거와 분리** — `backend.scoring.ScoringEngine` 단일 모듈, 1차 트리거는 10분 폴링 하나(`@Scheduled`). `orders.scored_*`는 네이티브 UPDATE로 채워 003의 `@Immutable`을 유지한다(R-05).
4. **비노출은 DTO에서 끊는다** — 포트폴리오 응답 타입에 수량·평단·손익 분해 필드가 존재하지 않는다. 테스트가 응답 JSON에서 그 키의 부재를 단언한다(R-08).
5. **아무도 순위표에서 빠지지 않는다** — 계정이 생기는 순간(닉네임 확정 커밋 후) ZSET에 올리고, 그래도 빠진 사람은 랭킹을 여는 순간 자가 복구한다. 갓 가입한 사람이 자기 행을 못 보는 구멍을 닫는다(R-01, SC-001).

### 기술 접근 — 001·003 baseline 위에 얹는다

004는 **새 배포 단위·새 테이블·새 Flyway 버전·새 Kafka 토픽·컨슈머를 만들지 않는다.** 001 `com.penguinmilk.backend` 모듈러 모놀리스 안에서 `backend.ranking`(001이 `RankingBoard` 하나로 시작해 둔 패키지)을 **넓히고** `backend.scoring`을 **추가**한다.

| 004가 하는 일 | baseline과의 관계 |
| --- | --- |
| 랭킹 조회·동점 정렬·커서 페이지·라이벌 필터 | `ranking.RankingService` 신규. `RankingBoard`(001) 확장 — ZSET 읽기·`updated_at` |
| 가입·체결 직후 내 점수 갱신 · 매시 전체 재계산 · 읽기 시점 자가 복구 | `ranking.RankingRefresher` 신규. `RegistrationService`(001)·`OrderService.place()`(003)에 호출 1줄씩 additive |
| 스냅샷(매시·마감) · 복원 | `ranking.RankingSnapshotJob`·`RankingSnapshot` 엔티티 신규(테이블은 001 `ranking_snapshot`) |
| 라이벌 등록·해제·20 상한 | `ranking.RivalService`·`RivalController` 신규. `Rival`·`RivalRepository`(001) 그대로 + `findByUserId`, `UserRepository.findForUpdateById` additive |
| 포트폴리오 열람 · 성적표 · 컷인 ③⑤⑥⑦ | `ranking.PortfolioService`·`PortfolioController` 신규. `AssetValuationService`(001) **호출만**, `CutInRule`(003) enum 재사용 |
| T+1 채점 · 확인율 · MDD · 기여도 | `scoring.{ScoringEngine, T1ScoringTrigger, CheckRate, Scorecard}` 신규. `OrderRepository`(001·003)에 집계·네이티브 UPDATE 쿼리 additive |
| `GET /api/users/me/orders` | `scoring.MyOrdersController` 신규 — 계약 `MyOrder` 그대로. 003 `MyOrderResponse`(미사용·계약 불일치) 삭제 |
| 환율·현재가·캘린더·일봉 | `FxGate`·`QuoteService`·`MarketCalendarRepository`·`DailyPriceRepository`(001) 직접 호출. `fx_rate`·`price:*` 직접 접근 없음(ArchUnit) |
| Redis | `ranking:live`(기존) + **`ranking:updated_at`(신규 1키)** — `backend.ranking`만 만진다 |
| 스키마 | **변경 0.** `V1__baseline.sql`이 `ranking_snapshot`·`rival`·`orders.scored_*`·`idx_order_unscored`·`idx_ranksnap_*` 전부 보유 |
| HTTP 계약 | `specs/001-foundation/contracts/openapi.yaml`에 **이미 정의됨**(`GET /api/ranking`·`GET /api/ranking/search`·`GET /api/ranking/suggest`·`POST/DELETE /api/rivals`·`GET /api/users/{id}/portfolio`·`GET /api/users/me/orders`). 004는 구현 + 정합 2건 요청. 뒤의 검색 두 경로는 2026-09-04에 더했다(FR-024·025 · `S15P21E103-150`) |
| 프론트 | `app/ranking/page.tsx` 스텁 교체 + `app/portfolio/[userId]/page.tsx` 신규. `RankingDisclaimer`·`FxRateLabel`·`StaleFxBadge`·`RetryCard`·`AreaState`·`CutInLayer`·`qk.ranking/portfolio/orders`·`invalidateAfterTrade` **전부 이미 있음** — 배치·조립만 |

## Technical Context

**Language/Version**: Backend **Java 21 / Spring Boot 3.3.4**(`backend/build.gradle.kts`, dev에서 빌드·테스트 중) · Frontend **TypeScript 5 / Next.js 15 / React 19 / Tailwind CSS 4 + TanStack Query 5 + lucide-react + Pretendard**(001 T002·`-19`에서 확정, `frontend/package.json`) · Pipeline Python 3.12(007 — `jobs/stream_realtime.py`가 ZSET 쓰기 주체, 004 범위 밖)

**Primary Dependencies** (전부 baseline에 있음, **004 추가 의존성 0**):
- Spring Data JPA + Flyway · Spring Data Redis(`StringRedisTemplate` — `backend.ranking`만) · `spring-boot-starter-validation` · Spring Security(전 경로 `ROLE_USER` 기본) · springdoc-openapi(`RankingContractTest`) · Testcontainers(PostgreSQL 16.15·Redis 7.4.11, `PostgresRedisContainers`) · ArchUnit(`ConstitutionArchTest` — `ranking` 패키지는 이미 Redis 허용 목록) · Micrometer
- 스케줄: Spring `@Scheduled`(`@EnableScheduling` 설정 1개 추가 — 라이브러리 아님). ShedLock 등 잡 잠금 라이브러리 **추가하지 않음** — PostgreSQL `pg_try_advisory_xact_lock` 한 줄(R-06)
- 금액·비율: `java.math.BigDecimal` HALF_UP. 총 평가자산은 계산하지 않고 `AssetValuationService`에서 받는다
- 프론트 추가 패키지 0 — `localStorage`(컷인 하루 1회, R-10)는 브라우저 API

**Storage**:
- PostgreSQL 16 — `ranking_snapshot`(INSERT/READ) · `rival`(INSERT/DELETE) · `orders`(`scored_*` 네이티브 UPDATE, `saw_*`·`amount_krw` 집계 READ) · `users`(READ + 라이벌 상한 행 잠금) · `wallet`·`position`(`AssetValuationService` 경유 READ) · `market_calendar`·`daily_price`(T+1). **스키마 변경 0** — [data-model.md](./data-model.md)
- Redis 7 — `ranking:live` ZSET(READ/WRITE, `RankingBoard`) + **`ranking:updated_at`**(신규, TTL 없음, R-03 — `arch/infra.md §5` 표 +1행 docs MR). `price:*`·`fx:*` 직접 접근 없음
- 브라우저 `localStorage` — 컷인 표시 이력(`cutin:{key}:{date}`)

**Messaging**: **없음.** `order.placed` 컨슈머는 만들지 않는다(R-12 — 랭킹 재계산은 프로세스 내 `RankingRefresher`, 통계는 근거 FR 없음). 현재가·환율 트리거 재계산은 007 `stream-realtime`(Kafka `ingest.*` → ZSET, `data`·`full` 프로파일)이 이미 수행.

**Testing**: 돈 경로(랭킹 점수·확인율·T+1 성과율·MDD·기여도) → **테스트 선행**(헌법 IX, R-14): `RankingOrderingTest`·`CheckRateTest`·`ScoringEngineTest`·`ScorecardTest`(순수 단위) · `RivalServiceIT`·`RankingSnapshotJobIT`·`PortfolioPiiTest`(Testcontainers) · **`RankingConsistencyIT`**(FR-008 = NF-01, 지갑 == 랭킹 == 포트폴리오 원 단위, 체결 직후·환율 변경 후 — **머지 게이트**) · `RankingContractTest`(`ContractDocs`). seed 픽스처 `R__006_users.sql` 공유(001 `Nf01FxConsistencyIT`·003 `NfConsistencyIT`와 같음). UI는 [quickstart.md](./quickstart.md) 수동 시나리오. **돈 경로 MR 리뷰어 2명.**

**Target Platform**: Docker Compose `core` 프로파일만으로 개발·기동 — 스냅샷·채점 잡은 백엔드 `@Scheduled`라 008 `scheduler` 컨테이너 없이 돈다(헌법 추가 제약). 시세 틱 → 30초 반영은 `data` 프로파일(007 스트림)에서만 실제로 일어난다(R-15). blue/green 2인스턴스 동시 실행 안전(스냅샷 락·채점 멱등).

**Project Type**: web application — `backend/`(`backend.ranking` 확장 + `backend.scoring` 신규 + 001·003 파일 additive) · `frontend/`(`app/ranking`·`app/portfolio/[userId]`·`features/ranking`·`lib/ranking.ts`)

**Performance Goals** (`spec.md` SC, `arch/infra.md §10`): 랭킹 조회 p95 100ms(전량 ZREVRANGE + SQL 1회, 사용자 수백 — 페이지를 넘길 때마다 같은 비용이 한 번씩 더 든다, R-16) · 랭킹 진입 1초(SC-009) · 현재가·환율 갱신 → 30초 반영(SC-003, 007 5초 마이크로배치) · 라이벌 등록·해제·탭 전환 1초(SC-006, mutation 후 즉시 무효화) · 종가 확정 → 1시간 내 채점(SC-007, 10분 폴링)

**Constraints**: 기준 통화 KRW, 랭킹 행 자산은 원화만 · 총 평가자산·환율은 `AssetValuationService`/`FxGate` 단일 경유(헌법 III, ArchUnit) · 새 테이블·Kafka 토픽·이벤트 금지, 확인율은 `orders.saw_*` 집계, 컷인은 상수 맵(헌법 V) · DB·Redis 저수준 접근은 리포지토리·`ranking` 패키지만, 컨트롤러는 서비스만 주입(헌법 VI) · 채점 엔진 ≠ 트리거(헌법 VI·SC-01) · 타인 포트폴리오에 실명·이메일·프로필·주문 시각·체결 이력·수량 없음(헌법 VII·FR-015) · 친구·팔로우·채팅·댓글·비공개 토글·벤치마크 없음(FR-013·017·023) · 한 페이지 30행·상한 50·라이벌 20·시드 ₩10,000,000은 상수(§14·Assumptions)

**Scale/Scope**: 사용자 수백(+ seed 3) · 종목 48 · 주문 사용자당 수십 건 · 스냅샷 시간당 사용자 수 행(6주 ≈ 1,000행/사용자) · 화면 2(S8 랭킹·S9 포트폴리오) + 성적표·주문 목록 섹션 · API 5 operation

## Constitution Check

*GATE: Phase 0 전 통과 필수. Phase 1 설계 후 재점검.* 기준 `.specify/memory/constitution.md` v1.0.2. 004는 **돈 경로 스펙**(랭킹 점수·확인율·손익)이라 III·V·VI·VII·IX·워크플로가 정면 적용된다.

| # | 게이트 (예/아니오) | 판정 | 근거 |
| --- | --- | --- | --- |
| I | 모든 코드가 `spec.md` FR을 구현하고 FR에 `spec/features.md` ID가 병기되는가 | ✅ 예 | `FR-001 (RK-01)` 형식. 컨슈머·통계·비공개 토글 등 FR 없는 것은 만들지 않음(R-12). 코드 MR에 `spec.md` 변경을 섞지 않음 |
| I | 계약(`openapi.yaml`)이 진실이고 어긋나면 계약 정정이 먼저인가 | ✅ 예 | `MyOrder` DTO를 계약에 맞춤(R-11). 정합 2건은 001 계약 docs MR로([contracts/README.md](./contracts/README.md) §2) |
| II | 정보 위계 | N/A | 3급 지표 화면 없음. 랭킹·포트폴리오에 재무 지표 없음 |
| **III** | 랭킹 총 평가자산이 `getUsdKrwRate()` 하나를 거친 값인가 | ✅ 예 | 004는 총자산을 계산하지 않는다 — `AssetValuationService.valuate()`(FxGate 1회) 또는 007 `total_asset_krw`(`fx:usdkrw:last` 읽기)만. `fx_rate`·`fx:*` 접근 0 — `ConstitutionArchTest.fxTableAccessOnlyInFxPackage` |
| **III** | 랭킹 총 평가자산과 지갑 총 평가자산이 같은 환율이고 NF-01 테스트가 증명하는가 | ✅ 예 | FR-008. `RankingConsistencyIT` — 지갑·랭킹·포트폴리오 세 응답 + ZSET 점수 원 단위 일치, 체결 직후·환율 변경 후 재검증. 머지 게이트 |
| III | stale이 매매·조회를 막지 않는가 | ✅ 예 | 헤더 `⚠`만(FR-004). `FX_UNAVAILABLE`은 `fx: null`로(계약 정합 ②) — 국내 보유자 랭킹이 죽지 않음 |
| IV | LLM 의존이 없는가 | ✅ 예 | 004 범위에 LLM·임베딩 없음 |
| **V** | 새 테이블·Kafka 토픽·이벤트를 만들지 않는가 | ✅ 예 | 스키마 변경 0. `ranking_snapshot`·`rival`·`orders.scored_*`는 001이 만들어 둔 것. Kafka 컨슈머 없음(R-12) |
| **V** | 확인율이 `Order.saw*` 4컬럼 집계이고 컷인이 상수 맵인가 | ✅ 예 | R-04 SQL 집계, 파생 값 저장 안 함. 컷인 ③⑤⑥⑦은 003 `CutInRule` enum 재사용, 표시 이력은 localStorage(R-10) — 테이블·Redis 키 추가 없음 |
| V | 라이벌이 필터일 뿐 소셜 그래프가 아닌가 | ✅ 예 | FR-012·013. 별도 ZSET·알림·수락 없음. 같은 정렬 목록의 필터(R-02) |
| V | ES·MSA 금지 | ✅ 예 | 모놀리스 안 패키지 2개 |
| **VI** | DB·Redis 조회가 리포지토리 계층(+`fx`·`quote`·`ranking`)에만 있는가 | ✅ 예 | Redis는 `backend.ranking.RankingBoard`만(ArchUnit 허용 목록에 이미 있음). `scoring`은 JPA 리포지토리만. 어드바이저리 락·채점 UPDATE는 리포지토리 `@Query` |
| VI | 컨트롤러가 리포지토리를 직접 주입받지 않는가 | ✅ 예 | `RankingController`·`RivalController`·`PortfolioController`·`MyOrdersController`는 서비스만 — `controllersDoNotInjectRepositories` |
| **VI** | 채점 엔진이 트리거와 분리되는가 | ✅ 예 | `ScoringEngine.scoreT1()` ↔ `T1ScoringTrigger`(`@Scheduled`). 2차 즉시 채점은 트리거만 추가(FR-018, SC-01) |
| VI | `getUsdKrwRate(at?)`·`wallet.kind`를 건드리지 않는가 | ✅ 예 | 호출만. `RankingBoard.KEY`는 2차에 kind 접미 자리 |
| **VII** | 포트폴리오 열람에 실명·이메일·프로필·주문 시각·개별 체결 이력·수량이 없는가 | ✅ 예 | FR-015. `Portfolio` DTO에 해당 필드가 **존재하지 않음**. `PortfolioPiiTest`가 JSON 키 부재 단언(SC-005). 성적표·주문 목록은 본인만 |
| VII | 탈퇴 시 ZSET 엔트리·나를 등록한 라이벌이 지워지는가 | ✅ 예 | 001 `WithdrawalService`가 이미 함. 004는 ZSET에 남은 유령 멤버를 조회 시 건너뛰고 ZREM(R-02) |
| I·IX | 스펙이 "랭킹에 포함된다"고 못 박은 신규 사용자가 실제로 포함되는가 | ✅ 예 | 가입 커밋 후 등재 + 읽기 시점 자가 복구(R-01). `RegistrationRankingIT`가 증명. 이 게이트가 없던 초안은 갓 가입한 사람이 자기 행을 못 봤다(analyze G1) |
| VIII | 도메인 `토픽`과 Kafka 토픽 구분 | ✅ 예 | 004 코드에 Kafka 없음 |
| **IX** | 돈 경로 변경에 테스트가 선행되는가 | ✅ 예 | R-14 표. 실패 상태로 먼저 커밋(001 관례) |
| **IX** | NF-01 실패가 머지를 차단하는가 | ✅ 예 | `RankingConsistencyIT` = `./gradlew check` 필수, Jenkins `test` 스테이지 |
| 추가 | `spec/plan.md §14`와 다른 상수가 코드에 없는가 | ✅ 예 | 시드·라이벌 20은 `Constants`(001) 재사용. 페이지 30·상한 50·cron은 스펙 Assumptions 값 |
| 추가 | `core` 프로파일만으로 기동·개발되는가 | ✅ 예 | 스케줄 잡은 `@Scheduled`(008 `scheduler` 불필요), Kafka 의존 없음. 30초 틱 반영만 `data`에서(R-15) |
| 워크플로 | 돈 경로 MR 리뷰어 2명, 코드 MR에 `spec.md` 안 섞음, 001·003 파일 변경은 additive + 오너 리뷰 | ✅ 예 | 프로세스. §"001·003·007 조율" 참조 |

**결과: 모든 게이트 통과. Complexity Tracking 비어 있음.**

## Project Structure

### Documentation (this feature)

```text
specs/004-ranking/
├── plan.md              # 이 파일
├── research.md          # Phase 0 — R-01~R-15 (ZSET 쓰기 주체 · 동점 정렬 · 채점 엔진 · 복원 · 컷인 저장 · 계약 정합)
├── data-model.md        # Phase 1 — 스키마 변경 0. 테이블·Redis 키별 읽기/쓰기, additive 코드, 파생 값 식
├── contracts/
│   ├── README.md            # HTTP 표면은 001 openapi.yaml — 구현 5 operation + 정합 요청 2건(+선택 1)
│   └── internal.md          # Redis 키 계약(ranking:live·updated_at, 007 1줄) · 스케줄 잡 · 컷인 localStorage · 상수
├── quickstart.md        # Phase 1 — US1~US5 + NF-01 + 복원 + 검산 벡터
├── checklists/requirements.md
└── tasks.md             # Phase 2 — /speckit-tasks (이 명령은 만들지 않음)
```

### Source Code (repository root) — `origin/dev` baseline 위 델타

```text
backend/src/main/java/com/penguinmilk/backend/
├── ranking/                          ← 001이 RankingBoard 하나로 시작한 패키지. 004가 주인
│   ├── RankingBoard                  # (001) 확장: all()·putAll()·updatedAt() + put이 ranking:updated_at SET (R-01·R-03)
│   ├── RankingService                # ZSET 전량 + users·확인율 조인 → 정렬(자산↓·확인율↓·닉네임↑) → 커서 페이지 + me · 라이벌 필터 · 복원 (R-02·R-06·R-16)
│   ├── RankingController             # GET /api/ranking?tab= · /search?q= · /suggest?q= (FR-024·025)
│   ├── RankingSearch                 # 순수 함수 — 닉네임 부분 일치·상한 20. 순위는 다시 매기지 않는다 (FR-024)
│   ├── RankingRefresher              # refresh(userId)·refreshAll() — valuate() → RankingBoard.put. 실패는 로그, 이전 점수 유지 (R-01)
│   ├── RankingSnapshotJob            # @Scheduled 매시·KR 15:31·US 16:01 — 락 → refreshAll → snapshot INSERT (R-06)
│   ├── RankingSnapshot · RankingSnapshotRepository   # ranking_snapshot 매핑(테이블 기존) + tryLockSnapshotJob (네이티브 1개)
│   ├── RivalService · RivalController                # POST/DELETE /api/rivals — 자기 자신·20 상한·멱등 (R-07)
│   ├── PortfolioService · PortfolioController        # GET /api/users/{id|me}/portfolio — valuate() 깎기 · 성적표 · 컷인 ③⑤⑥⑦ (R-08·R-09·R-10)
│   └── dto/                          # RankingResponse·RankingRowDto·UserSearchResponse·UserSuggestResponse·PortfolioResponse·ScorecardDto·CutInDto — openapi 스키마와 1:1
├── scoring/                          ← 004 신규 — 채점 엔진 단일 모듈 (SC-01, 헌법 VI). Redis 접근 없음
│   ├── ScoringEngine                 # scoreT1(): 미채점 → 시장 현지 날짜 → 다음 거래일 → daily_price → 네이티브 UPDATE (R-05)
│   ├── T1ScoringTrigger              # @Scheduled(fixedDelay ${penguin.scoring.interval:PT10M}) → engine (트리거만)
│   ├── CheckRate                     # Σsaw ÷ (n×4) 순수 함수 (R-04)
│   ├── Scorecard                     # 누적 수익률·MDD(일별 접기)·기여도 순수 함수 (R-09)
│   ├── MyOrdersService · MyOrdersController          # GET /api/users/me/orders — 계약 MyOrder 그대로 (R-11)
│   └── dto/MyOrder                   # {orderId, executedAt, company, side, qty, priceLocal, saw, t1}
├── wallet/OrderRepository            # (001·003) + checkRateInputsAll/(userId) · tradedAmountByCompany · findByScoredAtIsNull… · scoreT1(네이티브) · findByUserIdAndSideAndExecutedAtAfter
├── wallet/Order                      # (001) + getScoredAt·getScoreCloseLocal·getScoreReturn 게터 (@Immutable 유지)
├── user/UserRepository               # (001) + @Lock findForUpdateById
├── user/RivalRepository              # (001) + findByUserId
├── user/RegistrationService          # (001) 닉네임 확정 커밋 후 rankingRefresher.refresh(userId) 1줄 — 신규 가입자 등재
├── company/CompanyRepository         # (001·002) + findByMarket — 컷인 ⑦ 시장 평균
├── order/OrderService                # (003) place() 커밋 후 랭킹 갱신 1줄 (컷인 판정이 부른 valuate() 값 재사용)
├── order/dto/MyOrderResponse         # (003) 삭제 — 계약 불일치·참조처 0
└── common/config/SchedulingConfig    # @EnableScheduling (신규)

backend/src/test/java/com/penguinmilk/backend/
├── ranking/RankingOrderingTest · RivalServiceIT · RankingSnapshotJobIT · PortfolioPiiTest · RankingContractTest
├── ranking/RankingConsistencyIT      # ★ NF-01 머지 게이트 — 지갑 == 랭킹 == 포트폴리오 == ZSET
└── scoring/CheckRateTest · ScoringEngineTest · ScorecardTest

frontend/src/
├── app/ranking/page.tsx              # (001 스텁) → S8: 탭·헤더(갱신 HH:MM·FxRateLabel·StaleFxBadge·라이벌 N명)·표·····RankingDisclaimer
├── app/portfolio/[userId]/page.tsx   # S9 (`me` 허용): 닉네임·순위·RivalButton·총자산·수익률·확인율·HoldingsList · 본인: Scorecard → MyOrdersList · CutInLayer
├── lib/ranking.ts                    # useRanking(tab, {refetchInterval: 30s}) · usePortfolio(id) · useMyOrders(page) · useRivalMutation — qk.ranking/portfolio/orders (이미 있음)
├── lib/format.ts                     # (001) + formatPct · formatSignedPct — 004 화면 숫자는 대부분 %
├── features/ranking/
│   ├── RankingTable.tsx · RankingRow.tsx   # 1~3위 accent · 내 행 하이라이트 · 확인율 <30 흐림 · null → —
│   ├── RivalButton.tsx                     # + 라이벌 ↔ ✓ 라이벌, 409 message 인라인 (toast 금지)
│   ├── HoldingsList.tsx · Scorecard.tsx · MyOrdersList.tsx
│   └── RankingHeader.tsx
├── features/trade/CutInLayer.tsx     # (003) + useCutInOnce(key) — localStorage 하루 1회 (R-10)
└── components/shell/                 # (001) RankingDisclaimer·FxRateLabel·StaleFxBadge·RetryCard — 배치만, 변경 0

seed/                                 # R__006_users.sql 그대로. 004 테스트 픽스처는 테스트 안에서 INSERT — 새 seed 파일 없음
jobs/stream_realtime.py               # (007) process_batch() 끝 ranking:updated_at SET 1줄 — 007 오너 MR (contracts/internal.md §1)
```

**Structure Decision**: web application. 004는 001 모듈러 모놀리스 안에서 **`backend.ranking` 확장 + `backend.scoring` 추가**, 새 배포 단위·패키지 루트 없음(헌법 V). Redis를 만지는 코드는 `ranking` 한 패키지(ArchUnit이 이미 허용), 돈 산식(확인율·T+1·MDD·기여도)은 `scoring`의 순수 함수에 모아 테스트 선행이 쉽게. 총 평가자산·환율은 001의 단일 통과 지점을 **호출만** 한다(헌법 III·VI). 프론트는 001 셸이 만들어 둔 컴포넌트·쿼리 키를 배치·조립하고 화면 2개와 훅 파일 1개를 더한다.

## Complexity Tracking

*Constitution Check 위반 없음 → 비어 있다.*

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ----------------------------------- |
| — | — | — |

## Phase 0 — Outline & Research

산출물: [research.md](./research.md). R-01 ~ R-15. 남은 `NEEDS CLARIFICATION` 0건. `arch/architecture.md §8`의 남은 결정 "ZSET 갱신 주기"는 008 clarify(2026-08-28, 5초 마이크로배치)와 007 구현(T040)으로 이미 닫혀 있음을 확인.

핵심 결정 요약:
- **R-01 ZSET 쓰기 주체** — 007 스트림(현재가·환율 트리거, `data`) + 001 seed + **004 체결 직후 1건·매시 전체**. 004는 점수를 계산하지 않고 `valuate()` 값을 올린다. 컨슈머 없음
- **R-02 조회** — 전량 `ZREVRANGE` + 애플리케이션 정렬(동점: 확인율↓·닉네임↑). 라이벌 탭은 같은 목록의 필터. 유령 멤버는 건너뛰고 ZREM
- **R-03 갱신 시각** — Redis `ranking:updated_at` 1키. 007 한 줄 요청, infra §5 표 +1
- **R-04 확인율** — `orders.saw_*` SQL 집계, 0건 `null`
- **R-05 채점** — `ScoringEngine` + 10분 폴링 트리거, 시장 현지 날짜 → 다음 거래일 → `daily_price`, 네이티브 UPDATE(`@Immutable` 유지), 잠금 없이 멱등
- **R-06 스냅샷·복원** — 매시 + KR/US 마감 cron, 어드바이저리 락, 스냅샷 전 전체 재계산. 복원은 `ZCARD == 0` 읽기 시점에 최신 배치로(Redis가 비면 `price:*`도 없어 재계산 불가 → 스냅샷이 유일한 경로)
- **R-07 라이벌** — 내 `users` 행 잠금으로 20 상한 직렬화, 재등록 멱등 201, `RIVAL_SELF`·`RIVAL_LIMIT`(기존 코드)
- **R-08 포트폴리오** — `valuate().positions`를 `{company, weightPct, returnPct, valueKrw}`로 깎아서. 본인만 성적표·컷인
- **R-09 성적표** — MDD는 스냅샷 일별 마지막 값, 기여도는 `매도−매수+현재 평가액`(현금흐름 기준, 실현+미실현 한 번에)
- **R-10 컷인 ③⑤⑥⑦** — 003 `CutInRule` 재사용, "하루 1회"는 프론트 localStorage(003 미결 ⚠ 해소)
- **R-11 `/api/users/me/orders`** — 004 소유, DTO = 계약, 003 `MyOrderResponse` 삭제
- **R-12 Kafka 컨슈머 안 만듦** · **R-13 프론트 조립** · **R-14 테스트 선행 표** · **R-15 프로파일별 30초 반영 책임**

## Phase 1 — Design & Contracts

산출물: [data-model.md](./data-model.md), [contracts/README.md](./contracts/README.md), [contracts/internal.md](./contracts/internal.md), [quickstart.md](./quickstart.md).

- **data-model.md** — **스키마 변경 0.** (1) 테이블·Redis 키별 004의 읽기/쓰기와 근거 컬럼 (2) 001·003 파일에 더하는 additive 코드(`RankingBoard` 확장, `OrderRepository` 쿼리 4+1, `UserRepository`·`RivalRepository` 1개씩, `OrderService` 1줄, `MyOrderResponse` 삭제, `CutInLayer` 훅, `SchedulingConfig`) (3) `RankingSnapshot` 매핑 (4) 쓰기 규칙(ZSET 4경로·스냅샷·T+1·라이벌) (5) 파생 값 식 표 (6) seed 픽스처 대조표(penguin1 확인율 66.67%, 스냅샷 목 = 복원 기대값).
- **contracts/README.md** — 004 HTTP 표면은 001 `openapi.yaml` 7 operation(2026-09-04 검색 2경로 추가). **정합 요청**: ① `POST /api/rivals` 409 "이미 등록됨" 삭제(멱등 201) ② `Ranking.fx` nullable(`Wallet.fx`와 같은 규칙 — 환율 성공값 전무 시 국내 보유자 랭킹이 죽지 않게) ③(선택) `503` 선언. `RankingContractTest`로 검증.
- **contracts/internal.md** — `ranking:live`·`ranking:updated_at` 쓰기 주체 계약(007 1줄 포함), 스케줄 잡 2개(cron·락·멱등), 컷인 localStorage 키, 컷인 ③⑤⑥⑦ 판정 입력, 상수 위치.
- **quickstart.md** — US1~US5 절차 + NF-01(`RankingConsistencyIT`) + 복원 + 검산 벡터 표.

### Post-Design Constitution Re-Check

Phase 1 설계가 게이트를 새로 위반하지 않는다:
- 총 평가자산·환율은 여전히 `AssetValuationService`·`FxGate` **호출만**(III). `Ranking.fx` nullable 요청은 stale/불가 상태를 정직하게 드러내는 쪽이라 III을 강화한다.
- 스키마 변경 0, Redis 키 +1(`ranking:updated_at`, 소유 패키지 `ranking`), 테이블·토픽·이벤트 0(V). 컷인 이력은 서버에 없다(V·VI).
- 모든 저수준 접근이 리포지토리 `@Query`와 `RankingBoard`에 있고 컨트롤러는 서비스만 본다(VI). 엔진·트리거 분리 유지(VI).
- `Portfolio` DTO가 비노출 필드를 갖지 않고 테스트가 부재를 단언한다(VII).
- `data-model.md`가 `spec.md`를 고치지 않는다. 001·003 파일 변경은 additive 코드.
- `Complexity Tracking` 여전히 비어 있음.

**재점검 결과: 통과.**

## 001 · 003 · 007 · 기획 문서 조율 (research.md 상세)

| 항목 | 상태 | 처리 |
| --- | --- | --- |
| `RankingBoard`·`Rival`·`RivalRepository`·`ranking_snapshot`·`orders.scored_*`·`idx_order_unscored` | **존재·머지됨**(001) | 004가 확장·사용. 새로 만들지 않음 |
| `AssetValuationService.valuate()` 손익 분해·`positions`·`weightPct` | **완성됨**(001 T054 반영, dev) | 호출만 |
| `OrderRepository`·`UserRepository`·`RivalRepository`·`CompanyRepository` 쿼리 추가 | 001·002 소유 파일 | additive. 004 코드 MR에 포함 + 오너 리뷰 |
| `RegistrationService`에 가입 후 랭킹 등재 1줄 | 001 소유 | additive, `afterCommit`. **신규 가입자가 순위표에서 빠지는 구멍을 막는다**(analyze G1) |
| `OrderService.place()`에 `rankingRefresher.refresh()` 1줄 | 003 소유 | additive, 커밋 후·이벤트 옆. 컷인 판정이 이미 부른 `valuate()` 값을 재사용. 003 오너 리뷰 |
| `frontend/src/lib/format.ts`에 퍼센트 포맷 2개 | 001 소유 | additive. 004 화면 숫자가 대부분 % |
| `order/dto/MyOrderResponse` 삭제 | 003 소유, 미사용(T056 보류) | 004 코드 MR. 003 오너 승인 |
| `CutInLayer`에 `useCutInOnce` | 003 소유 | additive. 003 T064 ⚠("하루 1회 저장 위치 미정") 해소 — 003 오너 확인 |
| 001 `openapi.yaml` 정합 4건 | 계약 | **001 계약 docs MR**(스펙 오너 승인). `Ranking.fx` nullable은 **US1 착수 전** 머지가 필요하다(analyze O1). 머지 후 `pnpm gen:api` |
| `spec.md` 문구 정정 2건 — FR-006 프로파일 조건, Key Entities RankingSnap 귀속 | spec | **docs MR, 스펙 오너 승인**. 구현 비차단(analyze U1·T1) |
| `jobs/stream_realtime.py` `ranking:updated_at` SET | 007 소유 | **007 코드 MR 1줄.** 전까지 `updatedAt`은 004 갱신만 반영 |
| `arch/infra.md §5` Redis 키 표 +1 · `arch/architecture.md §8` ZSET 주기 체크 | 기획 문서 | docs MR. 008 data-model §3 키 수는 008 오너 |
| 001 US4 프론트 `RequireAuth`(T067)·`useRequireLogin`(T068) | **미착수** | 004는 `useAuth()` + `auth:required`로 가드, 머지되면 교체 |
| 001 `FxRateLabel`·`StaleFxBadge`·`RankingDisclaimer`·`RetryCard` | 존재 — "004 화면 배치만 남음"(001 T055·T060) | 004가 S8·S9에 배치 |
| 007 시세 틱(`data` 프로파일) | 007 T040 완료 | `core`에서는 틱 없음 — FR-006 시연은 quickstart US2 절차(R-15) |
| Jira 이슈·브랜치 | 미정 | 유저 스토리 단위 이슈 5개(`[RK-01]…`), 코드 MR은 `feat-S15P21E103-<n>-004-…` from `origin/dev`, 돈 경로 리뷰어 2명 |

## Phase 2 — Tasks ([tasks.md](./tasks.md), 2026-09-02 생성 · analyze 반영)

70개 태스크. Setup(T001~T006, 계약 정정을 US1 차단 항목으로 앞세움) → Foundational(T007~T018, 리포지토리·`RankingBoard`·`RankingRefresher`·가입 등재 훅) → US1(T019~T028) → US2(T029~T033, NF-01 게이트) → US3(T034~T042) → US4(T043~T049) → US5(T050~T064) → Polish(T065~T070, 007 요청·기획 문서·spec 정정·성능 실측). 각 US는 **테스트 태스크 → 구현 태스크** 순(헌법 IX).

`/speckit-analyze`(2026-09-02) 권장사항을 전부 반영했다 — 신규 가입자 등재(G1), 계약 정정 순서(O1), `CompanyRepository.findByMarket`(I1), 헤더 환율 중복 제거(D1), 퍼센트 포맷(A1), 아키텍처 문서 갱신(I2), 성능 측정(C1), 엣지 테스트(C2), 체결 경로 중복 계산(E1), spec 문구(U1·T1), `Ranking.me` 계약 문구(U2). 상세는 `tasks.md` 머리말 표.
