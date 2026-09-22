# Implementation Plan: 펭귄밀크 주식 페이지 (002-stock-page)

**Branch**: `docs-S15P21E103-107-002-plan` (스펙 디렉터리 `002-stock-page`) | **Date**: 2026-08-31 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-stock-page/spec.md` (2026-08-31 `spec/screens.md` 동기화 8건 반영)

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

정보 위계를 화면 비중으로 구현하는 조회 전용 기능. **1급**(현재가·차트·거래량·관련 뉴스)을 크게, **3급**(재무 지표 7종)을 관련 뉴스 옆 380px 컨테이너에 작게. 스크리너에서 업종·시장·정렬로 종목을 고르고(US3), 상세에서 차트 아래 겹침 캡션과 관련 뉴스로 **뉴스가 시장에 어떻게 나타나는지**를 보여준다(US2 — 차트 위 토픽 핀은 2026-09-21에 걷었다, FR-014 폐기). 비로그인 전체 열람(FR-027), 쓰기 없음, 주문 패널은 영역만(003).

기술 접근:

1. **백엔드는 조회 5개뿐** — `/api/companies`, `/{id}`, `/{id}/chart`, `/{id}/topics`, `/{id}/metrics`. 계약은 **001이 이미 확정**(`specs/001-foundation/contracts/openapi.yaml`, `S15P21E103-97` 머지). 002는 계약을 만들지 않고 **구현만** 한다.
2. **파생 값은 전부 서버에서 계산해 내려준다** — 거래량 배수·급증 여부·MA20/60·52주 위치·업종 평균·겹침 캡션. 화면은 그리기만 한다. 같은 수치가 화면마다 달라지는 것을 막고(001 `AssetValuation`과 같은 이유), `Bar`·`Metric`·`Caption` 스키마가 이미 그렇게 생겼다.
3. **원화 환산은 001 `FxGate` 한 경로** — `CompanyCard.priceKrw`·`CompanyDetail.priceKrw`가 유일한 환산 지점이고, 002는 환율을 조회·캐시하지 않는다(헌법 III). ArchUnit이 검사한다.
4. **프론트는 Next.js App Router 라우트 1개** — `/stocks` 하나가 목록(S6)과 상세(S5)를 함께 갖고, 고른 종목은 `?company={id}`로 실린다. 업종·정렬과 같은 자리라 주소 하나가 화면의 조건을 전부 말한다. (2026-09-16 정정: `/stocks`·`/stocks/[companyId]` 두 개였다. 종목을 고르는 것이 화면을 옮기는 일이 아니게 되면서 합쳤다 — 그 결과 종목 전환에 문서 재로드도 RSC 왕복도 없다.)
5. **007 전에는 목 데이터로 개발** — `S15P21E103-9`의 `seed/`(종목 48·일봉 90일·토픽·재무·`metric_help` 7)가 원천. 002는 별도 목을 만들지 않는다.

**이 plan이 만드는 산출물**: `plan.md`, `research.md`, `data-model.md`(파생 값 정의 — 새 엔티티 없음), `contracts/README.md`(001 계약 중 002 소유분 + 정정 요청 2건), `quickstart.md`.

**이 plan이 만들지 않는 것**: `contracts/*.yaml` — 002가 쓰는 엔드포인트 5개의 스키마는 001 `openapi.yaml`에 이미 있다. 복제하면 진실이 둘이 된다(헌법 I).

## Technical Context

**Language/Version**: Backend **Java 21 / Spring Boot 3.3.x** · Frontend **TypeScript 5 / Next.js 15 (App Router) / React 19 / Tailwind CSS 4** · (Pipeline Python 3.12는 007, 이 plan 범위 밖)

> 출처: `specs/001-foundation/plan.md`(`S15P21E103-101`). 런북 부록 E의 `[D0 결정 #1]` 빈칸이 여기서 확정됐다. **2026-09-01 확인 — `-101`은 `dev`에 머지됐고, 여기 적힌 값이 `runbook/sdd-guide.md` 부록 E와 일치한다**(`analyze` 대조 완료).

**Primary Dependencies**: Backend — Spring Data JPA(001 엔티티·리포지터리 재사용) · springdoc-openapi(`/v3/api-docs` ↔ `openapi.yaml` diff) · Micrometer. Frontend — `openapi-typescript`(001 계약 → `schema.d.ts`) · `@stoplight/prism-cli`(001 백엔드 없이 개발) · 차트는 **research.md R-01에서 결정**(NEEDS CLARIFICATION: 부록 E `lightweight-charts` vs `screens.md` SVG polyline)

**Storage**: 읽기 전용. PostgreSQL 16 — `company`, `daily_price`, `financial_snapshot`, `metric_help`, `topic`, `topic_company`, `fx_rate`(001 `schema.sql`). **002는 새 테이블·컬럼을 만들지 않는다.** Redis는 001 `price:*`·`fx:*`를 읽기만 하며 002 전용 키를 두지 않는다.

**Testing**: Backend JUnit 5 + Testcontainers(PostgreSQL 16·Redis 7) — 파생 값 계산(거래량 배수·MA·52주·업종 평균·겹침 판정)은 **순수 함수 단위 테스트**, 엔드포인트 5개는 통합 테스트 + `OpenApiDiffTest`. Frontend 컴포넌트 테스트 최소, 화면 흐름은 [`quickstart.md`](quickstart.md) 수동 시나리오(헌법 IX). **돈 경로 아님** — 주문·체결은 003. 다만 `priceKrw`가 헌법 III 경로이므로 `ConstitutionArchTest`의 fx 격리 규칙이 002 패키지에도 적용된다.

**Target Platform**: Docker Compose `core` 프로파일(postgres·redis·backend·frontend·nginx). 브라우저는 데스크톱·모바일 **둘 다**(`spec/screens.md §8`) — 구조가 다른 곳은 `Viewport` variant.

**Project Type**: web application — `backend/` · `frontend/`. `seed/`는 001 소유, 002는 소비만.

**Performance Goals**: 조회 p95 200ms(008 FR-021) · **기간 탭·정렬·업종 전환 1초 이내**(SC-006, 95p) · 차트 초기 렌더 포함

**Constraints**: 기준 통화 KRW · 원화 환산은 001 `FxGate`만 경유(헌법 III) · **새 엔티티·새 FR 금지**(헌법 I, 001 FR-027) · 3급 지표는 단일 컨테이너, 카드형 금지(헌법 II) · 스크리너 카드에 재무 지표 금지(정렬 뱃지 예외) · 확정 상수는 `spec/plan.md §14`만(업종 6·시장 2·종목 약 48) · `core` 프로파일만으로 개발

**Scale/Scope**: 종목 48 · 업종 6 · 시장 2 · 기간 5(2W/1M/3M/6M/1Y) · 일봉 약 2만 행 · 화면 2(S6 스크리너 · S5 상세) · API 002 소유 = 5 · 컴포넌트는 `spec/screens.md §6`의 43종 중 S5·S6 해당분

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.* — 헌법 **1.0.2**(2026-08-28, `S15P21E103-103` 머지 `b3ffb2c`) 기준.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | 모든 태스크가 FR-001~028 + FR-023a를 구현한다. 새 FR 없음. 새 엔티티 없음 — 001 Key Entities 참조(001 FR-027). 002가 쓰는 엔드포인트 5개는 001 `openapi.yaml`이 진실이고 이 plan은 복제하지 않는다. **계약이 스펙과 어긋난 2건은 코드가 아니라 문서로 먼저 고친다** — `contracts/README.md` 정정 요청 |
| **II 정보 위계** | **예** | 002의 존재 이유. ① 3급 7종은 **관련 뉴스 옆 단일 컨테이너** 하나 — 1.0.2가 명시 허용한 배치(FR-018). 지표 사이 테두리·개별 배경 금지 ② `industryAvg`가 없는 지표는 **렌더하지 않는다**(FR-023a) — 계약이 7개를 다 내려주므로 **차단은 화면에서** 한다 ③ `help.caveat`는 계약이 `minLength: 1`로 강제, 화면은 3줄을 그대로 표시 ④ 스크리너 카드는 `badge` 외 재무 지표 없음, `badge`에도 `industryAvg` 병기(FR-005). 검사는 SC-001·002·003 |
| **III 환율 단일 통과** | **예** | 002의 환산 지점은 `CompanyCard.priceKrw`·`CompanyDetail.priceKrw` 둘뿐이고 **001 `FxGate.getUsdKrwRate()` 하나만** 호출한다. 002 패키지에서 `fx:` Redis 키·`fx_rate` 테이블 직접 접근 금지 — 001의 `ConstitutionArchTest`가 이미 `fx` 패키지 외 접근을 막으므로 002는 규칙을 **추가하지 않고 통과**한다. stale은 표시만 하고 조회를 막지 않는다(FR-028) |
| IV LLM 격리 | N/A | 002에 LLM 호출 없음. 토픽 제목·요약은 007이 만든 값을 읽기만 한다 |
| **V 단순성** | **예** | ES·MSA 없음. 새 Kafka 토픽·이벤트·테이블 없음. 파생 값은 전부 계산이고 저장하지 않는다(spec.md Key Entities). 스크리너 정렬은 SQL `ORDER BY`, 검색 아님 |
| **VI 2차 확장 대비** | **예** | DB 조회는 001 리포지터리 계층에만. 002는 서비스에서 쿼리를 직접 쓰지 않는다. 조회에 `at?` 시점 인자가 필요한 곳(2차 as-of)은 `ChartRange`로 이미 분리돼 있다 |
| **VII 인증·개인정보** | **예** | 스크리너·상세 모두 `security: []` — 비로그인 전체 열람(FR-027, AU-06). 002는 사용자 식별 정보를 읽지도 쓰지도 않는다 |
| **VIII 용어** | **예** | 도메인 `토픽`만 쓴다. Kafka 없음. `glossary.md §8` 금지어 미사용 |
| **IX 테스트** | **예**(돈 경로 아님) | 주문·지갑·랭킹을 건드리지 않으므로 테스트 선행 의무는 없다. 단 **파생 값 5종은 순수 함수로 분리해 단위 테스트를 먼저 쓴다** — 거래량 배수·MA·52주 위치·업종 평균·겹침 판정. 이 값들이 틀리면 SC-005(겹침 100%)·FR-011(급증 강조)이 조용히 깨진다. UI는 `quickstart.md` 수동 시나리오 |

**Complexity Tracking**: 위반 없음 — 표는 비어 있다(헌법 Governance).

### Phase 1 설계 후 재검사 (2026-08-31)

| 원칙 | 재판정 | 설계가 바꾼 것 |
| --- | --- | --- |
| I | **예** (유지) | 계약 정정 2건이 나왔으나 **문서를 먼저 고치는 경로**로 처리한다 — `contracts/README.md` §2, 001 승인 후 반영. 코드가 계약을 앞서지 않는다 |
| II | **예** (유지·강화) | R-03이 표시 차단 지점을 확정했다 — `industryAvg === null`이면 화면이 렌더하지 않는다. `verdict`는 색만. 규칙이 한 곳에 모였다 |
| III | **예** (유지) | `data-model.md §0`에서 `fx_rate`를 **002가 직접 읽지 않는 테이블**로 명시했다. 환산 지점은 `priceKrw` 둘뿐 |
| V | **예** (개선) | R-01이 `lightweight-charts` 의존성을 **제거**했다. 부록 E 원안보다 단순해졌다 |
| VI | **예** (유지) | 파생 값을 `calc/` 순수 함수로 분리 — 리포지터리 계층 규칙에 영향 없음 |
| IX | **예** (유지·구체화) | 단위 테스트 선행 대상을 5개로 특정했다(`data-model.md §2`). `quickstart.md`가 스토리별 수동 시나리오를 갖췄다 |

새 위반 없음. Complexity Tracking은 여전히 비어 있다.

## Project Structure

### Documentation (this feature)

```text
specs/002-stock-page/
├── spec.md              # 2026-08-31 screens.md 동기화 완료
├── plan.md              # 이 파일
├── research.md          # Phase 0 — 미결 4건 해소
├── data-model.md        # Phase 1 — 파생 값 정의 (새 엔티티 없음)
├── contracts/
│   └── README.md        # 001 계약 중 002 소유분 + 정정 요청 2건
├── quickstart.md        # Phase 1 — 수동 검증 시나리오
├── checklists/
│   └── requirements.md  # Validation 2회차까지 기록됨
└── tasks.md             # Phase 2 (/speckit-tasks — 이 명령이 만들지 않음)
```

### Source Code (repository root)

```text
backend/src/main/java/com/penguinmilk/backend/
├── company/                      # 002 소유
│   ├── CompanyQueryController    # GET /api/companies, /{id}
│   ├── ChartController           # GET /{id}/chart
│   ├── CompanyTopicController    # GET /{id}/topics
│   ├── MetricController          # GET /{id}/metrics
│   ├── ScreenerService           # 업종×시장×정렬 + 업종 평균 등락률
│   ├── ChartService              # 일봉 → Bar[] (MA·거래량 평균·급증)
│   ├── CompanyTopicService       # 관련 토픽 합집합 + 겹침 캡션
│   ├── MetricService             # 지표 7종 + 업종 평균 + metric_help
│   └── calc/                     # ★ 순수 함수 — 단위 테스트 선행
│       ├── MovingAverage         # MA20 · MA60 (부족하면 null)
│       ├── VolumeRatio           # 배수 · spike(≥2)
│       ├── Week52Position        # 최고 대비 %
│       ├── IndustryAverage       # 지표별 업종 평균 · ocf 양수 비율
│       └── OverlapCaption        # 토픽일 ∩ 급증일 → 최근 1건
└── (fx·company 엔티티·리포지터리는 001 소유 — 재사용)

frontend/src/
├── app/
│   ├── stocks/page.tsx                  # S6 스크리너
│   └── stocks/page.tsx                 # S6 목록 + S5 상세 (?company=)
├── components/stock/                    # screens.md §6의 S5·S6 해당 컴포넌트
│   ├── CompanyCard · IndustryTabs · MarketTabs · SortTabs
│   ├── PriceHeader · DualCurrency · DelayBadge · Week52
│   ├── PriceChart · VolumeChart · TopicPin · OverlapCaption · RangeTabs
│   ├── RelatedNewsList · TopicRow
│   ├── MetricStrip · MetricItem · MetricTooltip
│   └── OrderPanelSlot                   # 003이 채울 빈 영역 (FR-025)
└── lib/api/schema.d.ts                  # openapi-typescript 생성물 (001 계약)
```

**Structure Decision**: 001 `plan.md`가 정한 `backend/` · `frontend/` 구조를 그대로 쓴다. 002는 백엔드에 `company/` 패키지 하나, 프론트에 `app/stocks/` 라우트 하나와 `components/stock/`를 더한다. **파생 값 계산을 `company/calc/`로 따로 뺀 것이 이 plan의 유일한 구조적 결정**이다 — 컨트롤러·서비스에서 분리해야 DB·HTTP 없이 단위 테스트를 먼저 쓸 수 있고(헌법 IX), 같은 계산이 스크리너·상세·캡션 세 곳에서 재사용된다.
