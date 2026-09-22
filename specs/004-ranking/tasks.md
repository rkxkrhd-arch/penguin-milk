---
description: "Task list for 004-ranking implementation (origin/dev 69897a8 baseline, 2026-09-02 · analyze 1·2차 권장사항 반영)"
---

# Tasks: 펭귄밀크 랭킹 · 라이벌 · 포트폴리오 · 채점 (004-ranking)

**Input**: Design documents from `specs/004-ranking/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/README.md](./contracts/README.md), [contracts/internal.md](./contracts/internal.md), [quickstart.md](./quickstart.md)

**Tests**: 포함한다. 돈 경로 스펙(랭킹 점수·확인율·T+1 성과율·MDD·기여도)이라 헌법 IX·`checklists/requirements.md` Notes가 **테스트 선행**을 요구한다 — FR-001·008·009·011·015·019·021·022 (`research.md` R-14). `RankingConsistencyIT`(NF-01)는 머지 게이트.

**Organization**: 사용자 스토리(US1~US5)별 그룹. 각 스토리는 독립 구현·독립 테스트 가능.

**baseline**: `origin/dev` `69897a8`(2026-09-02). 001·002·003 백엔드와 프론트 셸이 머지되어 있다 — `RankingBoard`·`Rival`·`RivalRepository`·`AssetValuationService`(손익 분해·`positions`·`weightPct` 완성)·`CutInRule`·`OrderRepository`·`RegistrationService`·`app/ranking/page.tsx` 스텁·`RankingDisclaimer`·`FxRateLabel`·`StaleFxBadge`·`RetryCard`·`AreaState`·`CutInLayer`·`qk.ranking/portfolio/orders`·`invalidateAfterTrade` **전부 존재**. 004는 그 위에 얹는다(plan.md 기술 접근). 구현 브랜치는 `origin/dev`에서 딴다(`main`에는 001 계약·스키마만 있다).

**analyze 반영 (2026-09-02)** — `/speckit-analyze` 권장사항을 태스크로 옮겼다. 이 때문에 번호가 이전 판과 다르다.

| 발견 | 반영 |
| --- | --- |
| **G1** 신규 가입자가 ZSET에 없어 자기 행이 안 보임(SC-001 위반) | T008 테스트 · T017 `RankingRefresher`를 Foundational로 이동 · T018 `RegistrationService` 등재 훅 · T022 읽기 시점 자가 복구 · T020 검증 |
| **O1** 계약 정정이 Polish에 있어 US1이 계약을 어김 | T001로 **Phase 1 이동** — US1 차단 태스크 |
| **I1** `CompanyRepository.findByMarket` 없음(컷인 ⑦) | T013 Foundational additive |
| **D1** `FxRateLabel`이 이미 하는 일을 T019가 중복 | T025 — 헤더 환율은 `FxRateLabel` 하나. `Ranking.fx`는 근거 필드 |
| **A1** 퍼센트 포맷 함수 부재 | T006 `lib/format.ts`에 `formatPct`·`formatSignedPct` |
| **I2** `arch/architecture.md §1-2` 랭킹 연산 표 이탈 | T066 범위 확장 |
| **C1** SC-003·006·007·009 측정 태스크 없음 | T070 + `quickstart.md` "성능 확인" 절 |
| **C2** 환율 stale·갱신 지연 엣지 테스트 없음 | T020 assert 추가 |
| **E1** 체결 경로에서 `valuate()` 2회 | T033 — **재사용하지 않기로**(2차 analyze U1·U2). 값이 컷인 헬퍼 안에 갇혀 있고 전량 매도면 그 경로가 아예 없다. 지갑 하나 평가는 Redis 몇 번이라 결합이 더 비싸다 |
| **I1**(2차) T031이 T032의 `rankAll()`을 부르는데 병렬 표기 | 의존성 절 순서 정정 — `T032 → T031` |
| **U1·T1** spec 문구 정정 2건 | T067 docs MR(스펙 오너 승인) |
| **U2** `Ranking.me` null 조건 미명세 | T001 ④ 계약 description |

---

## 진행 상태 (2026-09-02, `/speckit-implement`)

**T001~T069 완료. T070은 자동 검증·측정까지 끝났고 화면 수동 확인만 남았다(구글 OAuth 자격증명 필요).**

브랜치 `feat-S15P21E103-12-004-skeleton` (from `origin/dev` `b84d984`) · Jira S15P21E103-12(골격) · S15P21E103-31(RK-01).

### 8회차 — Polish 마무리: 007 요청(T065) · 문서(T066·T067) · 측정(T070)

- **T065 — 007 `stream_realtime.py`에 `ranking:updated_at` 쓰기.** MR !104(별도 브랜치).
  ZADD 직후 `r.set(RANKING_UPDATED_AT_KEY, int(time.time()))` 1줄 + 상수 + 키 이름 assert.
  `pytest ai/tests/test_valuation.py` 16 passed · `ruff check ai jobs` clean
  (로컬에 pytest·ruff가 없어 스크래치패드 venv로 돌렸다 — 사용자 환경은 건드리지 않았다).
- **T066 — 기획 문서 3건 반영.**
  ① `arch/infra.md §5`에 `ranking:updated_at` 행 추가, "TTL을 걸지 않는 두 개" → **세 개**,
     갱신 시각을 왜 별도 키로 두는지 소절 추가.
  ② `arch/architecture.md §1-2`를 **전량 적재 + 애플리케이션 정렬**로 정정하고 제목을
     "랭킹 재계산 트리거가 두 개다" → "랭킹 점수를 쓰는 곳과 읽는 방식"으로 바꿨다 —
     쓰기 주체가 이제 여섯이라 "두 개"가 거짓이 됐다. `ZREVRANK`/`ZREVRANGE` 창 방식과
     `ZSCORE × 21`을 채택하지 않은 이유(동점 규칙)와 되돌릴 조건을 함께 적었다.
  ③ `§8 남은 결정`의 "랭킹 ZSET 갱신 주기"를 5초 마이크로배치로 체크(008 clarify 2026-08-28).
  008 `data-model.md §3` "Redis 키 10종" 갱신은 008 오너 몫으로 남는다.
- **T067 — spec 문구 정정 2건.** MR !105(docs, 스펙 오너 승인 대기).
  FR-006에 프로파일 조건, Key Entities의 스냅샷 소유를 "001 보유 · 004 적재·복원"으로.
- **T068·T069는 7회차에 끝냈다.**

### 성능 확인 결과 (T070, 2026-09-02 실측)

| 기준 | 측정 | 결과 | 판정 |
| --- | --- | --- | --- |
| SC-009 랭킹 진입 1초(95th) — **서버 몫** | `GET /api/ranking` 워밍업 10 + 50회, 사용자 203명 | **p50 24ms · p95 30ms · max 32ms** | ✅ 예산 1초의 3% |
| SC-006 라이벌 반영 1초 | `POST /api/rivals` + `?tab=rivals` 재조회 20회 | **p50 57ms · p95 220ms** | ✅ (max 220ms는 첫 회차 — JIT·행 잠금 초기화) |
| SC-007 종가 후 1시간 채점 | 잡 1회 비용 + 폴링 주기 | **잡 61ms**, 주기 기본 10분 → **최악 10분 + 61ms** | ✅ 예산 1시간 |
| SC-003 30초 반영 | `data` 프로파일 필요 | **미측정** | 007 quickstart US2와 함께 |

측정 환경: Testcontainers(postgres 16.15 · redis 7.4.11) + MockMvc, 같은 코드 경로.
전용 부하 도구를 들이지 않았다(quickstart 방침). 측정용 테스트는 커밋하지 않고 지웠다 —
남기면 CI에서 하드웨어에 따라 흔들리는 테스트가 하나 늘어난다.

랭킹 조회가 Redis 1회 + SQL 2회(닉네임·확인율)라 `arch/infra.md §10`의 전제와 달라졌는데,
203명에서 p95 30ms라 확인율 집계 캐싱(research R-02 첫 후보)은 아직 필요하지 않다.

### T070에 남은 것

`docker compose --profile core up` 후 `/ranking`·`/portfolio/me` **수동 화면 확인**이 남았다.
`.env`가 없고 두 화면이 로그인 전용이라(FR-005) **구글 OAuth 자격증명이 있어야 한다** —
자격증명 없이 띄우면 비로그인 안내 문구까지만 확인되고 S8·S9 표는 볼 수 없다.
자동 검증은 그 자리를 상당 부분 메운다: `RankingControllerIT`·`PortfolioControllerIT`가
응답을, `RankingTable`·`HoldingsList`·`Scorecard`·`MyOrdersList` 테스트가 렌더를 본다.

### 최종 검증 (2026-09-02)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (605 tests, 0 failed)
                               verifySchemaSync · ConstitutionArchTest ·
                               RankingContractTest(필수 승격) · RankingConsistencyIT(NF-01) 포함
frontend: pnpm lint         →  0 issues
          pnpm test         →  23 files, 196 tests passed
          pnpm build        →  9/9
ai:       pytest ai/tests/test_valuation.py  →  16 passed
          ruff check ai jobs                 →  All checks passed
```

quickstart `검산식 요약` 12행 전부가 테스트로 존재한다 — 확인율 62.5%/66.67%/`null`,
T+1 매수 +2.0000%·매도 +1.4694%, 동점 순위, `around` 세 경계, MDD 6.67%/0%, 누적 +2.4%.

### 7회차 — Polish 착수: ArchUnit 확인(T068) · 계약 검사 승격(T069)

- **T068은 규칙 추가 없이 확인으로 끝났다.** 기존 `lowLevelDataAccessOnlyInAllowedPlaces`가
  허용 패키지를 `fx`·`quote`·`ranking`으로 열거하므로 새 `scoring` 패키지는 자동으로 금지 대상이고,
  실제로 리포지토리만 쓴다. 004 컨트롤러 4개는 서비스만 주입하고, `fx_rate`·`FxQuote.rate()`를
  꺼내는 곳도 없다(주석에 이름이 나오는 것뿐). 규칙을 하나 더 두면 같은 것을 두 번 말하게 된다.
- **T069 — 계약 검사를 필수로 올렸다.** 골격 시절에는 미구현 경로를 경고로 넘겼는데(스토리를
  채우는 동안 빌드를 빨갛게 두지 않으려고) 그 상태로 남기면 **누가 컨트롤러를 지웠을 때 계약
  검사가 조용히 통과한다**. 미구현 판정을 별도 테스트로 분리하고 `continue`를 없앴다.
  승격이 실제로 작동하는지 `MyOrdersController`의 경로를 잠시 바꿔 두 테스트가 빨갛게 되는 것을
  확인하고 되돌렸다.

### 6회차 — US5 과정을 채점받는다 (T050~T064)

브랜치 `feat-S15P21E103-35-004-scoring` (from `origin/dev` `5f3ae04`) · Jira S15P21E103-35(SC-01).

- **백엔드** — `ScoringEngine`(T+1 채점), `T1ScoringTrigger`(10분 폴링), `Scorecard`(누적·MDD·기여도),
  `MyOrdersService`/`Controller`, `PortfolioService` 성적표·컷인, ★ `CutInRule.decideAtPortfolioView`,
  ★ `Order` 채점 게터 3개, ★ `order/dto/MyOrderResponse` 삭제.
- **프론트** — `useMyOrders`(무한 스크롤), `Scorecard.tsx`, `MyOrdersList.tsx`,
  ★ `CutInLayer`에 "하루 1회", 포트폴리오 본인 섹션 조립. `/portfolio/[userId]` 1.99 → 3.78 kB.
- **테스트** — `ScoringEngineTest` 8건 · `ScoringEngineIT` 9건 · `ScorecardTest` 15건 ·
  `MyOrdersControllerIT` 10건 · `PortfolioControllerIT` +13건(성적표 7·컷인 6) ·
  `Scorecard.test.tsx` 10건 · `CutInLayer.test.tsx` 6건.
- **계약 검사에 미구현 경고가 하나도 남지 않았다** — 004 소유 5경로 전부 구현·대조된다(T069 전제).

### 6회차에 판단한 것

- 🐛 **페이지 오프셋이 21씩 밀려 21번째 주문이 사라졌다.** `hasMore`를 판정하려고
  `PageRequest.of(page, 21)`을 썼는데 오프셋이 `page × size`라 페이지 1이 21번째부터 시작했다.
  테스트가 "25건 중 page=1이 4건"으로 잡아 줬다. `Slice`로 바꿨다 — 프레임워크가 한 건 더
  읽어 `hasNext()`를 만들면서 오프셋은 20 단위로 유지한다. 손으로 페이징을 흉내 내지 말 것.
- 🐛 **`@Min(0)`이 400이 아니라 500을 냈다.** 파라미터 제약 위반은 `ConstraintViolationException`인데
  001 `GlobalExceptionHandler`가 그것을 매핑하지 않는다. 001에 매핑을 더하는 것은 이 MR의 범위를
  넘어, `PortfolioController`가 `userId`를 푸는 방식대로 컨트롤러에서 직접 던졌다.
  **`@Min`을 쓰는 다음 엔드포인트도 같은 함정에 빠진다** — Polish에 남길 후속 사항이다.
- **채점은 종가로 한다.** 현재가(Redis)로 채점하면 재실행마다 값이 바뀌어 "채점"이 아니게 된다.
  종가는 확정값이라 멱등할 수 있고, 그래서 10분 폴링이 안전하다.
- **종가가 없으면 0%가 아니라 대기다.** 채워 버리면 나중에 일봉이 들어와도
  `where scored_at is null` 때문에 못 고친다. 미채점으로 남기면 다음 폴링이 줍는다.
- **시장의 날짜는 시장의 시간대로만 정의된다.** KST 9월 9일 05시 체결의 미국 주문은 뉴욕에서
  9월 8일이고, T+1도 그 기준이어야 한다. 서버 시각으로 자르면 미국 주문 전부가 하루 밀린다.
- **공휴일을 계산하지 않고 캘린더에 묻는다.** 추석 직전 9/23 체결의 T+1은 닷새 뒤 9/28이다.
  이건 규칙으로 유도할 수 없고, 007이 실데이터로 채우는 표가 이미 있다.
- **MDD는 일별로 접는다.** 스냅샷은 매시간 쌓이는데 그대로 세면 장중 흔들림까지 낙폭이 되어
  부풀려진다. 하루의 마지막 값만 남긴다("일별 스냅샷 기준", FR-022).
- **기여도에 전량 매도한 종목도 남긴다.** 평가액이 0이어도 매도가 매수보다 크면 벌었고,
  그 사실이 사라지면 "판 것은 없던 일"이 된다. 합이 총 손익과 다른 것은 각주로 밝힌다 —
  비용을 종목에 배분해 숫자를 맞추면 "그 종목이 얼마를 벌어 줬나"의 답이 흐려진다.
- **컷인 조건 표를 `CutInRule` 한 곳에 모았다.** 003이 ①②④⑧만 판정하고 ③⑤⑥⑦ 자리에
  `default -> false`를 남겨 뒀다. 임계값 넷을 `PortfolioService`에 쓰는 대신 그 구멍을 메웠다 —
  클래스가 스스로 "조건 8개의 표"라고 선언해 둔 자리다. ③의 +10%는 ④와 숫자가 같지만
  **다른 것을 재는 값**이라 상수를 합치지 않았다(하나가 바뀔 때 다른 쪽이 조용히 따라간다).
- **컷인 "하루 1회"의 저장 위치를 정했다 — 003의 미결 사항 해소.** 전용 테이블은 헌법 V,
  Redis는 `order` 패키지 접근 제한(헌법 VI)으로 막혀 있어 남은 자리가 브라우저였다.
  잃어도 손해가 "한 번 더 뜬다"뿐이라 값에 맞는 보장이다.
- **기록을 표시 순간이 아니라 퇴장 순간에 한다.** 띄우자마자 기록하면 이미지 파일이 없어
  `onError`로 사라진 날까지 "봤다"로 세어 그날을 날린다. 겸사겸사 린터(효과 안의 `setState` 금지)도
  이 모양에서 통과한다 — 판정은 순수한 읽기라 렌더 중에 하고 기록만 콜백에서 한다.
- **`더 보기`를 손으로 이어 붙이지 않았다.** `page` 상태 + 배열이면 같은 페이지 재조회 때
  같은 주문이 두 번 쌓인다. 이미 들어와 있는 `useInfiniteQuery`가 페이지별 캐시를 들고 있어
  그 버그가 애초에 없다.
- **채점 테스트가 seed를 되돌린다.** seed 주문 3건의 `채점 대기`는 다른 클래스의 픽스처다.
  채점해 놓고 두면 `MyOrdersControllerIT`가 실행 순서를 탄다 — `@AfterEach`에서 채점 열 셋을
  다시 `null`로 만든다. 시세·현금·스냅샷도 같은 이유로 복구한다.

### 검증 (6회차, 2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (604 tests, 0 failed)
                               RankingContractTest 미구현 경고 0건
frontend: pnpm lint         →  0 issues
          pnpm test         →  23 files, 196 tests passed
          pnpm build        →  9/9 · /portfolio/[userId] 3.78 kB
```

### 5회차 — US4 포트폴리오 열람 (T043~T049)

브랜치 `feat-S15P21E103-34-004-portfolio` (from `origin/dev` `65cdca5` — US1~US3 머지 후) ·
Jira S15P21E103-34(RK-08).

- **백엔드** — `PortfolioService`(003 `valuate()` 결과를 **깎아** 담는다), `PortfolioController`
  (`me` 별칭 해석), `scoring/ReturnRate`(수익률 산식을 `CheckRate` 옆으로 올림).
  계약 검사에서 포트폴리오 경로가 미구현 경고를 벗었다 — 남은 것은 US5의 `GET /api/users/me/orders` 하나.
- **프론트** — `usePortfolio`, `HoldingsList`, `app/portfolio/[userId]/page.tsx`.
  `/portfolio/[userId]` 라우트가 새로 생겼다(1.99 kB).
- **테스트** — `PortfolioPiiTest` 3건, `PortfolioControllerIT` 10건, `HoldingsList.test.tsx` 6건.

### 5회차에 판단한 것

- **이 서비스는 계산하지 않고 깎는다.** 총자산·비중·수익률은 003 `valuate()`가 이미 갖고 있다.
  포트폴리오가 다시 계산하면 지갑과 갈라지고 그게 NF-01이 막는 사고다. `PortfolioControllerIT`가
  지갑 응답과 원 단위 일치를 단언해 **NF-01의 네 번째 값**을 그 줄에 세웠다(T029에서 US4로 미뤄 둔 것).
- **비노출을 두 겹으로 지킨다.** 응답 JSON 문자열에 금지 키 9개가 없는지 보는 테스트와,
  `Holding` 레코드 컴포넌트 이름 집합을 리플렉션으로 고정하는 테스트를 함께 뒀다. 앞엣것은
  "지금 응답"을, 뒤엣것은 **구조**를 지킨다 — 누가 `qty`를 되살리면 어떤 화면도 안 쓰더라도 걸린다.
- **환율 장애를 여기서는 삼키지 않는다.** 랭킹은 `fx: null`로 내려도 이전 점수로 순위가 남지만,
  포트폴리오는 미국 종목 평가액 없이 할 말이 없다. 계약이 이 경로에만 503을 선언한 이유이고,
  `FxUnavailableException`이 `CustomError`라 전역 핸들러가 그대로 낸다 — 코드를 더할 것이 없었다.
- **`me`는 별칭이지 다른 자원이 아니다.** 경로를 둘로 나누면 응답 조립도 둘이 되고 언젠가
  한쪽에만 필드가 붙는다. 컨트롤러에서 세션 id로 바꿔 같은 서비스 호출로 흘린다 — 내 id를
  타인 경로로 넣어도 `isMe`가 참인 이유다. 프론트 훅도 같은 이유로 캐시 키를 내 숫자 id로 통일한다.
- **수익률 산식을 `scoring`으로 올렸다.** 랭킹 행·포트폴리오 헤더·US5 성적표 세 곳이 쓴다.
  `CheckRate`가 이미 그 자리에 있었고 같은 이유(화면마다 다른 값이 보이면 안 된다)로 옆에 뒀다.
- **`INDUSTRY_LABEL` 사본을 없앴다.** 003 `WalletCard`의 주석이 *"002가 같은 표를 쓰게 되면
  그때 `lib`으로 올린다"*고 스스로 조건을 적어 뒀고, dev의 002 스크리너가 `lib/industry.ts`를
  이미 만들어 그 조건이 충족돼 있었다. 004가 세 번째 소비자라 사본을 지우고 `industryLabel()`로
  바꿨다(★ 003 파일 import 한 줄 — 안전한 조회 함수라 표 인덱싱보다 낫다).
- **순위 0을 "1위"로 보이게 두지 않았다.** `rankOf()`는 순위표에 없으면 0을 준다. 화면이 그대로
  `0위`를 쓰면 오류처럼 보이고 숨기면 1위 옆 빈칸이 된다 — `순위 집계 중`으로 적었다.
- **404에 재시도 버튼을 주지 않는다.** 없는 사용자는 몇 번 눌러도 없다(`retryable: false`).
  `AreaState`의 공통 오류 카드 대신 `찾을 수 없는 사용자입니다`를 쓴다.
- **`RivalButton`의 요구를 세 필드로 좁혔다.** 랭킹표는 행 전체를 갖고 있지만 S9 헤더에는
  순위·자산이 다른 모양으로 있다. 버튼이 쓰는 것은 대상 id와 두 불리언뿐이었다.
- **`cashKrw`를 넣었다가 뺐다.** 계약이 주는 것은 현금 **비중**뿐이다 — 남의 현금 금액은
  보여 주지 않는다. 쓸 데 없는 옵셔널 prop을 남기지 않았다.

### 검증 (5회차, 2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (551 tests, 0 failed)
frontend: pnpm lint         →  0 issues
          pnpm test         →  21 files, 180 tests passed
          pnpm build        →  9/9 · /portfolio/[userId] 1.99 kB
```

### 4회차 — US3 라이벌 등록·해제 (T034·T035·T037·T038·T040~T042)

- **백엔드** — `RivalService`(등록·해제·id 집합), `RivalController`(`POST /api/rivals` 201 ·
  `DELETE /api/rivals/{userId}` 204). 계약 검사에서 이 두 경로가 "미구현" 경고를 벗었다 —
  남은 경고는 US4·US5의 두 경로뿐이다.
- **프론트** — `api/ranking.ts`에 `addRival`·`removeRival`, `lib/ranking.ts`에 `useRivalMutation`,
  `features/ranking/RivalButton.tsx`, 페이지가 `rivalSlot`으로 행마다 버튼을 넘긴다.
  `/ranking` 2.5 kB → 4.6 kB.
- **테스트** — `RivalServiceIT` 9건, `RivalButton.test.tsx` 5건.

### 4회차에 판단한 것

- **상한을 지키는 잠금은 나를 잠근다.** 세는 것과 넣는 것 사이가 벌어지면 두 요청이 각각
  "19명이네"를 읽고 21번째가 생긴다. `findForUpdateById(me)`로 <b>내</b> 계정 행을 잠가
  같은 사람의 등록만 줄 세운다 — 상대를 잠그면 인기 있는 사람이 병목이 된다.
  잠금을 뺀 채 돌려 빨간불(`9 tests, 1 failed`)을 확인하고 되돌렸다.
- **라이벌 집합의 주인을 하나로 모았다.** US1에서 `RankingService`가 `RivalRepository`를
  직접 읽고 있었는데, `RivalService.rivalIdsOf()`가 생기면서 같은 스트림이 두 곳이 됐다.
  서비스 쪽으로 넘겨 한 곳만 남겼다.
- **해제는 멱등이 아니다.** 등록은 두 번 눌러도 같은 응답(계약에 "이미 등록됨" 코드가 없다),
  해제는 없는 관계면 404다. 계약이 그렇게 적혀 있고, 화면에서 사라진 버튼을 다시 누를 경로도 없다.
- **낙관적 업데이트를 하지 않았다.** 상한과 멱등을 서버가 판정하므로 먼저 눌린 것처럼 그리면
  21번째에서 되돌려야 하고, 그 되돌림이 사용자에게는 깜빡임이다. 대신 `isPending` 동안 버튼을
  잠그고 성공 시 `["ranking"]`을 통째로 무효화한다(SC-006의 1초 반영).
- **거부 문구는 버튼 아래 남는다.** toast로 띄우면 표에서 어느 행이 거부됐는지 알 수 없다.
  문구는 서버 `message`를 그대로 쓴다 — 상한 20을 화면에도 적으면 상수가 두 곳이 된다.

### 검증 (4회차, 2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (415 tests, 0 failed)
frontend: pnpm lint         →  0 issues
          pnpm test         →  15 files, 118 tests passed
          pnpm build        →  ✓ 8/8 · /ranking 4.6 kB
```

### 3회차 — US2 NF-01 게이트 · 스냅샷 · 복원 (T029~T033)

- **백엔드** — `RankingSnapshotJob`(매시 정각 + 한국·미국 마감 직후, 어드바이저리 락으로 blue/green
  중복 차단), `RankingService.rankAll()`·`restoreFromLatestSnapshot()`, `RankingBoard.restore()`,
  ★ `OrderService.place()`에 재계산 한 줄.
- **테스트** — `RankingConsistencyIT` 8건(**NF-01 머지 게이트**), `RankingSnapshotJobIT` 9건.
- **T029의 포트폴리오 응답 단언은 US4로 미뤘다.** `GET /api/users/{userId}/portfolio`가 아직 없다.
  네 값 중 세 값(지갑 · 랭킹 응답 · ZSET)은 이번에 굳혔고, 포트폴리오는 T044에서 같은 단언에 더한다.

### 3회차에 판단한 것

- 🐛 **거짓 초록을 하나 잡았다.** 락 테스트가 `JdbcTemplate`으로 `pg_try_advisory_lock`을 잡고
  잡을 불렀는데, 커넥션이 곧 풀로 돌아가고 잡이 **같은 커넥션**을 받았다. 어드바이저리 락은
  세션 안에서 재진입이라 `pg_try_advisory_xact_lock`이 통과해 버렸다. 다른 인스턴스를 흉내 내려면
  `DataSource.getConnection()`으로 커넥션을 붙잡고 있어야 한다 — 풀이 있는 곳에서 세션 락을
  테스트할 때 반복될 함정이다.
- 🐛 **공유 Redis를 다시 오염시켰다.** 복원 테스트가 `price:*`를 전부 지우고 되돌리지 않아
  `SeedSmokeIT` 5건이 깨졌다(`405 tests, 5 failed`). `PostgresRedisContainers`에
  `capturePrices`/`restorePrices`를 두고 시세를 흔드는 두 클래스가 부른다. 1회차의
  사용자 오염과 같은 뿌리 — 싱글턴 컨테이너에서 지운 것은 반드시 되돌린다.
- **NF-01 게이트가 실제로 게이트인지 확인했다.** `OrderService`의 재계산 한 줄을 잠시 지우고
  돌려 빨간불(`7 tests, 1 failed`)을 본 뒤 되돌렸다. 통과만 보고 넘기면 아무것도 막지 않는
  테스트를 게이트라고 부르게 된다.
- **체결 테스트는 롤백한다.** 실제 주문을 커밋하면 seed 지갑 절대값을 단언하는 003
  `NfConsistencyIT`가 실행 순서에 따라 깨진다. 메서드 하나에만 `@Transactional`을 걸고,
  트랜잭션 밖인 ZSET은 `@AfterTransaction`에서 되돌아온 DB 기준으로 다시 계산한다.
- **복원은 재계산이 아니라 스냅샷이다.** `price:*`까지 사라진 상태를 테스트가 재현한다 —
  그 상황에서 `valuate()`는 던지므로 재계산으로는 순위가 살아나지 않는다. 복원된 갱신 시각도
  현재가 아니라 그 스냅샷 시각으로 내려 "방금 계산한 것처럼" 보이지 않게 했다.
- **잡은 트리거와 하는 일이 분리돼 있다.** `@Scheduled` 세 개가 모두 `run()` 하나를 부르고,
  테스트는 `run()`을 직접 부른다(헌법 VI). 서머타임은 `zone`이 흡수하므로 UTC cron 하나로
  뭉치지 않았다.

### 검증 (3회차, 2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (406 tests, 0 failed)
frontend: pnpm lint         →  0 issues
          pnpm test         →  14 files, 113 tests passed
```

### 2회차 — US1 전체 랭킹 (T019~T028) + 라이벌 탭 조회 선반영

- **백엔드** — `RankingOrder`(순수 정렬·창), `RankingService.board()`, `RankingController`.
  `GET /api/ranking`이 계약과 대조되기 시작했다(`RankingContractTest`가 이제 이 경로를 실제로 검사).
- **프론트** — `api/ranking.ts`(타입 바인딩), `lib/ranking.ts`(`useRanking`, 30초 폴링),
  `features/ranking/{RankingHeader, RankingTable, RankingRow}`, `app/ranking/page.tsx` 스텁 교체.
  `/ranking` 라우트가 130 B → 2.5 kB로 바뀌었다(실제 화면이 붙었다는 뜻).
- **테스트** — `RankingOrderingTest` 13건(정렬·동점·창 경계), `RankingControllerIT` 15건,
  `RankingTable.test.tsx` 10건.
- **T036·T039를 US1에서 선반영했다.** 라이벌 탭은 `RivalRepository.findByUserId`(Foundational T012)만
  있으면 되는 3줄 필터이고, `isRival` 표시는 전체 탭에도 필요하다. 한 operation을 반쪽만
  구현해 `tab=rivals`가 거짓을 말하게 두는 것이 더 나빴다. US3에는 **쓰기 경로**(등록·해제·상한)와
  버튼만 남는다.

### 2회차에 판단한 것

- **동점 정렬을 순수 함수로 뺐다.** `RankingOrder`는 조회를 모른다 — 47등·12등·5등·꼴등·빈 목록
  경계를 Redis 없이 13건으로 굳혔다. `around`가 7행을 넘지 않는다는 계약(maxItems)도 1~100등 전부를
  돌려 확인한다.
- **`···`를 화면이 다시 판정한다.** 서버가 겹침을 제거해 보내지만, 그것을 믿고 무조건 그리면
  11등에게 존재하지 않는 생략 구간이 보인다. `around[0].rank > top.last.rank + 1`일 때만 접는다.
- **손익 색은 반올림한 값으로 정한다.** `-0.004`는 `0.00%`로 쓰이는데 원본 부호로 색을 고르면
  0%인데 분홍이 된다. 002가 `roundedPct`를 만든 이유가 그것이고 랭킹 행도 그것을 쓴다.
- **환율 실패를 랭킹에서 삼킨다.** `FxUnavailableException`을 `RankingService` 한 곳에서 잡아
  `fx: null`로 내린다 — 전파하면 국내 종목만 보유한 사람들의 순위표까지 환율 하나 때문에 사라진다.
  계약이 nullable인 이유(S15P21E103-121)를 코드가 그대로 쓴다.
- **테스트가 Redis를 직접 만진다.** 갱신 시각 키를 지우는 것은 테스트만의 필요라
  `RankingBoard`에 삭제 API를 두지 않았다. 운영 코드에 쓸 곳 없는 문을 여는 대신
  테스트에서 `StringRedisTemplate`을 주입한다(ArchUnit은 테스트를 보지 않는다).

### 검증 (2회차, 2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (verifySchemaSync·ConstitutionArchTest·RankingContractTest 포함)
frontend: pnpm lint         →  0 issues
          pnpm test         →  14 files, 113 tests passed
          pnpm build        →  ✓ 8/8 · /ranking 2.5 kB
```

### 1회차 — 골격: ZSET 소유·리포지토리·확인율·가입 등재

- **T001은 별도 MR로 이미 머지됐다** — 001 계약 정정 4건(S15P21E103-121, MR !80). `Ranking.fx` nullable이 US1을 막고 있었다. 이번 회차에서 `pnpm gen:api`로 `frontend/src/api/schema.d.ts`를 재생성해 `fx: FxRate | null`이 타입에 반영됐다.
- **신규 파일 13** — `common/config/SchedulingConfig`, `ranking/{package-info, RankingSnapshot, RankingSnapshotRepository, RankingRefresher}`, `ranking/dto/{RankingResponse, PortfolioResponse, RivalCountResponse}`, `scoring/{package-info, CheckRate}`, `scoring/dto/MyOrder`, `wallet/{SawAggregate, TradedAmount}`
- **★ 확장 6** — `RankingBoard`(+`all`·`putAll`·`updatedAt`·`Entry`), `OrderRepository`(+집계 3·미채점 조회·네이티브 채점 UPDATE·최근 매도), `UserRepository`(+`findForUpdateById`), `RivalRepository`(+`findByUserId`), `CompanyRepository`(+`findByMarket`), `RegistrationService`(+가입 후 등재), `lib/format.ts`(+`formatPct`), `features/trade/format.ts`(`pct` → 001 것 재수출)
- **테스트 3** — `CheckRateTest` 6건, `RegistrationRankingIT` 4건, `RankingContractTest` 2건

### 이번 회차에 판단한 것

- **`formatSignedPct`는 이미 있었다.** 002가 `lib/format.ts`에 `roundedPct`와 함께 넣어 뒀다. T006을 "새로 만들기"에서 "003의 `pct`를 그것으로 재수출 + 부호 없는 `formatPct`만 추가"로 바꿨다. 003의 자체 구현은 반올림 전 값으로 부호를 정해 `-0.004`가 `-0.00%`이면서 손실 색을 받는 구멍이 있었고, 넘기면서 함께 닫혔다.
- **`RankingContractTest`는 `contract` 패키지에 산다.** `ContractDocs`가 패키지 전용이다. tasks의 경로를 정정했다.
- **`@Scheduled`를 테스트 컨텍스트에서 끈다.** 컨텍스트가 뜨는 순간 트리거가 발화해 seed 주문이 채점되면 `채점 대기`를 단언하는 US5 테스트가 실행 순서를 탄다. `SchedulingConfig`에 `penguin.scheduling.enabled` 게이트(003 `penguin.events.enabled`와 같은 결)를 두고 `PostgresRedisContainers`가 `false`를 준다.
- 🐛 **테스트 오염을 한 번 만들고 고쳤다.** `RegistrationRankingIT`가 만든 사용자가 공유 컨테이너에 남아 `SeedSmokeIT`의 "랭킹에 3명"을 깨뜨렸다(`362 tests, 1 failed`). `@AfterEach`에서 만든 계정을 지우도록 고쳤다 — Testcontainers가 클래스 간 싱글턴이라는 것을 잊으면 다시 나올 실수다.
- **가입 등재는 `afterCommit`이다.** 커밋 전에 올리면 닉네임 유니크 위반이 flush에서 터질 때 Redis만 남아 유령 엔트리가 된다. 001 `WithdrawalService`가 세션을 한 번 더 쓸어내는 자리와 같은 패턴.

### 검증 (2026-09-02 실행)

```
backend:  sh gradlew check  →  BUILD SUCCESSFUL (366 tests, verifySchemaSync·ConstitutionArchTest 포함)
frontend: pnpm lint         →  0 issues
          pnpm test         →  13 files, 103 tests passed
          pnpm build        →  ✓ 8/8 static pages
```

### 다음 회차가 딛는 것

US2(NF-01 머지 게이트)가 다음이다. `RankingRefresher.refreshAll()`과 `RankingSnapshotRepository`가
이미 있어 `RankingSnapshotJob`(락 → 재계산 → 스냅샷)과 `RankingService`의 복원 분기만 더하면 된다.
`RankingConsistencyIT`는 지갑·랭킹·포트폴리오 세 응답을 비교하는데 포트폴리오는 US4다 —
US2에서는 `GET /api/wallet` ↔ `GET /api/ranking`.me ↔ ZSET 점수 셋으로 먼저 굳히고,
US4에서 포트폴리오를 그 단언에 더한다.

---

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 미완 태스크 의존 없음)
- **[Story]**: US1~US5 (Setup·Foundational·Polish은 라벨 없음)
- 모든 태스크에 정확한 파일 경로. **★** = 001·003 소유 파일 additive 변경 → 해당 오너 리뷰

## Path Conventions (plan.md — dev baseline)

- Backend: `backend/src/main/java/com/penguinmilk/backend/{ranking,scoring}/` (004 소유), `.../{wallet,user,order,company,common/config}/`(★ additive), 테스트 `backend/src/test/java/com/penguinmilk/backend/{ranking,scoring}/`
- Frontend: `frontend/src/app/ranking/page.tsx`(스텁 교체) · `frontend/src/app/portfolio/[userId]/page.tsx`(신규) · `frontend/src/features/ranking/` · `frontend/src/lib/ranking.ts` · `frontend/src/lib/format.ts`(★ 001) · `frontend/src/features/trade/CutInLayer.tsx`(★ 003)
- **스키마 변경 없음 · 새 seed 파일 없음 · 새 의존성 없음** (`V1__baseline.sql`·`seed/R__006_users.sql` 재사용, `data-model.md §0·§5`)

## 외부 의존 (태스크 아님, 조율 사항 — `plan.md` "001 · 003 · 007 · 기획 문서 조율")

| 의존 | 상태 | 처리 |
| --- | --- | --- |
| 001 `RankingBoard`·`Rival*`·`ranking_snapshot`·`orders.scored_*`·`idx_order_unscored`·`AssetValuationService.valuate()` | **머지됨** | 재사용·확장. 새로 만들지 않음 |
| 007 `jobs/stream_realtime.py` — 현재가·환율 트리거 ZSET 재계산 | **머지됨**(T040·T061) | 004는 쓰기 주체를 추가하지 않고 가입·체결·매시만 더한다(R-01). `ranking:updated_at` SET 1줄은 T065 요청 |
| 001 US4 프론트 `RequireAuth`(T067)·`useRequireLogin`(T068)·`LoginDialog` | **미착수** | 004 화면은 `useAuth()` + `AUTH_REQUIRED_EVENT` dispatch로 가드(003 `OrderPanel`과 같은 방식). 머지되면 교체 |
| 001 `openapi.yaml` 정합 4건 | 계약 | **T001 — US1 착수 전 머지 필요**(②가 차단). 나머지는 같은 MR로 |
| 003 `OrderService.place()` 1줄 · `MyOrderResponse` 삭제 · `CutInLayer` 훅 | 003 소유 | T033·T058·T063 — additive, 003 오너 리뷰 |
| 008 `scheduler` 컨테이너 | `data` 프로파일 | **의존 없음** — 스냅샷·채점은 백엔드 `@Scheduled`(`core`에서 동작) |
| Jira 이슈 | 미생성 | 유저 스토리 단위 5개(제목 `[RK-01] …`·`[RK-11] …`·`[RK-08] …`·`[SC-02] …`), 코드 MR `feat-S15P21E103-<n>-004-…`, 돈 경로 리뷰어 2명 |

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 계약 정합(US1 차단) + 스케줄러 활성화 + 패키지 골격 + 계약 1:1 DTO + 공용 포맷

- [X] T001 **001 계약 정합 docs MR (US1 차단 — 먼저 머지)** — `specs/001-foundation/contracts/openapi.yaml`: ① `POST /api/rivals` `201` description에 "이미 등록된 상대면 상태 변경 없이 같은 응답(멱등)" + `409` description에서 "이미 등록됨" 삭제 ② **`Ranking.fx`를 `oneOf [FxRate, null]`**(성공값 전무 시 null → 화면 `환율 정보 없음`, stale은 null 아님) ③ `Ranking.me` description에 null 조건(신규 가입자 포함, 자가 복구 실패 시에만 null) ④(선택) `GET /api/ranking`·`GET /api/users/{userId}/portfolio`에 `'503': { $ref: '#/components/responses/Unavailable' }` → 머지 후 `cd frontend && pnpm gen:api`로 `frontend/src/api/schema.d.ts` 재생성 in `specs/001-foundation/contracts/openapi.yaml` (`contracts/README.md §2` — **②를 먼저 넣지 않으면 T022가 계약을 어긴 응답을 내리고 프런트 타입이 비널이라 `fx.rate`에서 깨진다**. `RankingContractTest`는 속성 이름만 비교해 못 잡는다. 001 스펙 오너 승인, 004 코드 MR과 분리. `arch/api.md §3` 동기화 포함)
- [X] T002 [P] `SchedulingConfig`(`@Configuration` + `@EnableScheduling`) in `backend/src/main/java/com/penguinmilk/backend/common/config/SchedulingConfig.java` — 001·003에 스케줄러가 없었다. `@Scheduled` 두 잡(T031·T055)의 전제. 테스트는 잡 메서드를 직접 호출하므로 비활성화 프로퍼티 불필요 (`data-model.md §1-8`)
- [X] T003 [P] `backend.scoring` 패키지 + `package-info.java` in `backend/src/main/java/com/penguinmilk/backend/scoring/package-info.java` — "채점 엔진 단일 모듈, Redis 접근 없음, 트리거와 분리"(SC-01, 헌법 VI). `ConstitutionArchTest`의 `com.penguinmilk.backend` 스코프 안
- [X] T004 [P] 랭킹 응답 DTO 레코드 — `RankingResponse{tab, updatedAt, fx, total, rivalCount, me, top, around}` · `RankingRowDto{rank, userId, nickname, totalAssetKrw, returnPct, checkRatePct, isRival, isMe}` · `PortfolioResponse{userId, nickname, rank, totalAssetKrw, returnPct, checkRatePct, cashRatioPct, holdings, isRival, isMe, scorecard, cutIn}` · `HoldingDto{company, weightPct, returnPct, valueKrw}` · `ScorecardDto{cumulativeReturnPct, checkRatePct, mddPct, contributions}` · `ContributionDto{company, pctPoints}` · `CutInDto{key}` · `RivalCountResponse{rivalCount}` in `backend/src/main/java/com/penguinmilk/backend/ranking/dto/` — 001 `openapi.yaml` `Ranking`·`RankingRow`·`Portfolio` 스키마와 **필드 이름 1:1**(`ContractDocs`가 최상위 속성 이름을 대조). `CompanyRef`는 003 `order.dto.CompanyRef` 재사용. **`HoldingDto`에 `qty`·`avgPriceLocal`·`avgFxRate`·`priceEffectKrw`·`fxEffectKrw` 필드를 두지 않는다**(FR-015)
- [X] T005 [P] 성적표 DTO — `MyOrder{orderId, executedAt, company, side, qty, priceLocal, saw, t1}` · `MyOrder.T1{status, closeLocal, returnPct}`(`pending()` 팩토리) · `MyOrdersPage{items, page, hasMore}` in `backend/src/main/java/com/penguinmilk/backend/scoring/dto/MyOrder.java` — 001 계약 `MyOrder` **그대로**(003 `MyOrderResponse`의 초과 필드 4개 없음, R-11). `Saw`는 003 `order.dto.Saw` 재사용
- [X] T006 [P] ★ 퍼센트 포맷을 공용 모듈로 — ① `features/trade/format.ts`의 `pct(value, digits=2)`(부호 있는 `+2.40%`)를 **`lib/format.ts`로 올리고** `formatSignedPct`로 이름을 맞춘다. `features/trade/format.ts`는 `export const pct = formatSignedPct`로 재수출해 003·`WalletCard` 호출부를 건드리지 않는다(같은 파일이 `won`·`rate`·`hhmmKst`를 이미 그렇게 재수출한다) ② 부호 없는 `formatPct(value)` → `"66.67%"` 추가 — 확인율·비중은 `+`가 붙으면 안 된다 in `frontend/src/lib/format.ts` · `frontend/src/features/trade/format.ts` (`frontend/AGENTS.md §5` "표시 숫자는 전부 `@/lib/format`을 지난다", `data-model.md §1-11`, analyze A1)
  - 003이 `pct`를 거래 화면 전용으로 두며 *"쓰는 곳이 늘면 그때 `lib`으로 올린다"*고 적어 두었다. `WalletCard`(003)가 이미 `@/features/trade/format`에서 끌어 쓰고 004가 세 번째라 지금이 그 시점이다

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 001·003 소유 리포지토리 쿼리 + `RankingBoard` 확장 + 스냅샷 엔티티 + 확인율 산식 + **ZSET 등재 원천**(가입 훅·`RankingRefresher`) — 여러 스토리가 공유하는 것을 한 번에 넣어 같은 파일 충돌을 없앤다

**⚠️ CRITICAL**: 이 페이즈 완료 전에는 어떤 스토리도 시작 불가. T010~T013·T018은 **★ 001 소유 파일 additive 변경** — 오너 리뷰. **T007·T008은 돈 경로 테스트 선행**(헌법 IX) — 구현보다 먼저 작성·FAIL 확인.

### Tests (테스트 선행) ⚠️

- [X] T007 [P] `CheckRateTest` — `CheckRate.of(sawSum, orderCount)`: 4건 합 10 → 62.5%, seed `penguin1` 3건 합 8 → 66.67%(소수 `0.6667`), 0건 → `null`, 1건 합 4 → 100%, 계약 `%` 변환(`toPct()` 62.5) in `backend/src/test/java/com/penguinmilk/backend/scoring/CheckRateTest.java` (FR-021, `quickstart.md` 검산식, R-04)
- [X] T008 [P] `RegistrationRankingIT` (Testcontainers) — **가입 직후 랭킹 등재**(analyze G1): 새 `google_sub`로 `POST /api/users/me/nickname` 확정 → 커밋 후 `rankingBoard.score(newUserId)`가 `Constants.SEED_KRW`와 같다 · 확정 트랜잭션이 롤백되면(중복 닉네임) ZSET에 유령 엔트리가 없다 · `RankingRefresher`가 예외를 던져도 가입은 성공한다(Redis 정지 흉내) in `backend/src/test/java/com/penguinmilk/backend/ranking/RegistrationRankingIT.java` (spec Edge Cases "신규 사용자 … 랭킹에 포함된다", SC-001, R-01)
- [X] T009 [P] `RankingContractTest` 골격 — 002 `CompanyContractTest`와 같은 방식: `ContractDocs.loadContract()` ↔ `/v3/api-docs`, 004 소유 5 operation(`GET /api/ranking`·`POST /api/rivals`·`DELETE /api/rivals/{userId}`·`GET /api/users/{userId}/portfolio`·`GET /api/users/me/orders`)에 `assertMatchesContract`. **구현 전에는 미구현을 경고**로만 남기고(001 T030 패턴), T069에서 전부 필수로 승격 in `backend/src/test/java/com/penguinmilk/backend/contract/RankingContractTest.java` (헌법 I, `contracts/README.md §3` — **`contract` 패키지에 둔다**: `ContractDocs`가 패키지 전용이라 `ranking`에서는 못 쓴다. 002 `CompanyContractTest`와 같은 자리)

### Implementation

- [X] T010 ★ `OrderRepository` 쿼리 추가 — `checkRateInputsAll()`(`select o.userId, count(o), sum(case when o.sawNews then 1 else 0 end + … sawFin …) from Order o group by o.userId`) · `checkRateInputs(userId)` · `tradedAmountByCompany(userId)`(`select o.companyId, o.side, sum(o.amountKrw) … group by o.companyId, o.side`) · `findByScoredAtIsNullOrderByExecutedAtAsc()` · `@Modifying` 네이티브 `scoreT1(id, close, ret)`(`update orders set scored_at = now(), score_close_local = :close, score_return = :ret where id = :id and scored_at is null`) · `findByUserIdAndSideAndExecutedAtAfter(userId, side, since)` in `backend/src/main/java/com/penguinmilk/backend/wallet/OrderRepository.java` (`data-model.md §1-2`, R-04·R-05·R-09·R-10 — `@Immutable` 유지, 네이티브 UPDATE로 우회)
- [X] T011 [P] ★ `UserRepository.findForUpdateById(Long id)` `@Lock(PESSIMISTIC_WRITE)` in `backend/src/main/java/com/penguinmilk/backend/user/UserRepository.java` (R-07 라이벌 20 상한 직렬화 — 003 `findForUpdateByUserIdAndKind` 패턴)
- [X] T012 [P] ★ `RivalRepository.findByUserId(Long userId)` in `backend/src/main/java/com/penguinmilk/backend/user/RivalRepository.java` (라이벌 탭·`isRival`)
- [X] T013 [P] ★ `CompanyRepository.findByMarket(String market)` in `backend/src/main/java/com/penguinmilk/backend/company/CompanyRepository.java` — 컷인 ⑦(전액 현금인데 시장 급등)이 그 시장 전 종목의 등락률 평균을 본다. 지금은 `findByIndustryAndMarketOrderByCode` 하나뿐이라 업종 6회 조회가 필요했다 (`data-model.md §1-9`, R-10, analyze I1)
- [X] T014 [P] ★ `RankingBoard` 확장 — `record Entry(long userId, long totalAssetKrw)` · `List<Entry> all()`(`ZREVRANGE 0 -1 WITHSCORES`) · `putAll(Map<Long, Long>)`(파이프라인 ZADD) · `Optional<Instant> updatedAt()` · `put`/`putAll` 직후 `SET ranking:updated_at <epochSeconds>`(`KEY_UPDATED_AT` 상수, TTL 없음) in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingBoard.java` (R-01·R-03, `contracts/internal.md §1` — Redis를 만지는 유일한 004 클래스, `ConstitutionArchTest` 허용 목록 그대로)
- [X] T015 [P] `RankingSnapshot` 엔티티(`ranking_snapshot` 매핑 — `id`·`userId`·`rank`·`totalAssetKrw`·`checkRate BigDecimal nullable`·`capturedAt`) + `RankingSnapshotRepository`(`findByCapturedAt(OffsetDateTime)` · `@Query select max(s.capturedAt)` `findMaxCapturedAt()` · `findByUserIdOrderByCapturedAtAsc(Long)` · 네이티브 `select pg_try_advisory_xact_lock(hashtext('ranking-snapshot'))` `tryLockSnapshotJob()`) in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingSnapshot.java` · `.../RankingSnapshotRepository.java` (`data-model.md §2`, R-06 — 테이블은 001이 만들어 둠, 스키마 변경 0)
- [X] T016 [P] `CheckRate` 순수 함수 — `static BigDecimal of(long sawSum, long orderCount)`(0건 → `null`, 소수 4자리 HALF_UP) + `static BigDecimal toPct(BigDecimal)` in `backend/src/main/java/com/penguinmilk/backend/scoring/CheckRate.java` (FR-021, T007 통과 대상)
- [X] T017 `RankingRefresher` — `refresh(userId)`: live 지갑 → `assetValuationService.valuate(walletId).totalAssetKrw` → `rankingBoard.put` · `refreshAll()`: `walletRepository.findByKind("live")` 전부 → `Map` → `rankingBoard.putAll` · `CustomError(QUOTE_UNAVAILABLE|FX_UNAVAILABLE)`는 **그 지갑만 건너뛰고 warn 로그, 이전 점수 유지**(틀린 점수보다 낡은 점수 — 007 `recompute_scores` 정책) · 어떤 예외도 호출자에게 전파하지 않음 in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingRefresher.java` (R-01, `data-model.md §3-1` — 점수를 계산하지 않는다, `valuate()`만. **가입·체결·매시·자가 복구 네 곳이 공유하므로 Foundational**, analyze G1)
- [X] T018 ★ `RegistrationService.confirmNickname()` — 커밋 후 `rankingRefresher.refresh(user.getId())`. `TransactionSynchronizationManager.registerSynchronization(...afterCommit)`(001 `WithdrawalService.sweepAgainAfterCommit`와 같은 패턴) — 롤백 시 유령 엔트리가 남지 않는다. 실패는 `RankingRefresher`가 흡수해 가입이 랭킹 때문에 실패하지 않는다 in `backend/src/main/java/com/penguinmilk/backend/user/RegistrationService.java` (spec Edge Cases·SC-001, `data-model.md §1-10`, T008 통과 대상 — **001 오너 리뷰**, analyze G1)

**Checkpoint**: 리포지토리 쿼리·ZSET 읽기/쓰기·스냅샷 매핑·확인율 산식·가입 등재 준비 완료 — 스토리 구현 시작 가능

---

## Phase 3: User Story 1 - 전체 랭킹에서 내 위치를 본다 (Priority: P1) 🎯 MVP

**Goal**: `GET /api/ranking` — ZSET 전량 + 닉네임·확인율 조인 → 자산↓·확인율↓·닉네임↑ 정렬 → 상위 10 + 내 순위 ±3 + 헤더(갱신 시각·기준환율). S8 화면.

**Independent Test**: `quickstart.md` 시나리오 1 — 사용자 100명 픽스처에서 47위로 조회 → `top` 1~10, `me.rank 47`, `around` 44~50, 확인율 30% 미만 흐림, 자산 원화만, 하단 면책, 비로그인 401, **신규 가입자도 자기 행이 보인다**.

### Tests for User Story 1 (테스트 선행) ⚠️

- [X] T019 [P] [US1] `RankingOrderingTest` — `RankingOrder.rank(entries)` 순수 함수: 동점 3명(확인율 80/`null`/80, 닉네임 `b`/`a`/`a2`) → `a2`·`b`·`a` 순, `null` 확인율 최후 · `slice(sorted, me)`: 내 순위 47 → `top` 1~10 + `around` 44~50 / 내 순위 12 → `around` 11~15(top 9·10 제외) / 내 순위 5 → `around []` / 사용자 3명 → `top` 3 + `around []` · `rank`는 동점이어도 1씩 증가 in `backend/src/test/java/com/penguinmilk/backend/ranking/RankingOrderingTest.java` (FR-001·002, R-02, `quickstart.md` 검산식)
- [X] T020 [P] [US1] `RankingControllerIT` (Testcontainers, `seed` 프로파일, MockMvc) — `penguin1`로 `GET /api/ranking` → 200, `tab: all`, `top` 3행(seed 3명), `around []`, `me.isMe true`, `me.checkRatePct 66.67`, `penguin2.checkRatePct null`, `updatedAt` 존재 · 사용자 100명 INSERT + `RankingBoard.putAll` 픽스처에서 47위 → `top` 10·`around` 7 · 비로그인 → 401 `UNAUTHENTICATED` · ZSET에 `users`에 없는 멤버(`"999"`) 넣고 조회 → 응답에 없고 ZREM됨 · 응답 JSON 문자열에 `"usd"`·`"priceLocal"` 부재(원화만) · **자가 복구**: 내 엔트리만 `ZREM` 후 조회 → `me` 채워지고 엔트리 복구(analyze G1) · **stale**: `fx_rate.as_of`를 3일 전으로 → `fx.stale true`, 순위·행 수 불변(spec Edge, analyze C2) · **갱신 지연**: `ranking:updated_at` 삭제 → `updatedAt`이 최신 스냅샷 `captured_at`으로 떨어지고 200 유지(spec Edge) in `backend/src/test/java/com/penguinmilk/backend/ranking/RankingControllerIT.java` (FR-001, FR-002, FR-003, FR-004, FR-005, SC-001, SC-004)

### Implementation for User Story 1

- [X] T021 [US1] `RankingOrder` 순수 함수 — `record Ranked(int rank, long userId, String nickname, long totalAssetKrw, BigDecimal checkRate)` · `static List<Ranked> rank(List<Row>)`(정렬: `totalAssetKrw DESC, checkRate DESC NULLS LAST, nickname ASC` → 1부터) · `static Slice slice(List<Ranked>, Long meUserId)`(`TOP_N = 10`, `AROUND = 3` 상수; `around = max(N+1, me−3)…me+3`, 내가 top이면 `[]`) in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingOrder.java` (R-02, T019 통과 대상)
- [X] T022 [US1] `RankingService.board(viewerUserId)` — `rankingBoard.all()` → `userRepository.findAllById`(없는 멤버는 건너뛰고 `rankingBoard.remove`) → `orderRepository.checkRateInputsAll()` → `CheckRate.of` → `RankingOrder.rank/slice` → `RankingResponse`(`returnPct = (총자산 − Constants.SEED_KRW) ÷ SEED × 100`, `fx = fxGate.getUsdKrwRate()` — `FxUnavailableException`만 이 한 곳에서 잡아 `null`, `updatedAt = rankingBoard.updatedAt()` 없으면 `snapshotRepository.findMaxCapturedAt()`) · **`me` 자가 복구**: 정렬 목록에 viewer가 없으면 `rankingRefresher.refresh(viewer)` **1회** 후 `all()` 재조회, 그래도 없으면 `me = null`로 두고 목록은 정상 응답(analyze G1·U2) · `rankOf(userId)` · `tab`은 이 단계에서 `all`만(라이벌은 T039) in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java` (FR-001~004, R-01·R-02·R-03, `contracts/README.md §2 ②③`)
- [X] T023 [US1] `RankingController` `GET /api/ranking` — `@RequestParam(defaultValue = "all") tab`(`all|rivals` 외 400 `VALIDATION`), `@AuthenticationPrincipal PenguinPrincipal` → `rankingService.board(...)`. 서비스만 주입(헌법 VI) in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingController.java`
- [X] T024 [P] [US1] 프론트 훅 `useRanking(tab, enabled)` — `useQuery({ queryKey: qk.ranking(tab), queryFn: () => api.get<Ranking>("/api/ranking?tab=…"), enabled, refetchInterval: 30_000 })`, 타입은 `paths["/api/ranking"]["get"]["responses"]["200"]…` in `frontend/src/lib/ranking.ts` (R-13, `frontend/AGENTS.md §4` — 화면은 fetch하지 않는다, 키는 `qk`에서만)
- [X] T025 [P] [US1] `RankingHeader` — 제목 `랭킹` + 우측 `갱신 {formatHhmm(updatedAt)}` + **`<FxRateLabel />` 한 줄**(001 컴포넌트가 props 없이 `useFx()`로 읽고 `환율 정보 없음`·`⚠ StaleFxBadge`를 스스로 처리한다 — **004가 `Ranking.fx`로 같은 줄을 다시 그리지 않는다**, analyze D1·research R-13) + 라이벌 탭용 `라이벌 N명` 슬롯(US3) in `frontend/src/features/ranking/RankingHeader.tsx` (FR-004, 001 T055 "004 화면 배치")
- [X] T026 [P] [US1] `RankingTable` + `RankingRow` — 열: 순위(1~3위 `font-display text-xl` accent)·닉네임(`Link` → `/portfolio/{userId}`)·총 평가자산(`num`, `formatKrw`, 원화만)·수익률(`formatSignedPct`, emerald/pink)·확인율(`checkRatePct === null → —`, 아니면 `formatPct`, `< 30 → text-ink-faint`)·`RivalButton` 슬롯(US3, `isMe`면 없음) · 내 행 `bg-neon-blue/10 border-l-2 border-neon-blue` · `top` 뒤 `around[0].rank > 11`이면 `···` 행 · 빈 상태 슬롯 in `frontend/src/features/ranking/RankingTable.tsx` · `frontend/src/features/ranking/RankingRow.tsx` (`spec/screens.md S8` 표, `frontend/AGENTS.md §1·§2·§5` — 포맷 함수는 T006)
- [X] T027 [US1] `app/ranking/page.tsx` 스텁 교체 — `"use client"`, `useAuth()` → `nicknameConfirmed`일 때만 `useRanking(tab, true)`; 비로그인이면 `window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT))`(001 `LoginDialog` 구독, 003 `OrderPanel` 방식) + 안내 문구; `AreaState`(스켈레톤·`RetryCard`) → `RankingHeader` → 탭 `전체/라이벌`(`useState`, 라이벌 동작은 T042) → `RankingTable` → 하단 `RankingDisclaimer`(001) in `frontend/src/app/ranking/page.tsx` (FR-004·005, 001 FR-014, R-13)
- [X] T028 [P] [US1] `RankingTable.test.tsx`(vitest + testing-library) — 확인율 18 행이 `text-ink-faint`, `null` → `—`, `around` 있으면 `···` 1개, 내 행 `aria-current`/하이라이트 클래스, 비로그인 렌더에서 `/api/ranking` 호출 0(가드 회귀 — 001 `Header.test.tsx` 방식 "일어난 일을 단언") in `frontend/src/features/ranking/__tests__/RankingTable.test.tsx` (`frontend/AGENTS.md §9`)

**Checkpoint**: 로그인 사용자가 `/ranking`에서 전체 순위·내 위치·확인율·갱신 시각·환율을 본다. 갓 가입한 사람도 자기 행이 보인다. 라이벌 탭은 비어 있음(US3).

---

## Phase 4: User Story 2 - 랭킹은 살아 있고, 지갑과 같은 숫자다 (Priority: P1) — **NF-01 머지 게이트**

**Goal**: 체결 직후 내 점수 갱신 + 매시·마감 전체 재계산·스냅샷 + Redis 소실 시 스냅샷 복원. 랭킹 = 지갑 = 포트폴리오 총 평가자산 원 단위 일치.

**Independent Test**: `quickstart.md` 시나리오 2 — 환율·현재가 고정 후 네 값 일치, 현재가 변경 → 보유자만 변동, 환율 변경 → 전체, 체결 직후 ZSET == 지갑, `DEL ranking:live` → 스냅샷 복원, 스냅샷 잡 2회 → 두 번째 0행.

### Tests for User Story 2 (테스트 선행) ⚠️

- [X] T029 [P] [US2] **`RankingConsistencyIT`** (Testcontainers, `seed`) — ① `fx_rate` 1,400 고정·캐시 삭제 → `RankingRefresher.refreshAll()` → `penguin1`의 `GET /api/wallet`.totalAssetKrw == `GET /api/ranking`.me.totalAssetKrw == `GET /api/users/me/portfolio`.totalAssetKrw == `rankingBoard.score(penguin1)` **원 단위** ② Redis `price:US:NVDA` 변경 → `refreshAll()` → `penguin1` 변동, `penguin2`·`penguin3` 불변 ③ `fx_rate` 1,500 → `penguin1`만 변동, 다시 네 값 일치 ④ `penguin1` 삼성전자 1주 매수(`OrderService.place`) → 커밋 후 `rankingBoard.score == GET /api/wallet` (위탁수수료만큼 감소) — 001 `Nf01FxConsistencyIT`와 같은 `fx_rate` 스냅샷·복구 패턴 in `backend/src/test/java/com/penguinmilk/backend/ranking/RankingConsistencyIT.java` (**FR-008 · NF-01 · SC-002 — 실패 시 머지 금지**, 헌법 IX, R-01·R-14)
- [X] T030 [P] [US2] `RankingSnapshotJobIT` — `job.run()` → `ranking_snapshot`에 live 지갑 수만큼 행, 전부 같은 `captured_at`, `penguin1.check_rate = 0.6667`, `penguin2.check_rate IS NULL`, `rank`는 `RankingOrder` 결과 · 같은 트랜잭션에서 락 선점 후 `run()` → 행 추가 0 · `DEL ranking:live` → `GET /api/ranking` → seed 스냅샷 목대로 1위 `penguin1` 10,250,000 · 2위 `penguin3` 10,150,000 · 3위 `penguin2` 10,000,000, `updatedAt == 스냅샷 captured_at` → `run()` 후 실제 값으로 최신화 · `price:*` 전부 삭제된 상태에서도 복원 성공(재계산 불가 상황) in `backend/src/test/java/com/penguinmilk/backend/ranking/RankingSnapshotJobIT.java` (FR-009, SC-008, R-06)

### Implementation for User Story 2

- [X] T031 [US2] `RankingSnapshotJob` — `@Scheduled(cron = "0 0 * * * *")` + `@Scheduled(cron = "0 31 15 * * MON-FRI", zone = "Asia/Seoul")` + `@Scheduled(cron = "0 1 16 * * MON-FRI", zone = "America/New_York")` 모두 `run()` → `@Transactional`: `snapshotRepository.tryLockSnapshotJob()` false면 debug 로그 후 종료 → `rankingRefresher.refreshAll()` → `rankingService.rankAll()`(전체 `Ranked` + 확인율) → 같은 `capturedAt = OffsetDateTime.now(clock)`으로 `saveAll` in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingSnapshotJob.java` (FR-009, R-06, `contracts/internal.md §2` — blue/green 중복은 락으로)
- [X] T032 [US2] `RankingService` 복원 + `rankAll()` — `board()`/`rankOf()` 진입 시 `rankingBoard.size() == 0 && userRepository.count() > 0`이면 `restoreFromLatestSnapshot()`: `findMaxCapturedAt` → `findByCapturedAt` → `putAll(userId → totalAssetKrw)` 후 계속 · `rankAll()`은 T031·US4가 공유 in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java` (FR-009 복원 — T022 같은 파일, 순차)
- [X] T033 [US2] ★ `OrderService.place()` — 커밋 후 `orderPlacedProducer.publish(...)` 옆에 `rankingRefresher.refresh(principal.userId())` **1줄**(생성자 주입 추가). 실패는 `RankingRefresher`가 흡수해 체결·응답 무영향 in `backend/src/main/java/com/penguinmilk/backend/order/OrderService.java` (R-01, `data-model.md §1-5` — 003 오너 리뷰)
  - ⚠️ **평가 함수를 재사용하지 않는다**(analyze 2차 U1·U2). 컷인 ⑧ 판정이 같은 요청에서 `valuate()`를 이미 부르지만, 그 값은 `holdingWeightPct` 안에 갇혀 있고 **전량 매도면 그 경로 자체가 건너뛴다** — 포지션이 닫혀 순위가 가장 크게 움직이는 경우다. 값을 빼내려면 003 돈 경로 메서드의 구조를 바꿔야 하는데, 지갑 하나 평가는 Redis 몇 번이라 2초 예산에 무의미하다. 아끼는 값보다 결합이 비싸다

**Checkpoint**: `RankingConsistencyIT` 초록 = NF-01 성립. 체결하면 내 순위가 즉시 맞고, 매시 전체가 따라잡고, Redis가 비어도 스냅샷으로 살아난다. `data` 프로파일에서는 007 스트림이 5초마다 같은 값을 쓴다.

---

## Phase 5: User Story 3 - 라이벌만 모아 좁은 판에서 겨룬다 (Priority: P2)

**Goal**: `POST/DELETE /api/rivals` 단방향 등록·해제(최대 20, 자기 자신 불가, 재등록 멱등) + `?tab=rivals`는 나 + 라이벌만으로 재순위 + S8 라이벌 탭·`+ 라이벌` 버튼.

**Independent Test**: `quickstart.md` 시나리오 3 — 3명 등록 → 라이벌 탭 4행 → 1명 해제 → 3행, 21번째 409, 자기 자신 409, 0명 빈 상태 문구, 라이벌 탈퇴 시 소멸.

### Tests for User Story 3 (테스트 선행) ⚠️

- [X] T034 [P] [US3] `RivalButton.test.tsx`(vitest + testing-library) — `isRival false` → `+ 라이벌` 렌더·클릭 시 `POST /api/rivals` 1회(경로·바디 단언), `isRival true` → `✓ 라이벌`·클릭 시 `DELETE /api/rivals/{id}`, `isMe true` → **아무것도 렌더하지 않음**, 409 응답 시 서버 `message`가 버튼 아래 텍스트로 노출되고 toast·alert 호출 0 in `frontend/src/features/ranking/__tests__/RivalButton.test.tsx` (FR-010·011, `frontend/AGENTS.md §3·§9` — 렌더가 아니라 일어난 일을 단언)
- [X] T035 [P] [US3] `RivalServiceIT` (Testcontainers) — `add(me, target)` 201 `rivalCount 1` · 재등록 201 `rivalCount 1`(멱등, 행 1개) · `add(me, me)` → `CustomError(RIVAL_SELF)` · 대상 없음 → `NOT_FOUND` · 사용자 25명 픽스처: 20명 등록 후 21번째 → `RIVAL_LIMIT` · **동시성**: 19명 상태에서 스레드 2개가 서로 다른 대상을 동시에 `add` → 성공 정확히 1건(`findForUpdateById` 직렬화) · `remove` 204 → 없으면 `NOT_FOUND` · `penguin2`→`penguin3` 등록 후 `WithdrawalService.withdraw(penguin3)` → `countByUserId(penguin2) == 0` in `backend/src/test/java/com/penguinmilk/backend/ranking/RivalServiceIT.java` (FR-010·011, SC-006, R-07)
- [X] T036 [P] [US3] `RankingControllerIT` 라이벌 탭 케이스 추가 — `penguin1`이 `penguin2`·`penguin3` 등록 후 `?tab=rivals` → `tab: rivals`, `total 3`, `rivalCount 2`, `top` 3행 순위 1~3 재계산(전체 순위와 다를 수 있음), `me` 포함, `top[].isRival`(나 제외 true) · `penguin3`(라이벌 0) `?tab=rivals` → `total 1`, `rivalCount 0`, `top` = 내 행만 · `?tab=foo` → 400 · `all` 탭 행의 `isRival`이 viewer 기준 in `backend/src/test/java/com/penguinmilk/backend/ranking/RankingControllerIT.java` (FR-012, T020 같은 파일 — T020 후)

### Implementation for User Story 3

- [X] T037 [US3] `RivalService` — `@Transactional add(me, target)`: `me == target` → `RIVAL_SELF` → `userRepository.existsById(target)` 아니면 `NOT_FOUND` → `userRepository.findForUpdateById(me)` 잠금 → `rivalRepository.existsById(new RivalId(me, target))`면 현재 `countByUserId` 반환(멱등) → `countByUserId(me) >= Constants.RIVAL_MAX` → `RIVAL_LIMIT` → `save(new Rival(me, target))` → `countByUserId` · `@Transactional remove(me, target)`: `existsById` 아니면 `NOT_FOUND`, `deleteById` · `Set<Long> rivalIdsOf(me)` in `backend/src/main/java/com/penguinmilk/backend/ranking/RivalService.java` (FR-010·011·013, R-07, `data-model.md §3-4` — 알림·동의 코드 없음)
- [X] T038 [US3] `RivalController` — `POST /api/rivals` `@Valid {userId @NotNull}` → `201 RivalCountResponse` · `DELETE /api/rivals/{userId}` → `204` in `backend/src/main/java/com/penguinmilk/backend/ranking/RivalController.java` (`contracts/README.md §1`)
- [X] T039 [US3] `RankingService` 라이벌 탭 — `board(viewer, tab)`: `tab == rivals`면 `rivalService.rivalIdsOf(viewer)`로 전체 `Ranked` 목록을 `나 + 라이벌`로 필터 → `RankingOrder.rank`로 1부터 재부여 → `slice` · `rivalCount` · 모든 행 `isRival = rivalIds.contains(userId)`, `isMe` in `backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java` (FR-012, R-02 — 별도 ZSET·점수 없음. T032 후 순차)
- [X] T040 [P] [US3] 프론트 훅 `useRivalMutation()` — `useMutation`(`api.post("/api/rivals", {userId})` / `api.delete("/api/rivals/{userId}")`) → `onSuccess`: `queryClient.invalidateQueries({queryKey: ["ranking"]})` + `qk.portfolio(userId)` · `error`는 `ApiError` 그대로 반환(`message` 표시용) in `frontend/src/lib/ranking.ts` (T024 같은 파일 — 순차)
- [X] T041 [P] [US3] `RivalButton` — `isRival`이면 `✓ 라이벌`(클릭 → DELETE), 아니면 `+ 라이벌`(클릭 → POST), `isPending` 비활성, `isMe`면 렌더하지 않음, 실패 시 버튼 아래 `text-xs text-neon-pink`로 서버 `message`(`라이벌은 20명까지 등록할 수 있습니다`) — **toast 금지** · `aria-pressed` in `frontend/src/features/ranking/RivalButton.tsx` (FR-010·011, `frontend/AGENTS.md §3·§6`, T034 통과 대상)
- [X] T042 [US3] `app/ranking/page.tsx` + `RankingTable` 라이벌 탭 조립 — 탭 `라이벌` 선택 시 `useRanking("rivals")`, 헤더 `라이벌 {rivalCount}명`, `rivalCount === 0`이면 표 대신 `라이벌을 추가하면 그 사람들과만 겨루는 순위를 볼 수 있어요`, 행마다 `RivalButton`(내 행 제외) in `frontend/src/app/ranking/page.tsx` · `frontend/src/features/ranking/RankingTable.tsx` (FR-012, `spec/screens.md S8` — T027·T026 후 순차)

**Checkpoint**: 라이벌 등록·해제·탭이 동작하고 21번째는 거부된다. 전체 랭킹 점수를 그대로 쓰며 별도 자료가 없다.

---

## Phase 6: User Story 4 - 다른 사람의 포트폴리오를 본다 (Priority: P2)

**Goal**: `GET /api/users/{userId|me}/portfolio` — `AssetValuationService` 결과를 **깎아서**(수량·평단·손익 분해 없음) 닉네임·순위·총자산·수익률·확인율·보유 비중·현금 비중·`+ 라이벌`. S9 화면. 성적표·컷인은 US5.

**Independent Test**: `quickstart.md` 시나리오 4 — 타인 열람 항목 확인 + 비노출 키 부재, 현금 100% 케이스, 404·401, `me` 별칭.

### Tests for User Story 4 (테스트 선행) ⚠️

- [X] T043 [P] [US4] `PortfolioPiiTest` (MockMvc) — `penguin2`가 `GET /api/users/{penguin1}/portfolio` → 응답 **JSON 문자열**에 `"qty"`·`"avgPriceLocal"`·`"avgFxRate"`·`"priceEffectKrw"`·`"fxEffectKrw"`·`"executedAt"`·`"googleSub"`·`"email"`·`"picture"` 부재, `"scorecard":null`·`"cutIn":null` · `HoldingDto` 레코드 컴포넌트 이름 집합 == `{company, weightPct, returnPct, valueKrw}`(리플렉션) in `backend/src/test/java/com/penguinmilk/backend/ranking/PortfolioPiiTest.java` (FR-015, SC-005, 헌법 VII, R-08)
- [X] T044 [P] [US4] `PortfolioControllerIT` (Testcontainers, `seed`) — `penguin2` → `penguin1`: `nickname penguin1`, `rank`(RankingService와 일치), `totalAssetKrw == GET /api/wallet(penguin1)`, `checkRatePct 66.67`, `holdings` 2건(`company.industry` 있음, `weightPct` 합 + `cashRatioPct` ≈ 100), `isMe false`, `isRival`(등록 여부 반영) · `penguin2` 자기 자신(`/api/users/me/portfolio` 및 `/api/users/{id}`) → `holdings []`, `cashRatioPct 100`, `isMe true` · 존재하지 않는 id → 404 · 비로그인 → 401 · `me`가 아닌 타인 경로로 자기 id → `isMe true` in `backend/src/test/java/com/penguinmilk/backend/ranking/PortfolioControllerIT.java` (FR-014·015, R-08)

### Implementation for User Story 4

- [X] T045 [US4] `PortfolioService.view(viewerUserId, targetUserId)` — `userRepository.findById(target)` 없으면 `NOT_FOUND` → `walletRepository.findByUserIdAndKind(target, "live")` → `assetValuationService.valuate(walletId)` → `holdings = positions.map(p → HoldingDto(p.company(), p.weightPct(), p.pnlPct(), p.valueKrw()))` · `rank = rankingService.rankOf(target)` · `returnPct = (totalAssetKrw − SEED_KRW) ÷ SEED × 100` · `checkRatePct = CheckRate.toPct(CheckRate.of(orderRepository.checkRateInputs(target)))` · `cashRatioPct = valuation.cashRatioPct()` · `isMe`, `isRival = rivalService.rivalIdsOf(viewer).contains(target)` · `scorecard = null`, `cutIn = null`(US5 T059가 채움) in `backend/src/main/java/com/penguinmilk/backend/ranking/PortfolioService.java` (FR-014·015, R-08, `data-model.md §4`)
- [X] T046 [US4] `PortfolioController` `GET /api/users/{userId}/portfolio` — 경로 변수 `"me"`면 `principal.userId()`, 아니면 `Long.parseLong`(실패 400 `VALIDATION`) → `portfolioService.view(...)` in `backend/src/main/java/com/penguinmilk/backend/ranking/PortfolioController.java` (`contracts/README.md §1` `UserIdOrMe`)
- [X] T047 [P] [US4] 프론트 훅 `usePortfolio(userIdOrMe, enabled)` — `qk.portfolio(id)`(`me`는 `useAuth().user.id`로 치환해 키 통일), `api.get<Portfolio>("/api/users/{id}/portfolio")` in `frontend/src/lib/ranking.ts` (T040 후 순차)
- [X] T048 [P] [US4] `HoldingsList` — 헤더 `보유 종목`, 행: 종목명·업종 배지·`비중 {formatPct(weightPct)}`·수익률(`formatSignedPct`, 부호 색)·`formatKrw(valueKrw)`(`num`), 마지막 행 `현금 · 비중 {formatPct(cashRatioPct)}`, `holdings.length === 0`이면 현금 한 줄만 · **수량·평단 열 없음**(S10 지갑과 다른 점) in `frontend/src/features/ranking/HoldingsList.tsx` (`spec/screens.md S9`, FR-015)
  - 003 `features/wallet/WalletCard.tsx`(S10)가 같은 모양의 보유 목록을 이미 그린다. **행 구성·손익 색 규칙을 그쪽에 맞추고**, 거기 있는 `INDUSTRY_LABEL` 표는 *"쓰는 곳이 늘면 `lib`으로 올린다"*는 자체 주석대로 004가 두 번째 소비자이므로 `frontend/src/lib/industry.ts`로 올려 양쪽이 함께 쓴다(★ 003 파일 import 한 줄 변경)
- [X] T049 [US4] `app/portfolio/[userId]/page.tsx` — `"use client"`, `useAuth()` 가드(비로그인 → `AUTH_REQUIRED_EVENT`), `usePortfolio(params.userId)`, `AreaState`(스켈레톤·`RetryCard`·404는 `찾을 수 없는 사용자입니다`) → `[← 랭킹으로]`(`/ranking`) → 헤더 `닉네임 · {rank}위` + `RivalButton`(`isMe`면 없음) → `총 평가자산 {formatKrw} · {formatSignedPct(returnPct)} · 확인율 {checkRatePct ?? —}` → `HoldingsList` → 본인 섹션 슬롯(US5 T064) in `frontend/src/app/portfolio/[userId]/page.tsx` (FR-014, R-13, `spec/screens.md S9`)

**Checkpoint**: 랭킹 닉네임 클릭 → 포트폴리오. 타인 응답에 비노출 키 0건. 총 평가자산은 지갑·랭킹과 같은 함수의 값.

---

## Phase 7: User Story 5 - 과정을 채점받는다 (Priority: P2)

**Goal**: `ScoringEngine` T+1 일괄 채점(10분 폴링 트리거) + `GET /api/users/me/orders`(확인 체크리스트·T+1 성과) + 내 포트폴리오 `scorecard`(누적 수익률·확인율·MDD·기여도)·컷인 ③⑤⑥⑦ + S9 본인 섹션.

**Independent Test**: `quickstart.md` 시나리오 5 — 확인율 62.5%·66.67% 검산, 매수/매도 T+1 산식, 공휴일 → 다음 거래일, US 캘린더, 종가 없음 → 대기, MDD 6.67%/하루 0, 기여도 = 매도−매수+평가액.

### Tests for User Story 5 (테스트 선행) ⚠️

- [X] T050 [P] [US5] `ScoringEngineTest`(순수) + `ScoringEngineIT`(Testcontainers, `seed` 캘린더) — 순수: `ScoringEngine.t1Return("buy", 71000, 72420) == 0.020000`, `t1Return("sell", 73500, 72420) == 0.014694`(6자리 HALF_UP), `nextTradingDay("KR", 2026-09-23) == 2026-09-28`(추석 9-24·25), `marketDate("US", 2026-09-08T23:00+09:00) == 2026-09-08`(ET) · IT: `penguin1` 미채점 3건 중 T+1 `daily_price` 행이 있는 것만 `scored_at`·`score_close_local`·`score_return` 채워짐, 없는 것은 NULL 유지 → 행 INSERT 후 재실행 시 채점 · 두 번 연속 `scoreT1()` → 값 불변(멱등) · `MyOrder.t1.status` `pending`→`scored`, `returnPct` 2.0 in `backend/src/test/java/com/penguinmilk/backend/scoring/ScoringEngineTest.java` · `backend/src/test/java/com/penguinmilk/backend/scoring/ScoringEngineIT.java` (FR-019, Edge "종가 없음"·"공휴일", R-05)
- [X] T051 [P] [US5] `ScorecardTest`(순수) — `cumulativeReturnPct(10_240_000, 10_000_000) == 2.40` · `mddPct` 일별 시계열 10.0M·10.5M·9.8M·10.2M → 6.67 / 표본 1일 → 0 / 같은 날 여러 스냅샷은 KST 마지막 값만 사용 / 단조 증가 → 0 · `contributions`: 삼성전자 매수 1,420,000·매도 367,500·현재 평가액 V → `(367_500 − 1_420_000 + V) ÷ 10_000_000 × 100`, 매도 후 보유 0인 종목도 포함(실현만), 같은 종목 여러 건 합산 in `backend/src/test/java/com/penguinmilk/backend/scoring/ScorecardTest.java` (FR-022, R-09, `quickstart.md` 검산식)
- [X] T052 [P] [US5] `MyOrdersControllerIT` — `penguin1` `GET /api/users/me/orders` → `items` 3건 최신순, `saw{news,chart,volume,fin}` seed 값, `t1.status pending`·`closeLocal null`·`returnPct null`, `page 0`, `hasMore false` · `ScoringEngine.scoreT1()` 후 → `scored`·`returnPct` 숫자 · 주문 25건 픽스처 → `page=0` 20건 `hasMore true`, `page=1` 5건 `hasMore false` · 응답 최상위 항목 키 == 계약 `MyOrder`(초과 필드 없음) · 비로그인 401 · `penguin2`는 `items []` in `backend/src/test/java/com/penguinmilk/backend/scoring/MyOrdersControllerIT.java` (FR-019·020, R-11)
- [X] T053 [P] [US5] `PortfolioControllerIT` 성적표·컷인 케이스 추가 — `penguin1` `me` → `scorecard.cumulativeReturnPct == (totalAssetKrw − 10,000,000)/10,000,000×100`, `scorecard.checkRatePct 66.67`, `scorecard.mddPct`(스냅샷 행 INSERT 후 검산), `contributions` 2종목 · 타인 열람 `scorecard null` · 컷인: 현금·시세 조정으로 누적 +20% → `cutIn.key genius`, −20% → `hodl`, `penguin2`(보유 0) + KR 전 종목 `price:*` `changePct` +3% → `watching`, 7일 내 매도가 대비 +10% 종목 → `sold_too_early`(③ 우선), 조건 없음 → `null`, `price:*` 삭제(조회 실패) → `cutIn null`·200 in `backend/src/test/java/com/penguinmilk/backend/ranking/PortfolioControllerIT.java` (FR-016·022, R-09·R-10 — T044 같은 파일, 순차)

### Implementation for User Story 5

- [X] T054 [P] [US5] `ScoringEngine` — `static BigDecimal t1Return(String side, BigDecimal price, BigDecimal close)`(6자리 HALF_UP, 매도 부호 반대) · `LocalDate marketDate(String market, OffsetDateTime executedAt)`(KR `Asia/Seoul`·US `America/New_York` — `MarketHours`와 같은 매핑, 주석으로 참조) · `Optional<LocalDate> nextTradingDay(market, execDate)`(`marketCalendarRepository.findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(market, execDate.plusDays(1))`) · `@Transactional int scoreT1()`: `orderRepository.findByScoredAtIsNullOrderByExecutedAtAsc()` → 주문마다 `company`·`market` → T+1 → `dailyPriceRepository.findById(new DailyPriceId(companyId, t1))` 있으면 `orderRepository.scoreT1(id, close, t1Return(...))`, 없으면 건너뜀 → 채점 건수 반환·info 로그 in `backend/src/main/java/com/penguinmilk/backend/scoring/ScoringEngine.java` (FR-018·019, R-05, `data-model.md §3-3` — Redis·트리거 의존 없음)
- [X] T055 [P] [US5] `T1ScoringTrigger` — `@Scheduled(fixedDelayString = "${penguin.scoring.interval:PT10M}")` → `scoringEngine.scoreT1()`, 예외는 error 로그(다음 폴링에서 재시도) in `backend/src/main/java/com/penguinmilk/backend/scoring/T1ScoringTrigger.java` (SC-01 트리거 분리, `contracts/internal.md §2`)
- [X] T056 [P] [US5] `Scorecard` 순수 함수 — `record Point(OffsetDateTime at, long value)` · `static BigDecimal cumulativeReturnPct(long totalAssetKrw, long seedKrw)` · `static BigDecimal mddPct(List<Point>)`(KST 날짜별 마지막 값으로 접기 → `max((peak − v) / peak)`, 표본 ≤ 1 → 0) · `static List<Contribution> contributions(Map<Long, long[]> tradedByCompany /*[buySum, sellSum]*/, Map<Long, Long> valueByCompany, long seedKrw)`(`(sell − buy + value) ÷ seed × 100`, 2자리 HALF_UP) in `backend/src/main/java/com/penguinmilk/backend/scoring/Scorecard.java` (FR-022, R-09, T051 통과 대상)
- [X] T057 [US5] `MyOrdersService` + `MyOrdersController` — `GET /api/users/me/orders?page=`(`@Min(0)`, 기본 0): `orderRepository.findByUserIdOrderByExecutedAtDesc(userId, PageRequest.of(page, 21))` → `hasMore = size > 20` → 20건 → `companyRepository.findAllById` → `MyOrder(orderId, executedAt, CompanyRef.of, side, qty, priceLocal, Saw.of(o), o.scoredAt == null ? T1.pending() : new T1("scored", scoreCloseLocal, scoreReturn×100))` in `backend/src/main/java/com/penguinmilk/backend/scoring/MyOrdersService.java` · `backend/src/main/java/com/penguinmilk/backend/scoring/MyOrdersController.java` (FR-019·020, R-11 — 본인만, 컨트롤러는 서비스만 주입)
- [X] T058 [US5] ★ `order/dto/MyOrderResponse.java` **삭제** — 003이 만들었으나 참조처 0(`git grep`으로 확인됨)·계약 불일치(003 tasks T056 보류분). `Order`에 `getScoredAt()`·`getScoreCloseLocal()`·`getScoreReturn()` 게터가 없으므로 ★ `backend/src/main/java/com/penguinmilk/backend/wallet/Order.java`에 additive 추가 in `backend/src/main/java/com/penguinmilk/backend/order/dto/MyOrderResponse.java` (R-11 — 003·001 오너 승인)
- [X] T059 [US5] `PortfolioService` 본인 성적표 + 컷인 ③⑤⑥⑦ — `isMe`일 때만: `scorecard = ScorecardDto(Scorecard.cumulativeReturnPct(...), checkRatePct, Scorecard.mddPct(snapshotRepository.findByUserIdOrderByCapturedAtAsc(me) → Point), Scorecard.contributions(orderRepository.tradedAmountByCompany(me), positions.valueKrw by companyId, SEED_KRW))` · `cutIn`: `try { ③ orderRepository.findByUserIdAndSideAndExecutedAtAfter(me, "sell", now−7d) 중 quoteService.getQuote(company).price ≥ priceLocal×1.10 → SOLD_TOO_EARLY; ⑤ cumulative ≥ 20 → GENIUS; ⑥ ≤ −20 → HODL; ⑦ positions 비어 있고 (마지막 체결 시장 또는 KR) **`companyRepository.findByMarket`**(T013) 전부 `quoteService.getQuote.changePct` 평균 ≥ 3 → WATCHING } catch (RuntimeException) → null` — 임계값은 003 `CutInRule`의 값을 상수로 참조(숫자 재기재 금지, 필요 시 ★ `CutInRule`에 `public static final` 노출) in `backend/src/main/java/com/penguinmilk/backend/ranking/PortfolioService.java` (FR-016·022, R-09·R-10, `contracts/internal.md §4` — T045 후 순차)
- [X] T060 [P] [US5] 프론트 훅 `useMyOrders(page)` — `queryKey: [...qk.orders, page]`(`invalidateAfterTrade`의 `qk.orders` 접두 무효화가 그대로 먹음), `api.get("/api/users/me/orders?page=…")`, `enabled: nicknameConfirmed` in `frontend/src/lib/ranking.ts` (T047 후 순차)
- [X] T061 [P] [US5] `Scorecard` 컴포넌트 — `누적 성적표` 헤더, 4칸: 누적 수익률(`formatSignedPct`, 부호 색)·확인율(`formatPct`, `—` 처리)·MDD(`−{formatPct(mddPct)}`)·종목별 기여도 표(`{name} {formatSignedPct(pctPoints)}p`, 내림차순) + 각주 `기여도 합과 총 손익은 매매 비용만큼 다릅니다`(`text-xs text-ink-faint`) in `frontend/src/features/ranking/Scorecard.tsx` (FR-022, `spec.md` Assumptions "내 포폴 하단")
- [X] T062 [P] [US5] `MyOrdersList` — 행: 날짜·종목·`매수/매도 {qty}주 @ {priceLocal}`·`확인한 정보 뉴스 ✓ 차트 ✓ 거래량 ✓ 재무 ✗`(`saw` 4항목, ✓/✗은 lucide `Check`/`X` + `sr-only` 텍스트)·T+1 `{formatSignedPct(returnPct)}`(부호 색) 또는 `채점 대기`(`text-ink-dim`) · `hasMore`면 `더 보기` 버튼(`page+1` 누적) in `frontend/src/features/ranking/MyOrdersList.tsx` (FR-020, `frontend/AGENTS.md §6` 아이콘 규칙)
- [X] T063 [P] [US5] ★ `useCutInOnce(cutInKey)` — `features/trade/CutInLayer.tsx`에 추가: `localStorage["cutin:{key}:{KST yyyy-MM-dd}"]` 존재 시 `false`, 없으면 기록 후 `true`; 같은 `key`의 다른 날짜 키는 지움; `localStorage` 접근은 try/catch(차단 시 항상 `true`) · 기존 `dismissedKey` 상태 옆에서 렌더 여부를 함께 결정한다 → 003 `TradeResultDialog`(①②④⑧)도 자동으로 하루 1회 in `frontend/src/features/trade/CutInLayer.tsx` (R-10, `contracts/internal.md §3` — 003 tasks T064 ⚠ "저장 위치 미정" 해소, 003 오너 리뷰)
- [X] T064 [US5] `app/portfolio/[userId]/page.tsx` 본인 섹션 조립 — `isMe && scorecard`면 `HoldingsList` 아래 `Scorecard` → `MyOrdersList`(`useMyOrders`) · 컷인은 `<CutInLayer cutInKey={cutIn?.key ?? null} />`(prop 이름은 003 현행 시그니처, 내부 `useCutInOnce`) in `frontend/src/app/portfolio/[userId]/page.tsx` (FR-016·020·022 — T049 후 순차)

**Checkpoint**: 미채점 주문이 10분 안에 채점되고, 내 포트폴리오 하단에 성적표·주문 목록이 보이며, 조건 충족 시 컷인이 하루 1회 뜬다. 확인율은 랭킹·포트폴리오·성적표 세 곳이 같은 값.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: 타 스펙 요청, 문서 정합, 최종 검증·측정

- [X] T065 [P] 007 요청 — `jobs/stream_realtime.py` `process_batch()`의 `r.zadd(RANKING_KEY, …)` 직후 `r.set("ranking:updated_at", int(time.time()))` 1줄 + `RANKING_UPDATED_AT_KEY` 상수 + `ai/tests/test_valuation.py`에 상수 assert 1건 — 007 오너 코드 MR. 요청 근거는 `specs/004-ranking/contracts/internal.md §1` (R-03 — 반영 전까지 `updatedAt`은 004 갱신만 반영)
- [X] T066 [P] 기획 문서 3건 — ① `arch/infra.md` `## 5. Redis 키 네이밍` 표에 `ranking:updated_at | String | 없음 | 랭킹 마지막 갱신 시각(epochSeconds) — ZSET 쓰기 주체(004 RankingBoard·007 stream-realtime)가 함께 SET` 행 추가, "TTL을 걸지 않는 두 개" → 세 개 ② **`arch/architecture.md` `## 1. 1차의 구조적 특징 4개` §1-2 랭킹 연산 표를 전량 적재 + 애플리케이션 정렬로 갱신** — `ZREVRANK`/`ZREVRANGE` 창 방식과 `ZSCORE × 21` 라이벌 조회는 동점 규칙(FR-001) 때문에 채택하지 않았다(research R-02, analyze I2) ③ `arch/architecture.md` `## 8. 남은 결정` "랭킹 ZSET 갱신 주기" 체크(008 clarify 2026-08-28 5초 마이크로배치). 008 data-model.md §3 "Redis 키 10종" 갱신은 008 오너에게 알림
- [X] T067 [P] `spec.md` 정정 요청 docs MR — ① FR-006 "반영 지연 30초 이내"에 프로파일 조건 한 줄(현재가 트리거는 007 스트림이 도는 `data`·`full`에서 성립. `core`에는 시세 틱 원천이 없다 — research R-15, analyze U1) ② Key Entities의 "**랭킹 스냅샷(RankingSnap)** — 이 스펙이 생성"을 "001 `schema.sql`이 이미 보유, 004는 적재·복원"으로(analyze T1) in `specs/004-ranking/spec.md` (**스펙 오너 승인 필요, 코드 MR과 분리** — 헌법 개발 워크플로. 둘 다 구현 비차단)
- [X] T068 [P] `ConstitutionArchTest` 통과 확인 + 필요 시 규칙 1개 추가 — `scoring` 패키지가 `RedisTemplate|StringRedisTemplate`에 의존하지 않음(기존 `lowLevelDataAccessOnlyInAllowedPlaces`가 이미 잡는지 확인, 잡으면 추가 없음) · 004 컨트롤러 4개가 리포지토리 미주입 · `fx_rate` 미접근 in `backend/src/test/java/com/penguinmilk/backend/arch/ConstitutionArchTest.java` (헌법 III·VI — ★ 001 파일, 변경 없으면 확인만)
- [X] T069 [P] `RankingContractTest` 최종 — T009 골격의 5 operation을 전부 "구현 필수"로 승격(미구현 = 실패), `ContractDocs.assertMatchesContract` 통과 확인. T001 계약 정정이 머지된 상태를 전제로 한다 in `backend/src/test/java/com/penguinmilk/backend/contract/RankingContractTest.java` (헌법 I)
- [ ] T070 `quickstart.md` 전체 실행 + **성능 측정 기록** — 시나리오 1~5(신규 가입자·자가 복구·stale 포함) + NF-01 + 복원 · `cd backend && sh gradlew check`(`RankingConsistencyIT`·`RankingSnapshotJobIT`·`PortfolioPiiTest`·`RankingContractTest`·`ConstitutionArchTest`·`verifySchemaSync` 전부 초록) · `cd frontend && pnpm lint && pnpm test && pnpm build` · `docker compose --profile core up` 후 `/ranking`·`/portfolio/me` 수동 확인(S8·S9 표) · **`quickstart.md` "성능 확인" 절의 4개 수치**(SC-009 진입 p95 `?perf=1`, SC-006 라이벌 반영, SC-007 채점 지연, SC-003은 007 quickstart와 함께) 실측해 아래 "진행 상태"에 기록 (SC-001~009 대조, analyze C1·E2)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 의존 없음. T002·T003·T004·T005·T006 병렬. **T001은 US1보다 먼저 머지되어야 한다**(계약 정정 ②) — 외부 승인이 걸리므로 가장 먼저 올린다
- **Foundational (Phase 2)**: Setup 후. T007·T008·T009(테스트) 병렬 → T010·T011·T012·T013·T014·T015·T016 병렬(전부 다른 파일) → T017 → T018. **모든 스토리를 차단**
- **User Stories (Phase 3~7)**: Foundational 후. 우선순위 US1 → US2(P1) → US3 → US4 → US5(P2). 팀 여력이 있으면 US3·US4는 US2와 병렬 가능 — 단, **공유 파일은 순차**:
  - `RankingService.java`: T022(US1) → T032(US2) → T039(US3). **T031(스냅샷 잡)은 T032의 `rankAll()`에 의존**하므로 T032 뒤에 온다
  - `PortfolioService.java`: T045(US4) → T059(US5)
  - `PortfolioControllerIT.java`: T044(US4) → T053(US5)
  - `RankingControllerIT.java`: T020(US1) → T036(US3)
  - `lib/ranking.ts`: T024(US1) → T040(US3) → T047(US4) → T060(US5)
  - `app/ranking/page.tsx`·`RankingTable.tsx`: T026·T027(US1) → T042(US3)
  - `app/portfolio/[userId]/page.tsx`: T049(US4) → T064(US5)
- **Polish (Phase 8)**: T065·T066·T067은 스토리와 무관하게 **지금 바로** 시작 가능(타 스펙 요청·문서). T069는 US5 후, T070은 전부 후

### User Story Dependencies

- **US1 (P1)**: Foundational 후. 다른 스토리 의존 없음 🎯 MVP — 점수는 가입 훅·seed·007이 넣은 ZSET 값을 읽고, 빠진 사람은 자가 복구로 채운다
- **US2 (P1)**: US1의 `RankingService`·`RankingControllerIT` 위. **NF-01 머지 게이트** — US1과 함께 MVP로 묶는 것을 권장
- **US3 (P2)**: US1 후(`RankingService`·`page.tsx` 확장). Foundational T011·T012 사용
- **US4 (P2)**: US1의 `rankOf` 사용. US3의 `RivalService.rivalIdsOf`·`RivalButton` 사용 — US3 먼저 또는 `isRival false`·버튼 없이 먼저 만들고 US3 후 연결
- **US5 (P2)**: US4의 `PortfolioService`·`page.tsx` 확장, US2의 `RankingSnapshot`(MDD 입력), Foundational T013(컷인 ⑦). `ScoringEngine`·`MyOrders`(T050~T057)는 US1~US4와 **독립** — 백엔드 담당이 US2 다음에 병렬 착수 가능

### Within Each User Story

- 테스트 먼저 작성·FAIL 확인 → 순수 함수 → 서비스 → 컨트롤러 → 프론트 훅 → 컴포넌트 → 페이지 조립
- 같은 파일을 만지는 태스크는 순차(위 목록)

### Parallel Opportunities

- Setup: T002~T006 병렬(T001은 외부 승인이라 별도 트랙)
- Foundational: T007·T008·T009 병렬 → T010~T016 병렬 → T017 → T018
- US1: T019·T020 병렬 → T021 → T022 → T023 ∥ T024·T025·T026·T028 병렬 → T027
- US2: T029·T030 병렬 → **T032 → T031**(잡이 `rankAll()`을 부른다 — 병렬 아님) → T033
- US3: T034·T035·T036 병렬 → T037 → T038 ∥ T039 ∥ T040·T041 병렬 → T042
- US4: T043·T044 병렬 → T045 → T046 ∥ T047·T048 병렬 → T049
- US5: T050·T051·T052·T053 병렬 → T054·T055·T056 병렬 → T057 ∥ T058 ∥ T059 ∥ T060·T061·T062·T063 병렬 → T064
- Polish: T065·T066·T067·T068·T069 병렬 → T070

---

## Parallel Example: Foundational

```bash
# 테스트 먼저 (함께):
Task: "CheckRateTest in backend/src/test/java/com/penguinmilk/backend/scoring/CheckRateTest.java"
Task: "RegistrationRankingIT in backend/src/test/java/com/penguinmilk/backend/ranking/RegistrationRankingIT.java"
Task: "RankingContractTest 골격 in backend/src/test/java/com/penguinmilk/backend/ranking/RankingContractTest.java"

# 리포지토리·엔티티 (함께, 전부 다른 파일):
Task: "OrderRepository 쿼리 7개 in backend/src/main/java/com/penguinmilk/backend/wallet/OrderRepository.java"
Task: "UserRepository.findForUpdateById in backend/src/main/java/com/penguinmilk/backend/user/UserRepository.java"
Task: "RivalRepository.findByUserId in backend/src/main/java/com/penguinmilk/backend/user/RivalRepository.java"
Task: "CompanyRepository.findByMarket in backend/src/main/java/com/penguinmilk/backend/company/CompanyRepository.java"
Task: "RankingBoard 확장 in backend/src/main/java/com/penguinmilk/backend/ranking/RankingBoard.java"
Task: "RankingSnapshot + Repository in backend/src/main/java/com/penguinmilk/backend/ranking/"
Task: "CheckRate in backend/src/main/java/com/penguinmilk/backend/scoring/CheckRate.java"
```

## Parallel Example: User Story 1

```bash
# US1 테스트 먼저 (함께):
Task: "RankingOrderingTest in backend/src/test/java/com/penguinmilk/backend/ranking/RankingOrderingTest.java"
Task: "RankingControllerIT in backend/src/test/java/com/penguinmilk/backend/ranking/RankingControllerIT.java"

# US1 백엔드 (순차):
Task: "RankingOrder in backend/src/main/java/com/penguinmilk/backend/ranking/RankingOrder.java"
Task: "RankingService.board in backend/src/main/java/com/penguinmilk/backend/ranking/RankingService.java"
Task: "RankingController in backend/src/main/java/com/penguinmilk/backend/ranking/RankingController.java"

# US1 프론트 (함께, 백엔드와 병렬 — 목 서버 prism으로):
Task: "useRanking in frontend/src/lib/ranking.ts"
Task: "RankingHeader in frontend/src/features/ranking/RankingHeader.tsx"
Task: "RankingTable · RankingRow in frontend/src/features/ranking/RankingTable.tsx · RankingRow.tsx"
Task: "RankingTable.test.tsx in frontend/src/features/ranking/__tests__/RankingTable.test.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 + 2)

1. **T001 계약 정정 MR을 먼저 올린다**(외부 승인 대기가 가장 길다)
2. Phase 1 나머지 Setup → Phase 2 Foundational(T007·T008 테스트 선행, ★ 오너 리뷰 5건)
3. Phase 3 US1 — 랭킹 조회·S8 화면
4. **STOP & VALIDATE**: quickstart 시나리오 1(신규 가입자·자가 복구 포함)
5. Phase 4 US2 — 체결 직후 갱신·스냅샷·복원 + **`RankingConsistencyIT`**
6. **STOP & VALIDATE**: 시나리오 2. NF-01 초록이어야 MVP
7. 데모(전체 랭킹 + 살아 있는 점수)

### Incremental Delivery

1. Setup + Foundational → 기반 준비(가입하면 랭킹에 들어간다)
2. US1 → 시나리오 1 → 데모(전체 랭킹)
3. US2 → 시나리오 2 + NF-01 → 데모(체결 후 즉시 반영, 복원)
4. US3 → 시나리오 3 → 데모(라이벌 탭)
5. US4 → 시나리오 4 → 데모(포트폴리오 열람, 비노출 확인)
6. US5 → 시나리오 5 → 데모(T+1 채점, 성적표, 컷인)
7. Polish → 007 1줄·기획 문서·spec 정정·최종 검증과 성능 실측

### 돈 경로 규칙 (헌법 IX·워크플로)

- 돈 경로 태스크는 **테스트가 먼저** — Foundational T007·T008, US1 T019·T020, US2 T029·T030, US3 T035, US4 T043·T044, US5 T050~T053. FAIL 확인 후 구현. 실패 상태로 먼저 커밋해 리뷰어가 선행을 확인할 수 있게(001 관례).
- 관련 MR은 **리뷰어 2명**.
- `RankingConsistencyIT`(NF-01) 실패는 머지 차단(`sh gradlew check`, Jenkins `test` 스테이지).
- 총 평가자산·환율은 계산하지 않는다 — `AssetValuationService.valuate()`·`FxGate`만 호출(헌법 III). 확인율·T+1·MDD·기여도 산식은 `scoring` 순수 함수 한 곳.
- ★ 001·003 소유 파일 변경(T006·T010~T014·T018·T033·T058·T063·T068)은 해당 오너 리뷰. 스키마·seed·의존성 변경 0.

---

## Notes

- `[P]` = 다른 파일, 미완 태스크 의존 없음
- `[Story]` 라벨은 추적용 — Setup·Foundational·Polish는 라벨 없음
- **★** = 001·003 소유 파일 additive 변경(`data-model.md §1`). `RankingBoard`는 001이 만들었지만 004가 이 패키지의 주인이 된다 — 확장은 004, 리뷰는 001
- **Redis를 만지는 코드는 `backend.ranking.RankingBoard` 하나**(ArchUnit 허용 목록). `scoring`·컨트롤러·`PortfolioService`에서 `StringRedisTemplate`을 주입하면 `ConstitutionArchTest`가 깨진다
- **점수 계산 금지** — `RankingRefresher`·`RankingSnapshotJob`은 `valuate()`가 준 값을 올리기만 한다(R-01). 총 평가자산 산식을 004 코드에 다시 쓰지 않는다
- **ZSET 등재 경로는 네 곳** — 가입(T018)·체결(T033)·매시(T031)·읽기 시점 자가 복구(T022). 여기에 007 스트림과 001 `SeedRunner`가 더해진다. 값의 출처는 전부 `valuate()`거나 그와 같은 산식이다
- **헤더 환율은 `FxRateLabel` 하나**가 그린다(001, `useFx()`). 응답의 `Ranking.fx`는 **조회 시점 게이트 값**이지 화면 입력이 아니다 — 점수를 만든 환율과 반드시 같지는 않다(007 스트림이 다른 시점 값으로 썼을 수 있다). 계약이 요구하는 필드라 채우되 화면은 읽지 않는다(analyze D1·I2)
- 상수: N=10·±3(`RankingOrder`), 라이벌 20(`Constants.RIVAL_MAX`), 시드(`Constants.SEED_KRW`), 컷인 임계(003 `CutInRule`), 스냅샷 cron·채점 폴링(`contracts/internal.md §5`). 확인율 흐림 30%는 프론트만
- 에러 코드는 `ErrorCode` 재사용(`RIVAL_LIMIT`·`RIVAL_SELF`·`NOT_FOUND`·`VALIDATION`·`QUOTE_UNAVAILABLE`·`FX_UNAVAILABLE`) — 새 코드 없음
- 프론트 로그인 가드는 001 `RequireAuth`(T067) 미착수라 `useAuth()` + `AUTH_REQUIRED_EVENT`로. 머지되면 `page.tsx` 두 곳 교체
- `data` 프로파일에서 007 스트림이 5초마다 같은 ZSET을 쓴다 — 값이 같은 함수·같은 환율에서 나오므로 충돌이 아니라 중복 쓰기. `core`에는 시세 틱이 없어 FR-006 시연은 quickstart US2 절차로(R-15)
- 각 체크포인트에서 멈춰 스토리 독립 검증 가능

---

## Phase 9: Convergence

**2026-09-02 `/speckit-converge` 결과** — 코드 대조에서 `missing` 0건. FR-001~023 전부 구현
근거가 있고, 아래는 **스펙 문구가 소유 스펙과 어긋난** 세 건이다(코드는 소유 스펙을 따른다).
측정·수동 확인(SC-003·SC-009·화면)은 **열린 T070**이 이미 추적하므로 중복 태스크를 만들지 않았다.

- [X] T071 [P] 004 `spec.md` FR-004·US1/AC4의 하단 문구에서 `※`를 뺀다 — 문구 소유자인 001 FR-014가 `※` 없이 `모의 투자 성적이며 실제 수익과 무관합니다`로 정의하고 코드(`components/shell/RankingDisclaimer.tsx`)가 그것을 따른다. 001에 `※`를 붙이는 쪽을 택하면 001 spec MR이 먼저다 per FR-004 (contradicts)
- [X] T072 [P] 004 `spec.md` US3/AC2의 안내 문구를 `라이벌은 20명까지 등록할 수 있습니다`로 맞춘다 — 001 `ErrorCode.RIVAL_LIMIT`의 값이고 `research.md` R-07·`quickstart.md` 시나리오 3·`RivalButton.test.tsx`가 모두 그것을 쓴다. spec만 `라이벌은 최대 20명입니다`로 남아 있다 per US3/AC2 (contradicts)
- [X] T073 004 `spec.md` US1/AC3의 헤더 표기(`갱신 HH:MM · 기준환율 1,384.20`)를 실제 렌더와 맞출지 결정한다 — 화면은 `갱신 HH:MM` + 001 `FxRateLabel`(`오늘의 기준환율 ₩1,384.20 · 고시 HH:MM`)이고 환율 문구는 001 FR-015 소유다. 정보는 전부 표시되므로 **코드 변경 없이 spec 표기만 정정**하는 것이 기본안 per US1/AC3 (partial)

### Convergence 결과 (2026-09-02)

**T071~T073 반영 완료.** 세 건 모두 코드가 아니라 004 `spec.md`를 고쳤다 — 문구의 소유자가
001이고, 004가 자기 스펙에 다른 문자열을 적어 두면 그것을 근거로 코드를 바꾸는 사람이 나온다.
문구를 코드 쪽으로 맞추는 것은 001 소유 문자열을 004가 덮어쓰는 셈이라 헌법 I과 어긋난다.

| 태스크 | 전 (004 spec) | 후 |
| --- | --- | --- |
| T071 | `※ 모의 투자 성적이며…` | `모의 투자 성적이며…` (001 FR-014 값) |
| T072 | `라이벌은 최대 20명입니다` | `라이벌은 20명까지 등록할 수 있습니다` (001 `ErrorCode.RIVAL_LIMIT`) |
| T073 | `갱신 HH:MM · 기준환율 1,384.20` | `갱신 HH:MM` + 001 `FxRateLabel` 배치(표기는 001 FR-015 소유) |

세 자리 모두 **소유가 어디인지**를 문장에 남겼다. 다음에 같은 자리를 읽는 사람이 "004가 정한
문구"로 오해하지 않도록 하려는 것이고, 그 오해가 이번 불일치를 만든 원인이다.

### 004 잔여

**T070 하나.** 자동 검증·성능 실측은 끝났고(6회차·8회차 기록), 남은 것은
`docker compose --profile core up` 후 `/ranking`·`/portfolio/me` **수동 화면 확인**과
SC-003(30초 반영, 007 `data` 프로파일 필요)·SC-009 화면 진입 p95다.
두 화면이 로그인 전용이라 **구글 OAuth 자격증명**이 있어야 한다.

---

## Phase 10: User Story 6 — 표에 없는 사람을 찾아 라이벌로 등록한다 (P3)

**2026-09-04에 구현하고 뒤늦게 적는다.** 기능이 MR !175로 먼저 나갔고 스펙이 그것을 따라왔다(`S15P21E103-151`) — 순서가 거꾸로였다는 사실을 지우지 않는다(헌법 I).

- [X] T074 001 `openapi.yaml`에 `GET /api/ranking/search`·`GET /api/ranking/suggest`와 `UserSearch`·`UserSuggest` 스키마를 더한다 — 구현 전 계약이 먼저다(FR-027). `contracts/README.md` 소유 경로 표도 7개로
- [X] T075 [P] `ranking/RankingSearch.java` — 순수 함수. 닉네임 부분 일치(대소문자 무시)·상한 20·`total`은 자르기 전 수. **결과 안에서 순위를 다시 매기지 않는다**(FR-024)
- [X] T076 [P] `ranking/RankingSearchTest.java` — 단위 7개. 부분 일치·대소문자·전체 순위 유지·순위 오름차순·0건·상한·`total`
- [X] T077 `RankingService.search(viewerUserId, q)` — `rankedAll()`을 걸러 낸다(사용자 테이블 재조회 금지 — FR-008). `isRival`·`isMe`는 viewer 기준. 검색어 2~12자 검증은 `VALIDATION`
- [X] T078 `UserRepository.findTop5ByNicknameContainingIgnoreCaseOrderByNicknameAsc` + `RankingService.suggest(q)` — **순위 자료가 아니라 닉네임 인덱스를 본다**(FR-025). 응답은 `UserRef`(id·닉네임)뿐
- [X] T079 `RankingController` 두 경로. `q`는 필수 — 누락은 Spring이 던지고 `GlobalExceptionHandler`가 같은 `VALIDATION`으로 바꾼다
- [X] T080 `RankingControllerIT` 확장 15개 — 검색 9(부분 일치·대소문자·전체 순위 유지·viewer 관계·0건·2자 미만·공백·`q` 누락·비로그인) + 자동완성 6(이름만·상한·정렬·부분 일치·0건·비로그인)
- [X] T081 `RankingContractTest.OWNED`에 두 경로 추가(7개) — 계약과 구현이 갈리면 빌드가 빨개진다
- [X] T082 [P] 프론트 데이터 계층 — `api/ranking.ts`의 `searchUsers`·`suggestUsers`, `lib/ranking.ts`의 `useUserSearch`·`useUserSuggest`, `qk.rankingSearch`·`qk.rankingSuggest`. 키를 `["ranking"]` **아래** 둔다 — 라이벌 등록 후 무효화가 검색 결과의 `isRival`까지 끌고 온다(SC-006)
- [X] T083 [P] `lib/useDebounced.ts` — 001 닉네임 검사가 쓰던 훅을 공용으로 꺼낸다. 두 벌이면 지연이 갈려 같은 서비스에서 반응 속도가 달라진다
- [X] T084 `features/ranking/UserSearchBox.tsx` — 콤보박스(ARIA 1.2). 제안 목록은 `absolute`로 떠 있고(레이아웃을 밀지 않는다) ↑↓·엔터·Escape, 포커스는 입력칸(`aria-activedescendant`). **제출 버튼과 하단 안내 문구를 두지 않는다**
- [X] T085 `features/ranking/UserSearchResults.tsx` + `RankingTable`에서 표 틀(`RankingRowsTable`) 분리 — 결과가 순위표와 **같은 머리글·같은 행**을 쓴다. 0건·잘림·조회 실패 처리는 `AreaState`
- [X] T086 `features/ranking/RankingHeader.tsx` — 탭 두 개를 한 알약 박스(`glass rounded-full p-1`)로 묶고 맞은편에 검색 슬롯(`justify-between`). `app/ranking/page.tsx`가 확정된 검색어를 들고 무엇을 그릴지 정한다
- [X] T087 [P] 프론트 테스트 22개 — `UserSearchBox` 8 · `UserSearchResults` 9 · `app/ranking/page.test.tsx` 5. 페이지 테스트는 **호출 수를 센다**(SC-011): 타이핑 중 검색 0건, 엔터에 1건
- [X] T088 기획 문서 스펙 반영 — `spec/features.md §8` RK-16·17, `spec/screens.md` S8 화면·§6 인벤토리·§7 상태 3종

**검증 결과** — 백엔드 129 pass / 0 fail(Testcontainers), 프론트 478 pass · tsc 0 · eslint 0 · `next build` 통과. 가드 파괴 확인: 디바운스를 지우면 T087의 2개, `change`에서도 검색을 확정하면 4개가 실패한다.

**남은 것** — SC-010·011의 **화면 수동 확인**이 T070과 같은 이유로 남아 있다(구글 OAuth 자격증명 필요). API 응답 경로는 T080이 seed 사용자로 덮는다.

---

## Phase 11: 순위표 무한 스크롤 (FR-002 개정, 2026-09-21)

**왜 고치는가** — `상위 10 + ··· + 내 주변 ±3`은 *그 사이를 볼 방법이 없어서* 있던 창이다.
11등부터 43등까지는 화면에 나타날 자리가 없었고 `···`는 그 사실을 적은 기호였다. 목록을
이어 내릴 수 있게 되면 접을 구간 자체가 없다. 자기 행이 늘 보여야 한다는 요구(SC-001)는
`around`가 아니라 **고정된 한 줄**이 받는다. 설계 근거와 기각한 대안은 research R-16.

**계약이 먼저다** — T089는 T090 이후의 모든 태스크를 막는다. `pnpm gen:api`가 만든 타입이
화면보다 늦으면 프런트가 통째로 깨진다(004 T001과 같은 사정).

- [ ] T089 001 `openapi.yaml` — `GET /api/ranking`에 `cursor`·`limit`(1~50, 기본 30)과 `400`, `Ranking`의 `top`·`around` → `items`·`nextCursor`. `contracts/README.md` 응답 의미도 함께 (FR-002)
- [X] T090 [P] `ranking/RankingCursor.java` — 정렬 키 ↔ 불투명 문자열. base64url, 닉네임을 **맨 뒤**에 둬 구분자가 섞여도 깨지지 않게. 손상되면 `VALIDATION`
- [X] T091 [P] `ranking/RankingCursorTest.java` — 왕복·닉네임 구분자·손상 커서·빈 문자열
- [X] T092 `RankingOrder` — `slice()`·`Slice`·`TOP_N`·`AROUND` 제거, `page(ranked, cursor, limit, meUserId)` 추가. 자르는 기준은 `ORDER.compare(row, cursor) > 0`인 첫 자리 — **정렬 comparator를 그대로 쓴다**(의미가 둘로 갈리지 않게)
- [X] T093 `RankingOrderingTest` — 창 테스트 5개를 페이지 테스트로 교체. 첫 페이지·이어 읽기·마지막 페이지·`limit` 경계·커서 행이 움직인 뒤
- [X] T094 `RankingResponse`·`RankingService.board(viewer, tab, cursor, limit)`·`RankingController` — `limit` 범위 검증은 `VALIDATION`. `me`는 페이지와 무관하게 늘 채운다
- [X] T095 `RankingControllerIT` — `top`/`around` 단언을 `items`/`nextCursor`로. 이어 읽기 3페이지·겹침 0·`limit` 400·비로그인 응답이 로그인과 같은 목록
- [X] T096 [P] 프론트 데이터 계층 — `api/ranking.ts`의 `board(tab, cursor, limit)`, `qk.rankingBoard(tab)`, `lib/ranking.ts`의 `useRankingBoard`(`useInfiniteQuery`, `refetchInterval: 30_000`). `useRanking`은 첫 페이지 한 장으로 남긴다 — 뉴스 미리보기 카드가 쓴다
- [X] T097 `features/ranking/RankingTable.tsx` — `board` 대신 `rows`를 받고 `···`·`hasGap` 제거. 목록 끝 `더 보기` + `IntersectionObserver` 자동 이어 읽기. **버튼을 남긴다** — 관찰자만 두면 키보드·스크린리더 사용자가 목록 끝에 닿을 수 없다
- [X] T098 [P] `features/ranking/MyRankBar.tsx` — 내 순위 고정 줄(`sticky bottom-0`). 순위·닉네임·총 평가자산·수익률·확인율. `me`가 없으면 그리지 않는다(비로그인·자가 복구 실패)
- [X] T099 `app/ranking/page.tsx` — `useRankingBoard`로 교체, `MyRankBar` 배치. 검색 중에는 고정 줄도 함께 감춘다(그 화면의 주어가 내가 아니다)
- [X] T100 [P] `components/news/RankingPreviewCard.tsx` — `data.top` → `data.items`, `useRanking(…, 3)`. 셋만 그리는 카드가 서른 행을 받아 올 이유가 없다
- [X] T101 프론트 테스트 — `RankingTable.test.tsx`의 `···` 3개를 `더 보기`·이어 붙임·중복 0으로 교체, `MyRankBar` 단위, 페이지 테스트에 고정 줄 단언

**검증 결과** — 백엔드 1,079 pass / 0 fail(Testcontainers, `RankingContractTest` 포함),
프런트 1,469 pass · `tsc --noEmit` 0 · `next build` 통과. eslint는 무관한 파일
(`lib/__tests__/auth.test.tsx`)의 기존 경고 1건만 남아 있고 이 변경과 상관없다.

**`schema.d.ts`는 `pnpm gen:api` 출력 그대로다.** 작업 중에는 그 파일이 `openapi.yaml`보다
낡아 있어서(006 `asOf`, 009 replay 비로그인) 전체 재생성이 남의 변경을 함께 끌고 왔고, 그동안은
004 소유 구역 두 곳만 떼어 옮겼다. `docs-spec-sync-with-impl`이 dev에 들어오며 그 드리프트가
사라져서, 리베이스 뒤에는 통째로 재생성한 결과와 커밋된 내용이 같다(확인함).

**남은 것** — `docker compose --profile core up` 후 `/ranking` **수동 확인**: 실제 스크롤로
이어 읽기, 고정 줄이 목록 위를 덮지 않는지(390px), SC-009의 다음 페이지 1초. T070과 같은
이유로 구글 OAuth 자격증명이 필요하다.
