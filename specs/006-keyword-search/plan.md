# Implementation Plan: 펭귄밀크 뉴스 키워드 검색 (006-keyword-search)

**Branch**: `docs-S15P21E103-110-006-plan` | **Date**: 2026-09-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-keyword-search/spec.md`

## Summary

키워드 사전과 토픽의 관계를 조회해 뉴스 토픽을 찾는다. **새로 설계할 것이 거의 없다** — 스키마(`keyword`·`keyword_alias`·`topic_keyword`·`keyword_related`·`keyword_daily`)와 API 계약(`GET /api/search` → `SearchResult`)이 001에서 확정됐고, 자모 분해(`common/text/Jamo`)와 목 사전(`seed/R__004_topics.sql`)도 이미 있다. 이 계획이 정하는 것은 **그 위에서 어떻게 만들 것인가** 다섯 가지다.

1. **유사 매칭의 판정식** — 자모 문자열에 `pg_trgm` similarity를 걸고, 임계값을 코드 상수가 아니라 **테스트가 고정**한다(R-02·R-03).
2. **4단계 대조를 2단계 실행으로** — 키워드 집합을 먼저 확정하고(응답의 `matchedKeywords`·`daily`·`relatedKeywords`가 전부 이것을 입력으로 쓴다), 토픽은 한 번의 `SELECT`로 모은다. 중복 제거(SC-007)가 구조에서 나온다(R-04).
3. **0.3초 예산을 시간이 아니라 구조로 고정** — 쿼리 수 상한과 인덱스 사용을 테스트로 못박고, 시간 단언은 재앙만 잡는 느슨한 상한으로 둔다. CI에서 흔들리는 시간 테스트는 곧 꺼진다(R-05).
4. **`topic.title` 인덱스는 1차에 추가하지 않는다** — 규모 계산상 불필요하고, 추가하려면 프로젝트 전체의 마이그레이션 절차를 먼저 바꿔야 한다. 그 절차 문제를 별도 이슈로 드러낸다(R-06).
5. **`search`는 환율을 직접 만지지 않는다** — 종목 바로가기의 `priceKrw`는 `company` 패키지를 거쳐 받는다. 001에서 세운 SC-004 검사가 이 경계를 강제한다(R-08).

## Technical Context

**Language/Version**: Java 21 (백엔드) · TypeScript 5 (프론트)

**Primary Dependencies**: Spring Boot 3.3.4 (Web · Data JPA · Data Redis · Validation) · PostgreSQL `pg_trgm` 확장 · Next.js 15 App Router · React 19 · TanStack Query · Tailwind 4

**Storage**: PostgreSQL 16 — `keyword`·`keyword_alias`·`topic`·`topic_keyword`·`keyword_related`·`keyword_daily`·`topic_company`·`topic_article`. 전부 001 `schema.sql`에 있고 **006은 스키마를 추가하지 않는다.** Redis는 이 기능에서 쓰지 않는다(R-05).

**Testing**: JUnit 5 · AssertJ · Testcontainers(postgres 16.15) · MockMvc · ArchUnit / 프론트는 Vitest + Testing Library

**Target Platform**: Linux 서버(Docker Compose `core` 프로파일), nginx 뒤 · 브라우저(모바일 390px~)

**Project Type**: 웹 애플리케이션 (`backend/` + `frontend/`)

**Performance Goals**: 검색 결과 표시 0.3초 이내 p95(FR-012 · SC-001), 필터 반영 1초 이내

**Constraints**: 별도 검색 엔진 금지(헌법 V — `pg_trgm`만). 저수준 SQL은 리포지토리에만(헌법 VI). 비로그인 열람(FR-013). 조회 실패는 503 + `retryable`(001 FR-029).

**Scale/Scope**: 토픽 3개월 누적 ≈ 2,700행(5개국 × 6업종 × 하루 ~30건), 오픈 1년 후 ≈ 11,000행. 키워드 사전 수천 개. 화면 1개, 엔드포인트 1개, FR 16개.

## Constitution Check

*GATE: Phase 0 이전에 통과해야 한다. Phase 1 이후 재검사.*

| 원칙 | 판정 | 근거 |
|---|---|---|
| **I. 스펙이 진실** | ✅ | 모든 작업이 FR-001~FR-016에 대응한다. 이 계획은 `docs` 브랜치의 별도 MR이고 코드 MR과 섞지 않는다. |
| **II. 정보 위계** | ✅ | 006에 3급 재무 지표가 없다. 해당 없음. |
| **III. 환율 단일 통과** | ✅ | 006이 환율을 쓰는 곳은 종목 바로가기의 `priceKrw` 하나다. `search`가 직접 환산하지 않고 `company` 패키지가 만든 값을 받는다(R-08). 001의 ArchUnit `krwConversionHappensOnlyInKnownPlaces`가 `search`를 허용 목록에 넣지 않았으므로 **어기면 빌드가 깨진다.** |
| **IV. LLM 격리** | ✅ | 검색 경로에 LLM 호출이 없다. 제목·요약은 007이 미리 만들어 둔 값을 읽기만 한다. |
| **V. 단순성** | ✅ | 헌법 V가 직접 지정한다 — "Elasticsearch 금지. 키워드 검색은 PostgreSQL 조인 + `pg_trgm`". 그대로 따른다(R-01). 자동완성·최근 검색어·인기 검색어는 스펙 Out of Scope. `topic.title` 인덱스도 1차에 넣지 않는다(R-06). |
| **VI. 2차 확장 대비** | ✅ | 저수준 SQL은 `search/SearchRepository`에만. 컨트롤러는 서비스만 본다(R-09). |
| **VII. 인증·개인정보** | ✅ | 비로그인 열람(FR-013), `security: []`. 006은 사용자 데이터를 읽지도 쓰지도 않는다. |
| **VIII. 용어** | ✅ | 도메인 `토픽`만 쓴다. Kafka는 006 범위 밖. `glossary.md §8` 금지어 미사용. |
| **IX. 테스트** | ✅ | 006은 돈 경로가 아니다(조회 전용). 대신 SC-002(매칭 정확도)와 SC-007(중복 0건)을 자동 테스트로 고정하고, SC-001은 구조 기반 테스트로 못박는다(R-05·R-10). |

**게이트 통과.** Complexity Tracking은 비어 있다.

### Phase 1 이후 재검사 (2026-09-02)

설계를 마치고 다시 돌렸다. **판정은 그대로 전부 통과**이며, 설계가 오히려 두 항목을 더 단단하게 만들었다.

- **III(환율)** — 설계 전에는 "지키겠다"는 선언이었는데, R-08에서 `search`가 환율에 손을 못 대게 구조를 잡았다. 001의 ArchUnit 규칙이 `search`를 허용 목록에 넣지 않았으므로 **선언이 아니라 빌드가 강제한다.**
- **V(단순성)** — R-06에서 `topic.title` 인덱스를 뺀 것이 "하지 않는 것"의 실천이다. 필요하다는 증거 없이 프로젝트 전체의 마이그레이션 절차 변경을 끌고 오지 않는다.
- **VI(리포지토리)** — R-09에서 `KeywordMatcher`를 DB 없는 순수 함수로 분리해, 규칙 검증이 Testcontainers에 묶이지 않게 했다.

새로 생긴 위반 없음. Complexity Tracking은 여전히 비어 있다.

## Project Structure

### Documentation (this feature)

```text
specs/006-keyword-search/
├── spec.md                    # 입력 (2026-08-28 clarify 11건 반영)
├── plan.md                    # 이 파일
├── research.md                # Phase 0 — R-01~R-10 결정과 버린 선택지
├── data-model.md              # Phase 1 — 001 스키마의 006 관점 읽기 모델
├── quickstart.md              # Phase 1 — 검증 시나리오
├── contracts/
│   └── search-matching.md     # 006 전용: 정규화·자모·유사도·정렬 규칙
└── checklists/
    └── requirements.md        # 스펙 품질 (완료)
```

`GET /api/search`와 `SearchResult`는 **001 `contracts/openapi.yaml`에 이미 있다.** 006이 다시 정의하지 않는다. `contracts/`에는 그 계약이 말하지 않는 것 하나만 둔다 — 매칭 판정 규칙(Java 구현과 테스트가 같은 표를 본다).

### Source Code (repository root)

```text
backend/src/main/java/com/penguinmilk/backend/
├── search/                          # 신규 — 006 소유
│   ├── SearchController.java        # GET /api/search (FR-001·FR-013)
│   ├── SearchService.java           # 2단계 실행 조립 (R-04)
│   ├── KeywordMatcher.java          # 순수 로직: 정규화·자모·정렬 (R-02·R-03)
│   ├── SearchRepository.java        # 네이티브 쿼리 전부 (헌법 VI)
│   └── dto/                         # SearchResult 및 하위 record
├── company/
│   └── Industries.java              # 신규 — 업종 한글명 ↔ 코드 (R-07)
└── common/text/Jamo.java            # 기존 — 재사용

backend/src/test/java/com/penguinmilk/backend/search/
├── KeywordMatcherTest.java          # 단위 — 정규화·자모·정렬
├── SearchMatchingIT.java            # SC-002 전 시나리오 + 반례
├── SearchDedupIT.java               # SC-007 중복 0건
├── SearchQueryShapeIT.java          # 쿼리 수 상한 · seq scan 부재 (R-05)
└── SearchContractIT.java            # SearchResult 계약 형태

frontend/src/
├── app/search/page.tsx              # 검색 화면
├── features/search/                 # 검색창·필터·결과 목록·추이 그래프·칩
└── lib/search.ts                    # TanStack Query 훅
```

**Structure Decision**: 001이 정한 "도메인 패키지 1단 + `common`" 구조를 그대로 따른다. `search`가 새 도메인 패키지다. `Industries`는 `search`가 아니라 `company`에 둔다 — 업종은 종목의 속성이고 002·005·006이 함께 쓴다. `Countries.java`의 주석이 경고하는 상황(남이 자기 것을 또 만들어 계약 스키마가 갈리는 것)을 반복하지 않기 위해서다(R-07).

## 기준 시점 필터 (FR-017 · 2026-09-18 추가)

009 과거 모의투자 세션에서 키워드 칩을 누르면 이 화면으로 오는데, 기간 필터가 **오늘을 기준**
으로 세는 탓에 그 시점에 알 수 없던 기사가 먼저 뜬다. 설계 판단은 009 `plan.md` R9에 있고
여기에는 검색 쪽 몫만 적는다.

**기간 어휘를 새로 만들지 않는다.** `1w`·`1m`·`3m`을 그대로 쓰고 **기준만 바꾼다.**

```
GET /api/search?q=amd&asOf=2020-06-20&period=1m
```

**계산은 고칠 것이 없다.** `SearchPeriod`가 이미 이렇게 생겼다.

```java
ONE_WEEK("1w",  today -> today.minusDays(7)),
ONE_MONTH("1m", today -> today.minusMonths(1)),
```

인자 이름이 `today`일 뿐 **"어떤 날짜를 받아 거꾸로 센다"는 함수**다. `SearchController`가 그
값을 밖에서 넘기고 있으므로(`LocalDate.now(KST)`) 그 자리를 갈아 끼우면 된다.

**우선순위 표를 다시 쓸 필요가 없다.** `asOf`는 셋째 축이 아니라 `date`와 `period`가 **기준으로
삼는 날짜**를 바꾼다. *"date가 period를 이긴다"*(계약 §7)는 그대로다.

| 들어온 것 | 무엇을 보나 |
| --- | --- |
| `asOf` + `period` | 그 시점에서 거꾸로 센 창 |
| `asOf` + `date` | 그 하루 |
| `asOf`만 | 그 시점 이전 전부 |
| `asOf` 없음 | 지금처럼 오늘 기준 |

**미래가 새는 경로가 없다.** 시작과 끝을 따로 받는 방식도 검토했는데, 한쪽만 주는 실수로
"그날 이후 전부"가 열려 미래 기사가 들어온다. 그걸 막는 검증을 따로 넣어야 했다. 거꾸로만
세는 이 방식에는 **그 경로가 구조적으로 없다.**

**FR-008의 안내 문구를 함께 고친다.** 그 조항이 하단에 `최근 3개월 이후 뉴스에서 찾습니다`를
상시 노출하라고 한다. 기준 시점이 걸린 화면이 2020년 기사를 보여 주면서 그 문장을 달고 있으면
사용자는 결과를 믿지 못한다. **한 태스크 안에서 움직인다.**

**기간 칩 넷은 그대로 둔다.** 세션 안에서 `1w`·`1m`만 쓰는 것은 **부르는 쪽이 정하는 일**이고
(009 FR-053), 검색 화면이 칩을 줄일 이유는 없다. 세션 밖 일반 검색은 지금처럼 넷이다.

## Complexity Tracking

> 헌법 위반이 없어 비어 있다.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| — | — | — |

## 이 계획이 드러낸 것 — 006 밖으로 넘기는 문제

**마이그레이션 절차가 V2를 받을 수 없다.** `verifySchemaSync`(`backend/build.gradle.kts`)가 `schema.sql`과 `V1__baseline.sql`의 SHA-256이 같은지 본다. 스키마를 바꾸려면 `schema.sql`을 고쳐야 하고, 그러면 이미 적용된 `V1`도 함께 고쳐야 하는데 그 순간 Flyway checksum이 깨진다.

**006이 이 벽에 처음 닿았을 뿐 006만의 문제가 아니다** — 앞으로 어느 스펙이든 컬럼 하나 추가하려면 같은 벽을 만난다. 006은 우회한다(R-06 — 인덱스를 1차에 넣지 않는다).

절차 자체는 **Jira `S15P21E103-123`**으로 분리했다. 제안은 [research.md](./research.md) R-06에 적었다 — `V1` 동결 + `verifySchemaSync`를 "마이그레이션 전부 적용 결과 == `schema.sql` 적용 결과" 비교 IT로 교체.
