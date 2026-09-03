# Implementation Plan: 펭귄밀크 뉴스 페이지 — 지구본과 오늘의 토픽 (005-news-globe)

**Branch**: `docs-S15P21E103-119-005-plan` (스펙 디렉터리 `005-news-globe`) | **Date**: 2026-09-02 | **Spec**: [spec.md](spec.md)

**Jira**: `S15P21E103-119`(이 문서) · 에픽 `S15P21E103-5` · 골격 `S15P21E103-13` · 스토리 `S15P21E103-36`(US1) `-37`(US2) `-38`(US3) `-39`(US4)

**Input**: Feature specification from `/specs/005-news-globe/spec.md` (**2026-09-02 `screens.md` 동기화 6건 반영** — US5 신설 · FR-022~FR-028)

## Summary

서비스의 **첫 화면**을 만든다. 지구본을 돌려 나라를 고르고(US1) → 그 나라의 오늘 토픽 카드를 받고(US2) → 레포트를 읽고 종목으로 건너간다(US3). 전부 비로그인(US4). 지구본 좌우의 카드 셋이 오늘을 한눈에 요약한다(US5). 쓰기 없음, 환율 없음, 언어 모델 호출 없음.

**005는 배경 지구본(FR-028)도 소유한다** — 같은 렌더가 22개 화면 뒤에 깔린다(`screens.md §3`). 001이 `layout.tsx`에 슬롯만 만들어 두고 기다리고 있다.

기술 접근 6가지:

1. **백엔드는 조회 5개** — `/api/news/globe`, `/api/news/topics`, `/api/topics/{topicId}`는 **001이 이미 확정한 계약**이라(`specs/001-foundation/contracts/openapi.yaml`, `x-fr: 005 …`) 만들지 않고 **구현만** 한다. US5가 요구하는 `/api/news/overlaps`·`/api/keywords/trending` 둘과 `globe`의 `industries[]`는 **계약 추가를 요청**한다([contracts/README.md §3](contracts/README.md)) — 스펙을 먼저 고치고 계약을 요청하는 순서다(헌법 I).
2. **"오늘"은 서버가 한 번만 정한다** — `NewsDateResolver`가 `max(occurred_on)`(업종 라벨 있는 토픽 한정) 하나를 내고 세 엔드포인트가 전부 그 값을 쓴다. 계약의 `date` 필드가 globe·topics 두 곳에 있는데 **국가마다 다른 날짜를 쓰면 툴팁 건수와 패널 헤더 건수가 어긋난다**(SC-003·FR-011). [research.md R-06](research.md)
3. **지구본은 `d3-geo` orthographic + Canvas 2D** — 스펙이 이미 정한 방식(`features.md NW-01`·`screens.md §5 S1`). three.js·globe.gl을 쓰지 않는다. 지오메트리는 `world-atlas` **`countries-110m` 한 파일**이고 육지·윤곽선·5개국 하이라이트·히트 테스트가 전부 여기서 나온다. [R-01](research.md)
4. **캔버스는 전역에 하나다** — `screens.md §3`이 배경 지구본을 22개 화면에 요구하고 "캔버스 1개를 전역으로 두고 화면 전환 시 재생성하지 않는다"고 못박았다. 그래서 캔버스 DOM 노드 하나를 **`#globe-backdrop`(001이 이미 만들어 둔 슬롯)과 뉴스 페이지 무대 사이에서 옮겨 붙인다**. 재생성이 아니라 이동이라 컨텍스트·비트맵이 유지된다. [R-02](research.md)
5. **파생 값은 서버에서 계산해 내려준다** — 카드 변동률·스파크라인(업종 평균 등락률), 영향 종목 폴백, 발행국별 톤 평균. 화면은 그리기만 한다(002와 같은 이유). 계약의 `TopicCard.changePct`·`sparkline`·`TopicReport.articleGroups`·`companies`가 이미 그렇게 생겼다.

   ⚠️ **뉴스 페이지는 `/news`가 아니라 루트 `/`다** — `origin/dev`의 `frontend/src/app/page.tsx`가 이미 `NewsPage`("005가 채운다")이고 `shell/Header.tsx`의 탭이 `{ href: "/", label: "뉴스" }`다. 레포트는 `/topics/{topicId}`.
6. **007 전에는 목 데이터로 개발** — `seed/R__004_topics.sql`(토픽 30·기사·키워드·`topic_company`)이 원천. 005는 별도 목을 만들지 않는다. ⚠️ **다만 이 시드에는 `current_date` 토픽이 없다** — [quickstart.md §0](quickstart.md) 선행 조건.

**이 plan이 만드는 산출물**: `plan.md`, `research.md`(미결 11건), `data-model.md`(파생 값 — 새 엔티티 없음), `contracts/README.md`(005 소유 경로 + 001 정정 1건 + 추가 요청 3건), `quickstart.md`(스토리별 수동 시나리오).

**이 plan이 만들지 않는 것**: `contracts/*.yaml` — 005가 쓰는 기존 3개 경로의 스키마는 001 `openapi.yaml`에 있고, 추가 3건도 001에 요청할 뿐 여기 쓰지 않는다. 복제하면 진실이 둘이 된다(헌법 I).

## Technical Context

**Language/Version**: Backend **Java 21 / Spring Boot 3.3.x** · Frontend **TypeScript 5 / Next.js 15 (App Router) / React 19 / Tailwind CSS 4**. 출처는 `specs/001-foundation/plan.md`(`S15P21E103-101`, `dev` 머지) — 002와 같다.

**Primary Dependencies**:

- Backend — Spring Data JPA(001 리포지터리 재사용) · springdoc-openapi(`/v3/api-docs` ↔ `openapi.yaml` diff) · Micrometer. **새 백엔드 의존성 없음.**
- Frontend — 신규 런타임 **`d3-geo`** · **`topojson-client`** · **`zustand`** 셋(+`@types/*` dev). ⚠️ **`zustand`는 `frontend/AGENTS.md §0`이 클라이언트 전역 상태로 이미 채택했지만 `origin/dev`에 설치돼 있지 않다** — 003 주문 흐름이 아직 쓰지 않아서다. 005가 처음 넣는다. 나머지 기존 스택(TanStack Query · Tailwind 4 · lucide-react)은 그대로. 지오메트리 파일 `public/geo/countries-110m.json`은 **의존성이 아니라 커밋된 정적 자산**이다([R-01](research.md)).

**Storage**: 읽기 전용. PostgreSQL 16 — `topic`, `topic_article`, `topic_company`, `topic_keyword`, `keyword`, `company`, `daily_price`(001 `schema.sql`). **005는 새 테이블·컬럼·인덱스를 만들지 않는다.** Redis 미사용 — 005 전용 키를 두지 않는다.

**Testing**: Backend JUnit 5 + Testcontainers(PostgreSQL 16) — 파생 값(업종 평균 등락률·스파크라인·영향 종목 폴백·오늘 날짜 결정)은 **순수 함수 단위 테스트**, 경로 5개는 통합 테스트 + `NewsContractTest`(002 `CompanyContractTest`와 같은 방식). Frontend는 지구본 순수 로직(히트 테스트·관성 감속·드래그/클릭 판별)만 vitest, 화면 흐름은 [`quickstart.md`](quickstart.md) 수동 시나리오(헌법 IX). **돈 경로 아님** — 주문·지갑·랭킹·환율을 건드리지 않는다.

**Target Platform**: Docker Compose `core` 프로파일(postgres·redis·backend·frontend·nginx). 브라우저는 데스크톱·모바일 둘 다(`screens.md §8`) — 패널은 모바일에서 하단 시트.

**Project Type**: web application — `backend/` · `frontend/`. `seed/`는 001 소유, 005는 소비만.

**Performance Goals**: 조회 p95 200ms(008 FR-021) · **국가 클릭 → 브리핑 패널 1초 이내**(SC-001, 95p) · 지구본 드래그 중 프레임 유지 · 배경 지구본은 1회전 90초(`screens.md §3`)

**Constraints**: 새 엔티티·새 FR 금지(헌법 I) · **국가 식별색과 의미색을 섞지 않는다**(`screens.md §2-3`·FR-003·SC-003) · **서빙 경로에 언어 모델 호출 0건**(헌법 IV·FR-014·SC-005) · **기사 본문 저장·표시 0건**(FR-013·SC-004) · 확정 상수(열람 국가 5·업종 6)는 `spec/plan.md §14`만 · `core` 프로파일만으로 개발 · **환율을 건드리지 않는다** — 등락률은 비율이라 통화 무관이다([R-05](research.md)), 헌법 III 경로가 005에 없다

**Scale/Scope**: 국가 5 · 업종 6 · 국가당 토픽 ≤ 6 · 하루 토픽 ≤ 30 · 지구본 폴리곤 177개(110m) · 화면 3(S1 지구본 · S2 브리핑 패널 · S3 레포트) + **전역 배경 1(22개 화면, FR-028)** · **API 005 소유 = 5**(계약 추가 ③④ 포함) · 컴포넌트는 `screens.md §6`의 S1·S2·S3 해당분

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.* — 헌법 **1.0.2**(2026-08-28, `S15P21E103-103` 머지 `b3ffb2c`) 기준.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | 모든 태스크가 FR-001~028을 구현한다. 새 엔티티 없음(005 Key Entities가 001 참조로 위임). 기존 경로 3개는 001 `openapi.yaml`이 진실이고 복제하지 않는다. ✅ **2026-09-02 동기화로 `features.md`의 필수 기능 NW-07·08·09와 `screens.md §3` 배경 지구본이 FR-022~FR-028로 들어왔다.** 새 FR이 요구하는 계약 3건은 **코드가 아니라 문서로 먼저 고친다** — [contracts/README.md §3](contracts/README.md) 추가 요청 ②③④ |
| **II 정보 위계** | **예** | 005에 3급 재무 지표가 없다. 대신 이 원칙의 형제 규칙이 걸린다 — **1급은 지구본 하나**(`screens.md §5 S1`)이고 브리핑 카드·레포트가 지구본과 동급으로 커지지 않는다. 토픽 카드는 제목이 가장 크고 배지·키워드는 `text-xs` |
| **III 환율 단일 통과** | **N/A** | 005에 원화 환산 지점이 **하나도 없다.** 카드 변동률·스파크라인은 등락 **비율**이라 통화가 개입하지 않고([R-05](research.md)), 영향 종목 칩도 `changePct`만 쓴다(`TopicReport.companies`에 `priceKrw`가 없다). `fx` 패키지·`fx_rate` 테이블·`useFx()`를 부르지 않는다 — 001 `ConstitutionArchTest`의 fx 격리 규칙을 **규칙 추가 없이 통과**한다 |
| **IV LLM 격리** | **예** ★ | **005가 이 원칙의 최종 소비자다.** 레포트 제목·요약은 `topic.title`·`topic.summary`(배치 산출물)를 **읽기만** 한다(FR-014·SC-005). 발행국별 시각은 `topic_article.source_country` 그룹핑 + `tone` 평균 — **데이터이지 서술이 아니다**(FR-014). 폴백(제목 NULL)은 대표 키워드 나열로 화면에서 파생하며 생성하지 않는다(FR-015). `topic` 패키지에 HTTP 클라이언트·`ANTHROPIC_API_KEY` 참조를 두지 않으며 `ConstitutionArchTest`에 이 규칙을 **추가한다**([data-model.md §4](data-model.md)) |
| **V 단순성** | **예** | ES·MSA 없음. 새 Kafka 토픽·이벤트·테이블 없음. 파생 값은 계산이고 저장하지 않는다. 프론트 신규 의존성은 **셋**(`d3-geo`·`topojson-client`·`zustand`)이고, 그중 `zustand`는 `AGENTS.md §0`이 이미 채택한 것을 처음 설치하는 것이라 **새 선택이 아니다.** three.js·globe.gl·d3 전체 번들은 기각했다([R-01](research.md)). 국가 선택 상태를 URL이 아니라 Zustand에 둬 `useSearchParams` Suspense 경계를 피한다([R-08](research.md)) |
| **VI 2차 확장 대비** | **예** | DB 조회는 리포지터리 계층에만 — `TopicQueryRepository` 하나(002 `CompanyTopicRepository`와 같은 형태). 2차 과거 뉴스 열람(NW-16)은 `NewsDateResolver`에 날짜 인자를 더하면 되도록 **날짜 결정을 한 곳에 모아 둔다** — `getUsdKrwRate(at?)`와 같은 장치다 |
| **VII 인증·개인정보** | **예** | 경로 5개 전부 `security: []` — 비로그인 전체 열람(FR-018·AU-06). 005는 사용자 식별 정보를 읽지도 쓰지도 않는다. 보호 API를 부르지 않으므로 `auth:required` 오발(`frontend/AGENTS.md §4`) 위험도 없다 |
| **VIII 용어** | **예** ★ | FR-021이 이 원칙 자체다. 화면 문구는 `뉴스`·`토픽`만. 코드에 Kafka가 등장하지 않으므로 `kafkaTopic` 접두 규칙을 쓸 일이 없고, **패키지 이름 `topic`이 도메인 토픽임이 자명하다**. `glossary.md §8` 금지어 미사용 |
| **IX 테스트** | **예**(돈 경로 아님) | 주문·지갑·랭킹·환율을 건드리지 않으므로 테스트 선행 의무는 없다. 단 **순수 함수 4종은 단위 테스트를 먼저 쓴다** — 오늘 날짜 결정 · 업종 평균 등락률/스파크라인 · 영향 종목 폴백 · 지구본 히트 테스트. 이 넷이 틀리면 SC-001·003·006·007이 **조용히** 깨진다(화면은 그럴듯하게 그려진다). UI는 `quickstart.md` |

**Complexity Tracking**: 위반 없음 — 표는 비어 있다(헌법 Governance).

### Phase 1 설계 후 재검사 (2026-09-02)

| 원칙 | 재판정 | 설계가 바꾼 것 |
| --- | --- | --- |
| I | **예** (2026-09-02 격상) | 드리프트 12건 중 **6건을 `spec.md`에 반영**했다(US5 · FR-022~FR-028). 나머지는 Cushion 문서·Jira·오너 승인 건이라 코드를 막지 않는다. 새 FR이 요구하는 계약 3건은 요청으로만 적었고, 도착 전에는 해당 태스크가 대기한다 |
| III | **N/A** (강화) | [data-model.md §0](data-model.md)이 **005가 읽지 않는 테이블**로 `fx_rate`를 명시했다. 등락률이 비율이라는 사실이 "열람 전용국 = 미국+국내 합산"을 환율 없이 성립시킨다 |
| IV | **예** (강화) | `ConstitutionArchTest`에 규칙 1개를 더한다 — `topic` 패키지에서 `org.springframework.web.client`·`java.net.http` 참조 금지. 문서 규칙을 기계로 옮겼다 |
| V | **예** (개선) | R-01이 `land-110m` + `countries-110m` 두 파일을 **한 파일**로 줄였다. R-08이 `useSearchParams`를 제거했다 |
| VI | **예** (구체화) | `NewsDateResolver`가 단일 지점이 됐다 — 2차 as-of가 여기 하나만 고친다 |
| IX | **예** (구체화) | 단위 테스트 선행 대상을 4개로 특정했다([data-model.md §3](data-model.md)) |

새 위반 없음. Complexity Tracking은 여전히 비어 있다.

## spec.md ↔ 상위 문서 드리프트 — **2026-09-02 처리 완료** ✅

005 `spec.md`는 **2026-08-26** 작성이고 `spec/screens.md`는 **2026-08-28 S1을 재설계**했다. 002가 겪은 것과 같은 어긋남이다(`screens.md §10`: *"파생 문서는 §5가 바뀌면 같이 고쳐야 한다 — 이번엔 나흘 어긋나 있었다"*). `/speckit-analyze`가 잡아 이 MR에서 맞췄다.

### 이 MR이 닫은 것 (spec.md 반영 6건)

| # | 항목 | 반영 |
| --- | --- | --- |
| **D-1** | 오늘 요약 줄 (`NW-07`, **M**) | **`FR-022`** · US5 Acceptance 1 |
| **D-2** | 업종별 토픽 통계 (`NW-08`, **M**) | **`FR-023`** · US5 Acceptance 2·3 · ⚠️ 계약 추가 ② 대기 |
| **D-3** | 오늘의 겹침 (`NW-09`, **M**) | **`FR-024`** · US5 Acceptance 4 · ⚠️ 계약 추가 ③ 대기. **소유 = 화면 005 / 판정 002** — 002 `OverlapCaption`을 부르고 다시 정의하지 않는다(`SC-010`) |
| **D-4** | 급증 키워드 카드 | **`FR-025`** · US5 Acceptance 5 · ⚠️ 계약 추가 ④ 대기. **소유 = 화면 005 / 쿼리 006** |
| **D-5** | 배경 지구본 22개 화면 | **`FR-028`** — `layout.tsx`의 `#globe-backdrop` 주석이 *"005의 GlobeBackdrop이 들어온다"*고 이미 지목했던 자리다 |
| **D-6** | `이 토픽을 보는 시각`(`NW-17`) · 국가 간 연결선(`NW-10`) | **Out of Scope에 명시.** ⚠️ `S15P21E103-106` 종속 — 1차 파이프라인에 데이터가 없다. **없는 것이 맞다는 사실을 적어** 다음 사람이 다시 찾지 않게 했다 |
| **D-10** | 검색 아이콘 자리 3중 충돌 | **`FR-019` 정정** — 전역 헤더가 아니라 **오늘 요약 줄 우측**. D-1이 들어오면서 자리가 저절로 정해졌다 |

### 이 MR 밖에서 처리할 것

| # | 항목 | 어디서 | 코드를 막는가 |
| --- | --- | --- | --- |
| **D-7** | `spec/plan.md §5-2` 국가색이 구 값(의미색과 hex 동일) | **Cushion 문서** 정정 | ❌ — `globals.css`가 이미 `screens.md §2-3` 라이트 값이다 |
| **D-8** | `screens.md §5 S1`에 대체 목록이 없다 | **Cushion 문서** 반영 요청 | ❌ — `FR-007`이 이기고 코드는 그대로 간다(헌법 I) |
| **D-9** | Jira `S15P21E103-39` 제목이 `[NW-16]` | **Jira** — `[AU-06] 지구본·레포트를 로그인 없이 본다`로 | ❌ |
| **D-11** | 카드 변동률 정의 오너 확인 (`screens.md §10` 체크박스) | **오너 승인** | ❌ — [R-05](research.md)가 후보를 셋→하나로 줄였다(시총 가중은 `company`에 컬럼이 없어 **구현 불가**). 되돌릴 위험이 낮아 T038을 막지 않는다 |
| ~~D-12~~ | ~~`Status: Draft`~~ | — | **철회.** 001·002·003·007 **전부** `Draft`다. 005만 바꾸면 오히려 어긋난다 |

> **`FR-023`·`FR-024`·`FR-025`는 계약이 도착해야 끝난다** — [contracts/README.md §3](contracts/README.md)의 추가 요청 ②③④. 셋 다 **기존 필드를 바꾸지 않아** 002·003·004·006의 진행분에 영향이 없다. 그전까지 US1~US4(FR-001~021)는 막히지 않는다.

## 첫 화면 개편과 지구본 (2026-09-03) — FR-002·005·007·022·026~028·030~035

지구본을 배경 슬롯에 머물게 하고, 첫 화면을 좌 지표 · 가운데 지구본 · 우 개인 정보 세 열로
바꿨다.

### 캔버스를 옮기지 않는다 (FR-028)

예전에는 뉴스 페이지가 캔버스를 620px 무대로 `appendChild`해 데려갔다. 그러면 **화면을 옮길
때마다 지구본이 620에서 뷰포트 크기로 튀어 보였다** — 1440×900에서 620 → 약 896이다. 크기가
달라지는 것 자체가 나쁜 경험이라 옮기는 것을 그만두었다. 대가는 지구본 위에 얹히는 것들이
자기 표면을 가져야 한다는 것이다(FR-007·022).

### 조작 판은 콘텐츠 아래 층이다 (FR-034)

캔버스가 배경(z-0)에 있으면 콘텐츠(z-20) 위의 카드를 지나온 이벤트가 캔버스까지 내려오지
않는다. 그래서 조작을 받는 투명한 판을 콘텐츠와 같은 층의 음수 z에 깐다.

⚠️ **그것만으로는 동작하지 않는다.** 히트 테스트는 그리는 순서를 따르므로 흐름 안의 블록은
배경만 칠하고 있어도 그 판보다 위이고, **빈 자리의 포인터까지 통째로 먹는다.** 실제로 이
때문에 지구본이 전혀 돌아가지 않았다. 화면을 덮는 상자가 포인터를 넘기고 실제 조작 대상만
되살려야 한다 — 예전 헤더 알약이 같은 처리를 하고 있었다.

### 크기와 회전 (FR-002·033·035)

- 짧은 변의 **86%**. 1440×900에서 지름 770, 위아래 여백 65px씩이다. 꽉 채우면 896이라 여백이
  2px씩만 남는다
- 패널이 열리면 **투영의 중심과 반지름을 함께 옮긴다.** CSS 변환을 쓰지 않는 이유는 그려지는
  자리와 눌리는 자리가 한 함수에서 나와야 하기 때문이다. 반지름도 남는 폭을 봐야 한다 —
  중심만 옮기면 좁은 화면에서 지구본이 패널 뒤로 파고든다
- **회전 속도를 상수로 두지 않는다.** 반지름에서 계산해 커서 아래의 지점이 손을 따라오게 한다.
  1440×900 기본 크기에서 픽셀당 약 0.15도이고, 지구본이 620px 상자였을 때 쓰던 0.28의 절반쯤이다

`panelInset`·`clampPhi`·`degPerPx`·`shouldAutoSpin`을 **순수 함수로 빼 둔다.** 배선 안에 두면
테스트가 닿지 않고, 이 규칙은 한 줄만 틀려도 그려지는 자리와 눌리는 자리가 어긋난다 —
화면은 멀쩡해 보여서 알아채기 어렵다.

### 집중 모드는 흐리게가 아니라 비우기다 (FR-031)

처음에는 불투명도를 낮추고 `inert`를 걸었는데, 후경이 그대로 보이고 지구본이 원래 자리에
묶여 있었다. 아예 그리지 않으면 레이아웃이 다시 흘러 지구본이 가운데로 오고 포커스에서도
함께 빠진다. 단언도 "안 보인다"가 아니라 **"DOM에 없다"**로 한다 — jsdom에는 Tailwind CSS가
없어서 클래스만 바꾸는 방식은 테스트로 확인할 수 없고, 확인되지 않는 규칙은 오래 못 간다.

### 실측 (브라우저 필요)

1. **★ 지구본이 실제로 돌아가는지**(SC-012). 드래그·호버·클릭 셋 다. 포인터 처리를 한 곳만
   빠뜨려도 통째로 죽는데 **jsdom에는 히트 테스트가 없어 단위 테스트로 확인할 수 없다**
2. 패널을 열었을 때 지구본이 남는 영역의 중앙으로 옮겨 앉는지. 패널이 밀려 들어오는 0.28초와
   지구본이 옮겨 앉는 0.6초가 어긋나 보이지 않는지
3. 자전이 멈추는 세 조건. 셋째(커서가 나라 위)가 없으면 툴팁이 가리키는 나라가 빠져나간다
4. 회전이 손을 따라오는지. 390px에서는 지구본이 작아 픽셀당 각도가 반대로 커지므로 함께 본다
5. 위아래 회전이 극에서 서는지
6. 국가 목록이 하단에서 겹치지 않는지. 확대된 지구본과 우측 패널 어느 것과도 부딪히지 않아야
   한다. 칩 다섯 개가 약 550px이고 패널을 뺀 가용 폭이 약 900px이므로 한 줄에 들어와야 한다
7. 폴드 높이와 위아래 여백(SC-011)
8. `prefers-reduced-motion: reduce`에서 자전이 멈추는지 — **뉴스 화면에서도** 확인한다

## Project Structure

### Documentation (this feature)

```text
specs/005-news-globe/
├── spec.md              # 2026-08-26 — screens.md 동기화 미실시 (§드리프트)
├── plan.md              # 이 파일
├── research.md          # Phase 0 — 미결 11건 해소
├── data-model.md        # Phase 1 — 파생 값 정의 (새 엔티티 없음)
├── contracts/
│   └── README.md        # 005 소유 경로 + 001 정정 1건 + 추가 요청 3건
├── quickstart.md        # Phase 1 — 스토리별 수동 검증 시나리오
├── checklists/
│   └── requirements.md  # 기존
└── tasks.md             # Phase 2 (/speckit-tasks — 이 명령이 만들지 않음)
```

### Source Code (repository root)

```text
backend/src/main/java/com/penguinmilk/backend/
├── topic/                            # ★ 005가 새로 만드는 도메인 패키지
│   ├── NewsGlobeController           # GET /api/news/globe (+ industries[], FR-022·023)
│   ├── NewsTopicController           # GET /api/news/topics?country=
│   ├── TopicReportController         # GET /api/topics/{topicId}
│   ├── NewsOverlapController         # GET /api/news/overlaps (FR-024) — 계약 추가 ③
│   ├── NewsDateResolver              # ★ "오늘" 단일 결정 지점 (FR-011)
│   ├── TopicQueryRepository          # 네이티브 SQL — topic/topic_article/topic_company/topic_keyword
│   ├── NewsGlobeService              # 국가 5 + 건수 + 업종 × 국가
│   ├── TopicCardService              # 국가의 오늘 토픽 카드 (업종당 1건, ≤6)
│   ├── TopicReportService            # 레포트 조립 (기사 그룹 · 영향 종목)
│   ├── NewsOverlapService            # 002 VolumeRatio ∩ topic_company — 판정을 재정의하지 않는다
│   └── calc/                         # ★ 순수 함수 — 단위 테스트 선행
│       ├── IndustryChange            # 업종 평균 등락률 + 5거래일 스파크라인
│       └── ImpactedCompanies         # topic_company ∪ 업종 대표 폴백 (FR-016)
├── keyword/                          # ★ 006 소유 — 005가 최소 구현만 넣고 006이 확장한다
│   └── TrendingKeywordController     # GET /api/keywords/trending (FR-025) — 계약 추가 ④
└── company/Countries                 # 002 소유 — 005는 import만 한다 (이동하지 않는다, R-09)
    company/calc/VolumeRatio          # 002 소유 — 겹침 판정에 그대로 부른다 (SC-010)

frontend/
├── public/geo/
│   ├── countries-110m.json           # world-atlas v2 (Natural Earth 110m) — 커밋된 정적 자산
│   └── README.md                     # 출처·버전·갱신 방법
└── src/
    ├── app/
    │   ├── page.tsx                         # S1 지구본 + S2 브리핑 패널 — ★ 루트다
    │   └── topics/[topicId]/page.tsx        # S3 토픽 레포트 (FR-017 직접 진입)
    ├── components/news/
    │   ├── GlobeStage                       # 캔버스 호스트 등록 + 포인터 입력
    │   ├── BriefingPanel · TopicCard · KeywordChip · ViewOnlyBadge · CountryTooltip
    │   ├── CountryFallbackList              # FR-007 대체 목록 (키보드)
    │   ├── NewsArticleCard · ArticleGroup · AffectedStockChip
    │   ├── TodaySummaryRow                  # FR-022 + 검색 아이콘 (FR-019)
    │   ├── InsightCardHeader                # US5 카드 3장의 유일한 헤더 (screens.md §6)
    │   ├── IndustryStatCard · OverlapCard · TrendingKeywordCard   # FR-023·024·025
    │   ├── Sparkline                        # screens.md §6 공통 — 006도 같은 구조
    │   └── routes.ts                        # 006 검색 목적지 경로 상수 (006 확정 전까지 한 곳)
    └── lib/globe/                    # ★ 지구본 엔진 — React 밖의 순수 로직
        ├── engine.ts                 # rAF 루프 · 캔버스 단일 인스턴스 · 재부모화
        ├── render.ts                 # 육지·윤곽선·5개국 색·구형 음영 그리기
        ├── geo.ts                    # TopoJSON 디코드 · 5개국 feature 추출
        ├── hit.ts                    # 히트 테스트 (단위 테스트)
        ├── inertia.ts                # 관성 감속 · 드래그/클릭 판별 (단위 테스트)
        ├── focus.ts                  # 정면 회전 보간 (단위 테스트, FR-006)
        └── store.ts                  # Zustand — 선택 국가 · 캔버스 배치(placement)
```

> **레포트에 `TopicReportView` 컴포넌트를 두지 않는다.** `app/topics/[topicId]/page.tsx`가 위 조각들을 직접 조립한다 — 한 화면에서만 쓰는 레이아웃 컨테이너는 컴포넌트로 만들지 않는다(`screens.md §6` 말미 · `AGENTS.md §10`).

**Structure Decision**: 001이 정한 `backend/`·`frontend/` 구조를 그대로 쓴다. 005가 더하는 것은 백엔드 도메인 패키지 `topic/` 하나, 프론트 라우트 2개와 `components/news/`, 그리고 **`lib/globe/`** 다.

**`lib/globe/`를 React 밖으로 뺀 것이 이 plan의 구조적 결정이다.** 이유 셋:

1. **캔버스가 전역 하나**여야 한다(`screens.md §3`). 컴포넌트 트리에 렌더 상태를 두면 라우트 전환마다 재생성된다.
2. **히트 테스트·관성·드래그 판별이 순수 함수**여야 DOM 없이 단위 테스트를 먼저 쓸 수 있다(헌법 IX). 이 셋이 SC-001과 "드래그 직후 클릭"(Edge Case)을 좌우한다.
3. rAF 루프를 React 상태로 돌리면 60fps × `setState`가 된다.

**`Countries`를 `company/`에서 옮기지 않는다.** 002가 *"005가 착수해 `topic` 패키지를 만들 때 여기로 옮길지 팀이 정한다"*고 남겼는데, 옮겨도 동작이 하나도 바뀌지 않으면서 002 폴더 MR을 한 번 더 만든다. 그 javadoc이 이미 `public`으로 열어 뒀으니 **import해서 쓴다**. 세 번째 도메인(006)이 같은 타입을 필요로 할 때 함께 옮긴다. [R-09](research.md)
