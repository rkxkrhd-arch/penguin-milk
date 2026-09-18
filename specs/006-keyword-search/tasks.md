---

description: "Task list for 006-keyword-search implementation"
---

# Tasks: 펭귄밀크 뉴스 키워드 검색 (006-keyword-search)

**Input**: Design documents from `/specs/006-keyword-search/` — spec.md(FR-001~016 · SC-001~007) · plan.md · research.md(R-01~R-10) · data-model.md · contracts/search-matching.md · quickstart.md

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: 006은 **돈 경로가 아니다**(조회 전용). 헌법 IX의 "테스트가 구현 앞에" 의무 대상은 아니다. 그러나 이 기능의 게이트 둘 — **SC-002 매칭 정확도**와 **SC-007 중복 0건** — 은 테스트를 먼저 쓴다. R-03이 "임계값의 진실은 `SearchMatchingIT`"라고 정했으므로 그 테스트가 구현보다 먼저 없으면 임계값에 근거가 없다. 나머지 테스트는 구현 태스크에 묶는다. UI는 quickstart 수동 시나리오로 대체(헌법 IX).

**Organization**: Phase는 유저 스토리 단위. Jira 매핑 —

| Phase | 스토리 | Jira |
| --- | --- | --- |
| 1·2 | Setup · Foundational | `S15P21E103-124`에 포함(US1 선행) |
| 3 | US1 키워드로 토픽을 찾는다 (P1) 🎯 MVP | **`S15P21E103-124`** [NW-21] |
| 4 | US2 기간·국가·업종으로 좁힌다 (P2) | **`S15P21E103-125`** [NW-23] |
| 5 | US3 키워드가 언제 떴는지 본다 (P2) | **`S15P21E103-126`** [NW-25] |
| 6 | US4 못 찾았을 때 (P3) | **`S15P21E103-127`** [NW-28] |
| 7 | Polish · 진입점 | 해당 스토리 이슈에 분산 |

문서 작업(plan·tasks)은 **`S15P21E103-110`**. 마이그레이션 절차 문제는 **`S15P21E103-123`**(006 범위 밖).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1~US4)
- 경로는 저장소 루트 기준. 백엔드 패키지 루트 `backend/src/main/java/com/penguinmilk/backend/` = `B/`, 테스트 루트 `backend/src/test/java/com/penguinmilk/backend/` = `BT/`, 프론트 `frontend/src/` = `F/`

## Path Conventions

- Web app (plan.md): `backend/`(Spring Boot 3.3.4 · Java 21) · `frontend/`(Next.js 15 · React 19 · TS 5 · Tailwind 4) · `seed/`(Flyway `R__` 목 데이터)
- 스키마 진실 `specs/001-foundation/schema.sql`, 계약 진실 `specs/001-foundation/contracts/openapi.yaml`

## ⛔ 태스크로 만들지 않는 것

계획이 이미 결정한 제외 항목이다. 여기 있는 것을 태스크로 추가하려면 plan을 먼저 고친다.

| 하지 않을 것 | 근거 |
| --- | --- |
| 스키마 추가·변경 | 006은 테이블·컬럼을 만들지 않는다(data-model.md) |
| `GET /api/search`·`SearchResult` 계약 정의 | 001 `openapi.yaml`에 이미 있다 |
| 자모 분해 구현 | `B/common/text/Jamo` 재사용(001 T016·계약 `jamo-decomposition.md`) |
| 목 사전 신규 작성 | `seed/R__004_topics.sql`이 이미 있다 → T001은 **확인**이다 |
| `topic.title` trigram 인덱스 | R-06 — 1차 제외. 절차 문제는 `S15P21E103-123` |
| 검색어 자동완성·최근 검색어·인기 검색어 | 스펙 Out of Scope(헌법 I) |
| `search`에서 직접 환율 환산 | R-08 — ArchUnit이 막는다 |

---

## Phase 1: Setup (공통 준비)

**Purpose**: 006이 기대는 전제를 확인하고 응답 타입·프론트 골격을 놓는다. 코드 로직 없음.

- [x] T001 목 사전 커버리지 확인 — `seed/R__004_topics.sql`(001 T026)이 SC-002 다섯 시나리오를 덮는지 대조하고 결과를 `specs/006-keyword-search/research.md` "미해결" 절에 표로 기록한다. 확인 항목: ① `반도`→`반도체` 부분 일치 ② `반도채` 오타 ③ `fed`·`semiconductor` 별칭 ④ 업종명 `반도체` ⑤ **대표 키워드에 없고 `topic.title`에만 있는 표현**. ⑤가 비어 있으면 seed 보강이 필요한데 `seed/`는 **001 소유 파일이므로 별도 MR**로 낸다(코드 MR에 섞지 않는다, 헌법 I). **새로 만드는 태스크가 아니라 확인하는 태스크다**
- [x] T002 [P] `B/search/dto/` — 001 계약을 그대로 옮긴 응답 record: `SearchResponse`(계약 `SearchResult`) · `KeywordChipDto` · `SearchItemDto`(`TopicRow` + `articleHighlight`) · `DailyPointDto` · `CompanyShortcutDto`. **계약을 재정의하지 말고 필드·필수 여부를 `openapi.yaml`에서 그대로 베낀다**. 국가 배지는 002 `company/Countries`를 쓴다(자기 것을 또 만들면 springdoc이 `Country_1`을 생성해 계약 스키마가 갈린다)
- [x] T003 [P] `F/lib/queryKeys.ts`에 `search` 키 추가 + `F/lib/search.ts` — `useSearch(q, filters)` TanStack Query 훅 골격. 타입은 `F/api/schema.d.ts`(`pnpm gen:api` 생성물)에서 가져온다

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 매칭 엔진과 업종 매핑. **이 Phase가 끝나기 전에는 어떤 스토리도 시작할 수 없다** — 네 스토리가 전부 매칭 키워드 집합을 입력으로 쓴다(R-04).

**⚠️ CRITICAL**: T006·T007(순수 매칭 로직)이 이 기능의 핵심 난이도다. DB 없이 빠르게 돌 수 있어야 한다.

- [x] T004 `B/company/Industries.java` — 업종 한글명 ↔ 코드 6쌍(`반도체`↔`semiconductor` · `자동차`↔`auto` · `석유`↔`oil` · `금융`↔`finance` · `통신`↔`telecom` · `신재생`↔`renewable`). 값은 `schema.sql`의 `industry` CHECK 제약과 같아야 한다. **`search`가 아니라 `company`에 두는 이유**: 업종은 종목의 속성이고 002 스크리너·005 지구본·006 검색이 함께 쓴다. `company/Countries.java`의 주석이 경고하는 상황("남이 자기 것을 또 만들면 계약 스키마가 갈린다")을 반복하지 않는다. `Countries`와 같은 미결도 물려받는다 — 도메인 패키지에 `topic`이 생기면 둘을 함께 옮길지 팀이 정한다 (R-07)
- [x] T005 [P] `BT/company/IndustriesTest.java` — 6쌍 왕복, 목록에 없는 이름은 빈 값, `schema.sql` CHECK의 6개와 코드가 일치하는지
- [x] T006 `B/search/KeywordMatcher.java` — **DB를 모르는 순수 클래스**. `contracts/search-matching.md` §1 정규화(trim → 연속 공백 축약 → 소문자 → 공백 분리) · §2 자모 변환(한글 음절이 하나라도 있는 단어만 `Jamo.decompose`, 없으면 원문) · §5 정렬(완전 → 접두 → 부분 → 유사도 → `doc_freq`) · 2자 미만 거부 판정. **DB 접근 금지**(헌법 VI·R-09)
- [x] T007 `BT/search/KeywordMatcherTest.java` — 단위. **Testcontainers 없이 돌아야 한다**. 정규화 표 전부, `Fed`→`fed`(별칭 조회가 소문자를 기대), 한글 없는 단어는 자모 변환하지 않음, 다중 단어 분리, 정렬 순서, 2자 미만·공백만 거부
- [x] T008 `B/search/SearchRepository.java` — **1단계 쿼리만**(R-04): `keyword`(부분 일치 `ILIKE` + 자모 유사 `similarity`) ∪ `keyword_alias`(완전 일치) → 매칭 키워드 ID·`term`·`doc_freq`·유사도, 상위 10. 별칭이 `company_id`면 종목 후보로 따로 반환. `pg_trgm` GIN 인덱스(`idx_keyword_term_trgm`·`idx_keyword_jamo_trgm`)를 타야 한다. **네이티브 SQL은 이 클래스에만**(헌법 VI)
- [x] T009 `B/search/SearchController.java` + `B/search/SearchService.java` 골격 — `GET /api/search`, `security: []`(비로그인, FR-013). 2자 미만·공백만은 400 `VALIDATION`(FR-001, 계약 `minLength: 2`). 이 단계의 서비스는 매칭 키워드만 채우고 나머지 필드는 빈 값으로 둔다. 조회 실패는 전역 핸들러가 503 + `retryable`로 낸다 — **서비스에 try/catch를 두지 않는다**(R-06·001 T012)

**Checkpoint**: `q=반도`로 부르면 매칭 키워드가 나오고, `q=반`은 400이다. 결과 목록은 아직 비어 있다.

---

## Phase 3: User Story 1 - 키워드로 토픽을 찾는다 (Priority: P1) 🎯 MVP — Jira `S15P21E103-124`

**Goal**: 검색어로 토픽 목록·매칭 칩·공출현 칩·종목 바로가기를 낸다. 006은 엔드포인트가 하나이고 US2~US4는 이 응답에 필드를 더하므로, **이 스토리만으로 검색이 동작한다.**

**Independent Test**: 목 사전으로 `반도` 입력 → `반도체` 연결 토픽이 최신순, `반도채` → 같은 결과, `Fed` → `금리` 토픽, `엔비디아` → 종목 행 + 관련 토픽, 결과 클릭 → 레포트 라우트 이동.

### Tests for User Story 1 (게이트 — 먼저 작성, 실패 확인)

> **이 둘은 구현보다 먼저 쓰고 실패하는 상태로 커밋한다.** R-03이 임계값의 진실을 T010에 두었기 때문에, T010이 없으면 임계값 0.4에 근거가 없다.

- [x] T010 [P] [US1] `BT/search/SearchMatchingIT.java` — `contracts/search-matching.md` §4 표를 그대로 단언한다. `반도`→`반도체` 포함 · `반도채`→`반도체` 포함 · **`금리`→`거리` 제외(반례)** · `fed`→`금리` 포함 · `semiconductor`→`반도체` 포함(외국 토픽) · 업종명 `반도체`→업종 토픽 포함 · 제목에만 있는 표현 포함. 반례가 없으면 "임계를 0으로" 같은 엉터리 해결이 통과한다. Testcontainers + `seed/R__004_topics.sql`. **먼저 실패**
- [x] T011 [P] [US1] `BT/search/SearchDedupIT.java` — SC-007. 한 토픽이 키워드·업종·제목 세 경로로 걸려도 결과에 **1행**. `total`도 합집합 기준. `DISTINCT`가 아니라 구조로 막히는지 보는 테스트다(R-04). **먼저 실패**

### Implementation for User Story 1

- [x] T012 [US1] `B/search/SearchRepository` — **2단계 토픽 조회**(R-04). `topic` 기준 단일 `SELECT`에 `EXISTS`/`OR`로 키워드 ∪ 업종 ∪ 제목 조건을 얹는다. `WHERE t.industry IS NOT NULL`(라벨 없는 토픽 제외 — 계약 `TopicRow`가 `industry`를 필수로 요구, 002 `findRelated`와 같은 규칙). 정렬 `(매칭 단어 수) DESC, occurred_on DESC, id DESC`. `LIMIT 21`로 `hasMore` 판정. **`DISTINCT` 금지 — 조인 폭발을 만들지 않는 것이 요점이다**
- [x] T013 [US1] `B/search/SearchRepository` — 총 건수 `COUNT(*)`(같은 조건) + 토픽별 대표 키워드 **배치 조회**. 002 `CompanyTopicRepository.findKeywords(topicIds)` 패턴을 그대로 따른다 — 토픽 목록을 받고 키워드를 한 번에 긁어 메모리에서 묶는다. **토픽마다 쿼리를 날리면 N+1이고 R-05의 쿼리 수 상한을 깬다**
- [x] T014 [US1] `B/search/SearchService` — 응답 조립. `matchedKeywords`(FR-004, 상위 10) · `items` · `total` · `page` · `hasMore`. 매칭 키워드 집합을 **한 번 확정해** 이후 필드들이 나눠 쓰도록 만든다(R-04 — `daily`·`relatedKeywords`가 같은 입력을 쓴다)
- [x] T015 [US1] `B/search/SearchRepository`·`SearchService` — 별칭 처리(FR-002 ②). `keyword_alias`는 **완전 일치만**(부분·유사 일치까지 허용하면 `fed`가 `federal`을 끌어와 정밀도가 무너진다). 대표 키워드로 접어 ①과 합친다. 별칭과 키워드가 동시 매칭되면(`금리` 입력 → 키워드 `금리` + 별칭 `기준금리→금리`) **같은 대표 키워드로 합쳐 1번만 센다**(Edge Case)
- [x] T016 [US1] `B/search/SearchService` — 업종명 처리(FR-002 ③). `Industries`(T004)로 검색어를 코드로 바꿔 그 업종 토픽 전부를 합친다. **완전 일치만**(`반도`로 업종 수백 건을 끌어오면 키워드 매칭의 의미가 없다). `반도체`처럼 업종명이면서 키워드면 **합집합**이고 건수도 합집합(Edge Case)
- [x] T017 [US1] `B/search/SearchRepository` — 제목 매칭(FR-002 ④). ①~③으로 안 잡힌 토픽 중 `topic.title` 부분 일치를 **2순위**로 덧붙인다. 요약·기사 본문으로 확장하지 않는다(헌법 V). **인덱스가 없다** — R-06의 판단(토픽 규모상 불필요)에 기대고 있으므로 T036이 그 가정을 지킨다
- [x] T018 [US1] `B/search/SearchRepository`·`SearchService` — 공출현 칩(FR-015). `keyword_related`에서 매칭 키워드들의 관련 키워드를 `rank` 오름차순 상위 5. **3개 미만이면 빈 배열**(화면이 줄을 숨긴다). **이 토픽들을 결과에 섞지 않는다** — 제안이고 클릭해야 재검색이다. `total`에도 포함하지 않는다
- [x] T019 [US1] `B/search/SearchService` — 종목 바로가기(FR-016). `keyword_alias.company_id`가 채워진 행이면 종목이다. 종목명·시장·현재가·등락률·`priceKrw`를 **`company` 패키지에서 받는다**. ⚠️ **`search`가 `FxQuote.rate()`를 직접 부르면 빌드가 깨진다** — `-9`의 ArchUnit `krwConversionHappensOnlyInKnownPlaces`가 허용하는 패키지는 `fx`·`wallet`·`order`·`company` 넷이고 `search`는 없다. 환율 성공값이 한 번도 없으면 `priceKrw`는 `null`(001 FR-019, `CompanyCard.priceKrw`와 **같은 규칙** — 두 곳에서 구현하면 갈린다). 토픽 결과에는 그 종목의 002 FR-017 관련 토픽을 합친다 (R-08)
- [x] T020 [US1] `B/search/SearchService` — `articleHighlight`를 `null`로 채운다. FR-011은 SHOULD이고 1차 필수가 아니다. 계약에 필드가 필수로 있으므로 키는 있고 값만 `null`이다. 실제 구현은 T038(선택)
- [x] T021 [P] [US1] `BT/search/SearchContractIT.java` — MockMvc. `SearchResult` 필수 필드 전부 존재, `matchedKeywords` ≤ 10, `relatedKeywords` ≤ 5(3개 미만이면 빈 배열), `items` ≤ 20, 비로그인 200(FR-013), 2자 미만 400 `VALIDATION`
- [x] T022 [P] [US1] 프론트 — `F/app/search/page.tsx` + `F/features/search/`(검색창·결과 목록·매칭 칩·공출현 칩·종목 바로가기 행). 뉴스 페이지의 검색 아이콘 → 검색 화면(조작 2회, SC-005). 결과 행 클릭 → 레포트(005) 라우트. 조회 실패는 **결과 영역만** `일시적으로 불러올 수 없습니다 · 다시 시도`(001 FR-029) — 화면 전체가 죽지 않는다. 국가 배지는 002 `Countries`. **⚠️ 담당 미정 — 001에서 프론트는 타 담당자였다**

**Checkpoint**: `quickstart.md` §2 US1 항목 1~11 통과. T010·T011·T021 녹색. **여기까지가 MVP다.**

---

## Phase 4: User Story 2 - 기간·국가·업종으로 좁힌다 (Priority: P2) — Jira `S15P21E103-125`

**Goal**: 필터로 결과를 좁히고 건수를 갱신한다. 20건 페이지네이션.

**Independent Test**: `금리` 검색 → 국가 `미국` → 업종 `금융` → 기간 `1개월` 순으로 좁히며 건수가 **단조 감소**하는지.

- [x] T023 [US2] `B/search/SearchRepository` — 필터 조건(`contracts/search-matching.md` §7). `period`(`all`은 조건 없음, `1w`·`1m`·`3m`은 `occurred_on >= 오늘 - N`) · **`date`가 `period`보다 우선**(그 하루로 고정, FR-007 막대 클릭) · `country` · `industry` · `companyId`. 전부 조합 가능, 기본 전체
- [x] T024 [US2] `B/search/SearchController`·`SearchService` — 파라미터 배선 + 종목 스코프(FR-014). `companyId`는 002 FR-017 관련 토픽 집합(직접 영향 ∪ 업종 매핑)으로 제한한다 — **002 `CompanyTopicRepository.findRelated`의 조건을 재사용한다**(두 곳에서 구현하면 갈린다). 잘못된 enum 값은 400 `VALIDATION`
- [x] T025 [P] [US2] `BT/search/SearchFilterIT.java` — 국가·업종·기간 조합 시 건수 단조 감소, 기본값 전체, `date`가 `period`를 이김, 종목 스코프로 좁혀짐, **종목 스코프인데 그 키워드 토픽이 무관하면 0건**(Edge Case), 잘못된 enum 400
- [x] T026 [P] [US2] 프론트 — `F/features/search/`에 필터 UI(기간 4·국가 6·업종 7 선택), 건수 갱신, (`더 보기`는 US1이 이미 구현 — T022). 0건이면 필터 해제 안내. **⚠️ 담당 미정**

**Checkpoint**: `quickstart.md` §2 US2 항목 12~14 + 엣지 24 통과. 필터 반영 1초 이내(SC-001).

---

## Phase 5: User Story 3 - 키워드가 언제 떴는지 본다 (Priority: P2) — Jira `S15P21E103-126`

**Goal**: 매칭 키워드의 일별 등장 추이를 90일 미니 막대 그래프로. 급증일 강조.

**Independent Test**: 목 데이터(`관세`가 최근에만 튄다)로 검색 → 그래프에 급증일이 도드라지는지.

- [x] T027 [US3] `B/search/SearchRepository` — 매칭 키워드들의 `keyword_daily.doc_count`를 날짜별 **합산**해 최근 90일. `idx_keyword_daily_date`를 탄다. 매칭 키워드가 없으면 빈 결과
- [x] T028 [US3] `B/search/SearchService` — `daily[].spike` 판정. **006이 조회한 90일 창의 평균 대비 2배 이상**. `keyword_daily.spike_ratio`(007 계산값)를 **쓰지 않는다** — 007의 창과 006의 창이 다를 수 있다(`data-model.md`)
- [x] T029 [P] [US3] `BT/search/SearchDailyIT.java` — 여러 키워드 합산, 급증일 판정(평균 2배 경계 포함), 매칭 0건이면 빈 배열, 90일 창 경계
- [x] T030 [P] [US3] 프론트 — `F/features/search/`에 미니 막대 그래프. 급증일 강조, 막대 호버 시 날짜·건수 툴팁, 막대 클릭 시 `date` 필터로 그 하루 좁히기. **⚠️ 담당 미정**

**Checkpoint**: `quickstart.md` §2 US3 항목 15~17 통과. `SearchDailyIT` 녹색.

---

## Phase 6: User Story 4 - 못 찾았을 때 (Priority: P3) — Jira `S15P21E103-127`

**Goal**: 0건 화면에서 다음 행동을 준다. 검색 범위를 상시 알린다.

**Independent Test**: `블록체인`(사전에 없음) → 빈 결과 + 최근 7일 급증 키워드 3개. 필터로 0건 → 제안 없이 필터 해제 안내.

- [x] T031 [US4] `B/search/SearchRepository` — 급증 키워드 상위 3(FR-009). `최근 7일 doc_count 합 ÷ 90일 일평균` 내림차순. **매칭 0건일 때만 부른다**(R-05의 쿼리 수 상한 — 조건부 쿼리다)
- [x] T032 [US4] `B/search/SearchService` — **두 종류의 0건을 가른다**. 매칭 키워드가 아예 없으면 `suggestions` 3개, **필터 때문에 0건이면 `suggestions`는 빈 배열**(화면이 필터·종목 스코프 해제를 안내). 사전에 없는 검색어에 **철자 유사 키워드를 제안하지 않는다**(clarify — 엉뚱한 철자만 나온다)
- [x] T033 [P] [US4] `BT/search/SearchEmptyIT.java` — 사전에 없는 검색어 → 제안 3개, 필터 0건 → 빈 배열, 2자 미만 → 400, **블랙리스트 단어 → 자연히 0건 + 제안**(006이 따로 거르지 않는다 — `keyword`에 애초에 없다), 매칭은 됐지만 종목 스코프로 0건
- [x] T034 [P] [US4] 프론트 `F/features/search/SearchEmpty.tsx` + `F/app/search/page.tsx` — 빈 상태 UI(`검색 결과가 없습니다` + `요즘 많이 언급된:` 제안 칩), 하단 `최근 3개월 이후 뉴스에서 찾습니다` **상시 표시**(FR-008), 2자 미만 시 `2자 이상 입력하세요`. **⚠️ 담당 미정**

**Checkpoint**: `quickstart.md` §2 US4 항목 18~20 통과. SC-004 — 0건 화면 100%에 제안 또는 해제 안내.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: 스토리 전부 끝난 뒤의 진입점·성능·검증.

- [x] T035 진입점 배선(FR-014) — **006이 받는 쪽은 끝났다**(`page.tsx`가 `?q=`·`?companyId=`를 받고 `key`로 재마운트한다). 링크를 만드는 005·002 파일은 그 스펙 담당자 몫이라 여기서 손대지 않았다. — `F/app/search/page.tsx`가 `?q=`·`?companyId=` 쿼리로 열린 상태를 받는다. 링크를 만드는 쪽은 005 토픽 카드·레포트의 키워드 칩(`F/features/news/`)과 **002 종목 상세의 키워드 칩**(`F/features/company/`)이고, 후자는 키워드 + 그 종목 스코프로 연다. 스코프는 진입 시에만 걸리고 필터에서 해제 가능. **링크 생성은 005·002 파일이라 그 스펙 담당자와 협의**한다 — 006이 받는 쪽만 구현한다
- [x] T036 `BT/search/SearchQueryShapeIT.java` — **R-05의 성능 게이트**. ① 한 번의 `/api/search`가 날리는 쿼리 수 ≤ 8(Hibernate 통계 또는 프록시 DataSource) ② `EXPLAIN`으로 `keyword`·`topic_keyword`에 seq scan 없음 ③ **R-06이 기댄 토픽 규모 가정** — `topic` 행 수를 단언하고, 주석에 재검토 조건을 적는다: **`topic`이 50,000행을 넘거나 제목 매칭이 예산의 20%를 넘으면 `topic.title` trigram 인덱스를 다시 검토한다**(그때는 `S15P21E103-123`이 먼저 끝나 있어야 한다). ④ 시간 단언은 **1초로 느슨하게** — p95 0.3초를 CI에서 단언하면 흔들리고, 흔들리는 테스트는 꺼진다
- [x] T037 [P] 프론트 접근성·반응형 — `F/features/search/` 전체와 `F/app/search/page.tsx`. `screens.md §8` 모바일(390px), 키보드로 필터·칩 조작, 스크린리더가 건수와 결과 행을 읽는가(001 `Header.tsx`의 `sr-only` 선례처럼 `aria-label`로 금액·건수를 덮지 않는다). **⚠️ 담당 미정**
- [ ] T038 [선택] `B/search/SearchService`·`SearchRepository` — `articleHighlight` 실제 구현(FR-011, SHOULD). 결과 행의 `topic_article.title` 중 검색어를 포함한 것 1줄. **1차 필수가 아니다** — 시간이 남을 때만. 이미 뽑힌 결과 행의 후처리 강조이며 **검색 대상 확장이 아니다**(clarify)
  - **하지 않기로 했다(2026-09-03).** T036이 쿼리 예산을 실측하면서 값이 드러났다: 일반 검색이 이미 7개이고 예산은 8이다. 결과 토픽들의 기사 제목을 배치로 한 번 더 읽으면 8이 되어 **여유가 사라진다**. 예산 안에서 넣으려면 조회를 더하지 말고 `findTopics`의 공유 조건(`MATCH_WHERE`)에 lateral join으로 접어 넣어야 하는데, 그 상수는 목록과 건수가 함께 쓰는 것이라 손대면 두 곳의 계획이 같이 바뀐다. SHOULD 항목에 그만한 위험을 지불할 이유가 없다. 넣게 되면 그때 T036의 예산도 함께 다시 정한다
- [x] T039 `quickstart.md` 전체 실행 완료(2026-09-03). 결과는 Jira `-110` 코멘트에 기록했다
  - **§1 자동** — 백엔드 `cleanTest check` 776건, 프론트 400건·lint·build 통과
  - **§3 성능** — 경로마다 40회씩 재서 p95 20~34ms. 기준(검색 300ms · 필터 1초)의 10분의 1이다. 목 사전 규모에서 잰 값이며, 007 실데이터가 들어온 뒤 `keyword` 조회가 무거워지는 회귀는 T036의 인덱스 단언이 감시한다
  - **§2 화면 25항목** — 23개 확인. API 응답으로 판정 가능한 15개는 스크립트로, 나머지 8개는 사람이 브라우저에서 봤다
  - **§2에서 확인하지 못한 2개** — 21번(005 토픽 카드의 키워드 칩)은 **005 미구현이라 링크가 없다**. 24번(`더 보기`)은 목 토픽이 30개뿐이라 20건을 넘는 검색어를 만들 수 없다 — 007 실데이터 뒤에 봐야 한다
  - **§2 준비 중 결함 하나를 찾아 고쳤다** — 건수가 있는 막대를 눌러도 0건이 되는 경우가 있고 화면이 그것을 설명하지 않았다(`S15P21E103-142`, MR !150)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 Setup**: 즉시. T002·T003은 병렬. **T001은 먼저** — 목 사전이 부족하면 seed 보강 MR이 선행돼야 하고 그게 밝혀지는 시점이 빠를수록 좋다
- **Phase 2 Foundational**: Phase 1 후. **모든 스토리를 막는다.** 내부 순서 — T004→T005, T006→T007 두 갈래 병렬 → T008 → T009
- **Phase 3~6 (US1~US4)**: Phase 2 후. **순차 권장 US1 → US2 → US3 → US4.** 병렬도 가능하지만 아래 공유 파일을 보라 — 006은 엔드포인트가 하나여서 `SearchService`·`SearchRepository`를 네 스토리가 모두 건드린다
- **Phase 7 Polish**: 스토리 전부 후. 단 T036은 US1 직후에 한 번 돌려 두면 이후 회귀를 조기에 잡는다

### User Story Dependencies

- **US1 (`-124`)**: Phase 2만. 나머지 스토리의 토대다 — 매칭 키워드 집합·토픽 조회가 여기서 완성된다
- **US2 (`-125`)**: **US1 필요**. 조회 경로에 필터 조건을 얹는 것이므로 경로가 먼저 있어야 한다
- **US3 (`-126`)**: **US1 필요**(매칭 키워드 집합이 그래프의 입력). 막대 클릭 → 기간 좁히기는 **US2의 `date` 파라미터**를 쓰므로 US2 뒤가 자연스럽다
- **US4 (`-127`)**: **US1 필요.** "필터 때문에 0건" 분기는 **US2가 있어야 완결**된다. US2 전에 하면 매칭 0건 경로만 만들어진다

### 다른 스펙과의 의존

| 상대 | 무엇 | 지금 상태 | 006이 하는 일 |
| --- | --- | --- | --- |
| **001** | 엔티티·스키마·계약·`Jamo`·에러 출구·**목 사전** | 완료(백엔드) | 전부 재사용. 스키마·계약을 **바꾸지 않는다** |
| **002** | `CompanyTopicRepository.findRelated`(종목 스코프 FR-014) · `findKeywords` 배치 패턴 · `Countries` 국가 배지 | 구현됨 | **재사용**. 002 폴더 파일을 고쳐야 하면 002 담당자와 협의 |
| **005** | 레포트 목적지(FR-006) · 진입점(FR-014) | **미착수** | 라우트 이동까지만 검증. 도착 화면은 005 몫 |
| **007** | 실제 키워드 사전·별칭·공출현·일별 시계열 | **미착수** | `seed/R__004_topics.sql` 목으로 대체. 007이 오면 데이터만 바뀌고 006 코드는 그대로 |
| **`-123`** | 마이그레이션 절차(V2를 받을 수 없다) | 해야 할 일 | **006은 우회한다**(R-06 — 인덱스 미추가). T036이 그 가정을 감시 |

### 공유 파일 (같은 파일을 여러 스토리가 수정 — 순서 지킬 것)

006은 엔드포인트가 하나여서 001보다 공유가 심하다. **병렬 작업 시 이 표를 먼저 볼 것.**

| 파일 | 만드는 태스크 | 이어서 고치는 태스크 |
| --- | --- | --- |
| `B/search/SearchRepository.java` | T008 (Phase 2 — 1단계 쿼리) | T012·T013·T015·T017·T018 (US1) → T023 (US2) → T027 (US3) → T031 (US4) → T038 (선택) |
| `B/search/SearchService.java` | T009 (Phase 2 — 골격) | T014·T015·T016·T018·T019·T020 (US1) → T024 (US2) → T028 (US3) → T032 (US4) → T038 (선택) |
| `B/search/SearchController.java` | T009 (Phase 2) | T024 (US2 — 파라미터 추가) |
| `F/features/search/` | T022 (US1) | T026 (US2) → T030 (US3) → T034 (US4) → T037 (접근성) |
| `F/lib/search.ts` | T003 (Phase 1) | T026 (US2 — 필터 파라미터) |
| `specs/006-keyword-search/research.md` | (plan 단계) | T001 (목 사전 확인 결과 기록) |

### Within Each User Story

- 게이트 테스트(T010·T011) → **실패 확인** → 구현 → 녹색
- 리포지토리(쿼리) → 서비스(조립) → 컨트롤러(파라미터) → 프론트
- 스토리 완료 = `quickstart.md` 해당 절 통과 + Jira 스토리 이슈 코멘트

### Parallel Opportunities

- **Phase 1**: T002·T003 동시 (T001 먼저)
- **Phase 2**: T004+T005 갈래와 T006+T007 갈래가 서로 독립 — 사람 2명이면 여기서 갈린다
- **US1 테스트**: T010·T011 동시 작성
- **프론트 태스크 전부**(T022·T026·T030·T034·T037)는 백엔드와 독립 파일이지만 **해당 백엔드 API가 끝난 뒤에** 의미가 있다. 담당이 다르면 백엔드가 한 스토리 앞서 가는 식으로 파이프라인을 만든다
- **US3·US4 백엔드**(T027·T028 / T031·T032)는 US2가 끝난 뒤 서로 병렬 가능 — 단 `SearchService`를 둘 다 고치므로 순차가 안전하다

---

## Parallel Example: Phase 2 (사람 2명)

```bash
# 개발자 A — 매칭 엔진 (이 기능의 핵심 난이도)
Task: "T006 B/search/KeywordMatcher — 정규화·자모·정렬, DB 접근 금지"
Task: "T007 BT/search/KeywordMatcherTest — Testcontainers 없이 도는 단위 테스트"

# 개발자 B — 업종 매핑 + 리포지토리 골격
Task: "T004 B/company/Industries — 업종 한글명 6쌍"
Task: "T005 BT/company/IndustriesTest"
Task: "T008 B/search/SearchRepository — 1단계 매칭 키워드 쿼리"
```

---

## Implementation Strategy

### MVP First (US1만)

1. Phase 1 Setup — **T001이 제일 먼저**(목 사전이 부족하면 별도 MR이 선행돼야 한다)
2. Phase 2 Foundational — 매칭 엔진. 여기가 이 기능의 난이도다
3. Phase 3 US1 — T010·T011을 실패 상태로 커밋한 뒤 구현
4. **멈추고 검증**: `quickstart.md` §2 US1 11항목 + T036(성능 구조)
5. 데모 가능 — 검색이 동작한다

### Incremental Delivery

1. Setup + Foundational → 매칭 엔진 준비
2. US1 → 독립 검증 → **MVP**
3. US2(필터) → 독립 검증 — 3개월 누적을 읽을 수 있게 된다
4. US3(추이) → 독립 검증 — 사전이 이미 가진 데이터라 비용이 거의 없다
5. US4(0건) → 독립 검증 — 빈 화면에서 다음 행동이 생긴다
6. Polish — 진입점(005·002 협의)·접근성·quickstart 전체

각 단계가 앞 단계를 깨지 않는다. 응답 필드가 더해지는 방향이라 프론트도 점진적으로 붙는다.

### Parallel Team Strategy

백엔드 1명 + 프론트 1명이면:

1. Phase 1·2를 백엔드가 먼저 (프론트는 T003·T022 골격)
2. 백엔드가 US1 끝내면 프론트가 US1 화면, 백엔드는 US2로
3. 한 스토리 차이로 파이프라인이 돈다

---

## Notes

- `[P]` = 다른 파일, 의존 없음
- `[Story]` 라벨로 태스크를 스토리에 추적한다
- **게이트 테스트(T010·T011)는 실패를 먼저 확인한다** — 통과하는 것을 보고 쓰면 무엇을 검증하는지 모르게 된다
- 태스크 하나 또는 논리적 묶음마다 커밋. 브랜치는 이슈 하나(`gitlab-convention`)
- 체크포인트에서 멈춰 스토리를 독립 검증할 수 있다
- 피할 것: 모호한 태스크, 같은 파일 동시 수정(위 공유 파일 표), 스토리 독립성을 깨는 교차 의존

## 기준 시점 필터 (FR-017 · 009 FR-053 · 2026-09-18 추가)

과거 모의투자 세션에서 키워드 칩을 누르면 이 화면으로 오는데 범위를 좁힐 방법이 없어 **그 시점에 알 수 없던 기사가 먼저 뜬다**. 설계는 이 스펙 `plan.md`의 `기준 시점 필터` 절과 009 `plan.md` R9에 있다.

**태스크는 009에 둔다.** 검색 쪽 둘(T017 `/api/search`가 `asOf`를 받는다 · T018 화면이 안내 문구를 바꾼다)이 009 Phase 6에 있고, 거기서 리플레이 쪽 셋과 함께 움직인다. 두 스펙에 나눠 적으면 한쪽만 닫히는 날이 온다.

**이 스펙이 지는 몫**은 계약과 문구다.

- `/api/search`의 `asOf` 정의. **우선순위 표는 그대로 둔다**(`date` > `period`) — `asOf`는 셋째 축이 아니라 그 둘이 기준으로 삼는 날짜를 바꾼다
- **FR-008의 안내 문구** — 기준 시점이 걸리면 `최근 3개월 이후 뉴스에서 찾습니다`가 거짓이 된다
- **기간 칩 넷은 그대로다.** 기준 시점은 세션에서 들어올 때만 붙고, 창을 고르는 일은 지금처럼 사용자가 한다
