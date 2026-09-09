# Tasks: 펭귄밀크 랜딩 화면 — 스크롤로 읽는 서비스 소개 (010-landing)

**Input**: Design documents from `/specs/010-landing/`

**Prerequisites**: [plan.md](plan.md) · [spec.md](spec.md) · [quickstart.md](quickstart.md)

**Baseline**: `origin/dev` **`f1d7bc8`** (2026-09-08 fetch)

**Tests**: 포함한다. 010은 돈 경로가 아니라 헌법 IX의 선행 의무는 없지만, [plan.md](plan.md)
Constitution Check IX가 **조용히 깨지는 셋**을 선행 대상으로 지목했다 — `spotlight`가
`selectedCountry`를 건드리지 않는다는 것, `leaveStage`가 새 필드를 비운다는 것, 비로그인에게
보호 API를 부르지 않는다는 것. 셋 다 틀려도 화면은 그럴듯하게 그려진다. 나머지는
[quickstart.md](quickstart.md) 수동 시나리오로 대체한다.

**Organization**: 스토리별로 묶었다. US5(경로 이동)를 먼저 하는 것이 의도다 — 랜딩이 들어설
자리를 비우는 일이고, 이것만으로도 배포 가능한 상태가 된다.

## 진행 상황 (2026-09-08)

| 단계 | 상태 |
| --- | --- |
| Phase 0 스펙 | ✅ 완료. **T002까지 닫았다** — `screens.md §5`를 화면마다 문서로 가르고 그 결과로 S12 절을 세웠다(아래 참고) |
| Phase 1 경로 이동 | ✅ 완료. `pnpm test` 707건 통과 |
| Phase 2 지구본 추가 | ✅ 완료. `spotlight` · `shouldAutoSpin` · `useGlobeStage` |
| Phase 3 연출 장치 | ✅ 완료. `RevealRoot`를 더했다(계획에 없던 것, 아래 참고) |
| Phase 4 절 다섯 개 | ✅ 완료 |
| Phase 5 테스트 | ✅ `pnpm lint` · `pnpm test` · `pnpm build` 통과 |
| Phase 6 재설계 | ✅ 완료. 사이드바 숨김 · 두 열 · 빈 공간 제거(2026-09-08 추가 요청 ①) |
| Phase 7 fullpage | ✅ 완료. 칸 스냅 · 인디케이터 · 폰트 확대(2026-09-08 추가 요청 ②) |
| Phase 8 첫 화면 정리 | ✅ 완료. 오늘 집계 카드 제거 · 히어로 중앙 정렬 · 헤더 제거 · 안내와 셰브론 바운스(2026-09-08 추가 요청 ③) |
| Phase 9 첫 화면 다듬기 | ✅ 완료. 안내를 바닥 16px로 · 카드 문구 축약(2026-09-08 추가 요청 ④) |
| Phase 10 나라 칸 sticky | ✅ 완료. 왼쪽 문구를 다섯 칸에 걸쳐 하나로(2026-09-08 추가 요청 ⑤) |
| Phase 11 나라 칸 배치 | ✅ 완료. 건수를 오른쪽 끝으로 · 스크롤 안내 제거(2026-09-08 추가 요청 ⑥) |
| Phase 12 인디케이터 겹침 | ✅ 완료. 나라 칸을 지구본 중앙 오른쪽으로 · 모든 칸에 인디케이터 여백(2026-09-08 추가 요청 ⑦). `pnpm test` **최종 통과**. **브라우저 실측(T054)이 남았다** |

**계획에 없던 것을 하나 더했다 — `RevealRoot`.** 원래는 훅마다 "`IntersectionObserver`가 없으면
곧바로 보인다"는 폴백을 두려고 했는데, effect 본문에서 `setState`를 부르는 형태가 되어
`react-hooks/set-state-in-effect`가 잡았다(`AGENTS.md §8`이 금지하는 바로 그것이다). 판단을
CSS 한 곳(`[data-reveal-ready]`)으로 옮기면 훅이 관찰 결과만 다루면 되고, 자바스크립트가
실행되지 않는 경우까지 같은 규칙으로 덮인다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 미완 태스크에 의존 없음)
- **[Story]**: US1~US5
- 경로는 정확히 적는다

---

## Phase 0 — 스펙 (docs MR, 코드보다 먼저) ✅

- **T001** ✅ Cushion `spec/screens.md §4`에 `S12 랜딩` 한 줄을 넣는다.
- **T002** ✅ Cushion `spec/screens.md`의 두 자리를 모두 넣었다 — **§2-7a**(랜딩 크기 사다리)와
  **`spec/screens/s12-landing.md`**(화면별 스펙).
  - **§5에 넣는 대신 §5를 갈랐다.** 한 절에 화면 열둘이 있어서 S12를 더하려면 나머지 열한 개를
    함께 재전송해야 했고, 그 절이 **약 750줄**까지 자란 뒤로는 **한 번의 쓰기로 담을 수 없었다.**
    그것이 이 항목을 두 번 미룬 이유였다.
  - **화면마다 문서 하나로 옮기고 §5를 색인으로 바꿨다.** 소절을 `##`로 올렸으므로 이제
    **소절 단위로 고칠 수 있다** — S5의 참고 지표만 고칠 때 차트 스펙을 다시 쓰지 않아도 된다.
    화면이 더 자라도 같은 벽이 다시 오지 않는다.
  - **옮기면서 내용을 바꾸지 않았다.** 소절을 올리고, 흩어져 있던 프롤로그를 `## 한눈에`로 묶고,
    문서마다 상위 문서를 가리키는 머리말을 한 줄 붙인 것이 전부다. **새로 쓴 것은 S12뿐이다.**
  - 새 문서를 열둘 다 만든 뒤에 §5를 지웠다 — **내용이 사라지는 순간이 없어야** 한다.
- **T003** ✅ Cushion `spec/screens.md §3`의 지구본 불투명도·상호작용·자전 정지 조건에 랜딩
  예외를 적고, 브랜드 마크의 홈과 로그인·로그아웃 도착지를 함께 고친다.
- **T004** ✅ Cushion `spec/features.md §1`에 `GL-09`(랜딩 화면)와 `GL-10`(스크롤 소개 연출)을
  추가한다.
- **T005** ✅ `specs/005-news-globe/spec.md`의 `FR-028`에 랜딩 예외를 더한다.
- **T006** [P] `specs/010-landing/`의 `spec.md`·`plan.md`·`tasks.md`·`quickstart.md`를 커밋한다.

### Phase 0b — 확정된 결정을 문서에 싣는다 (2026-09-09) ✅

칸 아홉 개·상단 바 없음·지구본 잠김·CTA 치수는 코드가 먼저 갔고 문서가 뒤따라간 자리다.
그리고 **dev의 둘러보기(001 FR-035~044)가 "첫 화면은 지구본"을 전제로 만들어져 있어** 그
전제를 함께 고쳐야 했다.

- **T201** ✅ `spec.md`에 **`FR-003a`**(첫 칸에서 지구본이 지름의 30%만 남게 잠긴다)와
  **`FR-019`**(둘러보기의 첫 구역은 `/news`다)를 더하고, `FR-002b`(표면 없음·시드 제거)와
  `FR-014`(히어로 예외와 1급 색)·`FR-018`(CTA 치수·hover)을 다시 쓴다. `SC-014`를 갱신하고
  `SC-018`·`SC-019`를 더한다.
- **T202** ✅ `specs/001-foundation/spec.md`를 정정한다 — `FR-035` 표의 1·2·6단계 화면을
  `/news`로, `FR-043`에 **여는 것과 보이는 것이 갈린다**를, `US6`의 Independent Test와
  시나리오 1·5를 함께 고치고 **시나리오 1a**(랜딩에서는 딤이 없다)를 더한다. 랜딩과의 경계가
  *"정해지지 않았다"*로 남아 있던 미결 항목을 **결정 사항으로 다시 쓴다.**
- **T203** ✅ Cushion `spec/features.md §1`의 `GL-09`(상단 바 → CTA)와 `GL-10`(다섯 절 →
  아홉 칸·인디케이터·잠긴 지구본)을 확정된 화면에 맞추고, `GL-11`에 첫 구역이 `/news`임을
  적는다. 랜딩과 둘러보기의 경계를 결정 사항으로 남긴다.
- **T204** ✅ Cushion `spec/screens.md §3`을 고친다 — 랜딩 상단 바를 걷고 그 자리를
  인디케이터로, 배경 지구본 절에 **랜딩의 첫 칸**(잠김) 행을, 둘러보기 절에 **첫 단계의
  화면**과 **랜딩 위에는 그리지 않는다** 두 행을 더한다. z 표의 `랜딩 상단 바`도 함께 고친다.
- **T205** ✅ Cushion `spec/screens.md §4`의 S12 행을 갱신하고, 후속 표에서 완료된 §2-7
  항목을 걷고 §5의 남은 이유를 다시 적는다. **둘러보기 행**(화면이 아니라 층)을 목록에 더한다.
- **T207** ✅ Cushion `spec/screens.md §5`를 **화면마다 문서로 가르고**(`spec/screens/s1-globe.md`
  … `s11-auth.md`) 그 절을 색인으로 바꾼다. 그 위에 **`s12-landing.md`**를 세운다 — T002가 두 번
  미뤄진 이유가 그 절의 크기였고, 가르는 것이 그 원인을 없앤다. **새 문서를 열둘 다 만든 뒤에
  §5를 지웠다**(내용이 사라지는 순간이 없어야 한다). §4의 후속 표도 함께 닫는다.
- **T206** ✅ Cushion `spec/screens.md §2`에 **`§2-7a` 랜딩 크기 사다리**를 넣고, **`§2-9`의
  `neon-blue` 두 행을 정정한다** — 흰 글자 `9.03:1` → **5.71:1**, 검정 `2.33:1` → **3.68:1**.
  **표면 없이 구체 위에 놓인 글자** 3행(`ink` 5.39 · `ink-dim` 2.69 · `ink-faint` 1.93)을
  더하고, `§2-2`에 **채움색 위 hover는 어둡게 만든다**를 적는다.
  - **같은 계산기로 그 표의 다섯 행을 재현해 방법을 검증했다** — `ink` 카드 위 13.75, 배경 위
    12.91, `ink-dim` 6.45, `ink-faint` 4.63, `neon-blue` 5.27이 문서 값과 소수 둘째 자리까지
    같다. 그래서 방법이 아니라 그 두 행의 값이 틀린 것이다. **결정은 바뀌지 않는다**(흰 글자만
    AA를 넘는다). 여유가 두 배 가까이 작으므로 옅게 만드는 변경은 다시 계산해야 한다.

---

## Phase 1 — US5 경로 이동 (P1) ✅

- **T010** ✅ [US5] `frontend/src/app/page.tsx`를 `frontend/src/app/news/page.tsx`로 옮긴다
  (`git mv`). 내용과 컴포넌트 이름은 그대로 둔다.
- **T011** [US5] `frontend/src/app/news/layout.tsx`를 만들고 `metadata.title`을 지정한다.
  뉴스 화면은 `"use client"`라 자기 파일에서 `metadata`를 내보낼 수 없다.
- **T012** [US5] `frontend/src/components/shell/navItems.ts` — 뉴스 항목 `href`를 `/news`로,
  `SECTIONS` 키를 `/news`로 바꾸고 `isActive`의 `href === "/"` 특례를 제거한다.
- **T013** [P] [US5] `frontend/src/app/topics/[topicId]/page.tsx` — `뉴스로 돌아가기` 링크를
  `/news`로.
- **T014** [P] [US5] `frontend/src/features/wallet/WalletCard.tsx` — `BackLink`의 `href`를
  `/news`로. 히스토리가 없을 때 갈 곳이므로 앱 안이어야 한다.
- **T015** [P] [US5] `frontend/src/lib/nickname.ts` — `safeReturnTo`의 폴백을 `/news`로.
- **T016** [P] [US5] `frontend/src/components/shell/RequireAuth.tsx` — 비로그인 되돌림을
  `/news`로.
- **T017** [US5] 테스트를 고친다 — `NewsPage.test.tsx`(import 경로·pathname) ·
  `PersonalColumn.test.tsx`(pathname) · `SideNav.test.tsx`(href 단언·pathname) ·
  `MobileTabBar.test.tsx`(pathname) · `NicknamePage.test.tsx` · `LoginDialog.test.tsx` ·
  `PortfolioPage.test.tsx`(`nav.replaced`).
- **T018** [US5] `SideNav.test.tsx`에 `isActive("/topics/42", "/news")`가 참인지 단언을 더한다.
  이 판정이 깨지면 토픽 레포트에서 `aria-current="page"`가 통째로 사라진다.

**Checkpoint**: 이 단계까지 하면 `/news`가 예전 `/`와 같게 동작하고 `/`는 404다.
`pnpm test`가 전부 통과해야 다음으로 간다.

---

## Phase 2 — 지구본에 필요한 추가 (US2 선행) ✅

- **T020** [US2] `frontend/src/lib/globe/__tests__/store.test.ts`에 실패하는 테스트를 먼저
  쓴다 — `spotlight("us", [-98, 39])`가 `selectedCountry`를 `null`로 남기고, `leaveStage()`가
  `spotlightCountry`를 비운다.
- **T021** [US2] `frontend/src/lib/globe/store.ts` — `spotlightCountry` 필드와 `spotlight`
  액션을 더하고 `leaveStage`에서 함께 비운다. `placement` 주석을 정정한다(진하기와 흐림만
  정하며 조작은 `GlobeStage`가 얹는다).
- **T022** [US2] `frontend/src/lib/globe/__tests__/globeFill.test.ts`의 `shouldAutoSpin`
  describe에 spotlight 중에는 자전하지 않는다는 단언을 더한다.
- **T023** [US2] `frontend/src/lib/globe/engine.ts` — `shouldAutoSpin`에 `spotlightCountry`
  조건을 더하고, `step()`에서 렌더러에 넘기는 강조 목록에 spotlight를 반영한다.
- **T024** [P] [US2] `frontend/src/lib/globe/useGlobeStage.ts` 신설 — `useGlobeDensity`와 같은
  형태의 선언적 훅.

---

## Phase 3 — 연출 장치 (US1 선행) ✅

- **T030** [P] [US1] `frontend/vitest.setup.ts`에 `IntersectionObserver`와 `matchMedia`
  스텁을 더한다. jsdom에 둘 다 없어서 연출을 쓰는 컴포넌트가 렌더 단계에서 죽는다.
- **T031** [P] [US1] `frontend/src/components/landing/useReveal.ts` — 한 번 참이 되면
  되돌리지 않는다. **관찰자가 없는 환경은 훅이 다루지 않는다** — 그 판단은
  `RevealRoot`가 CSS 한 곳으로 옮겼다(위 진행 상황 참고).
- **T032** [P] [US1] `frontend/src/components/landing/useCountUp.ts` — rAF로 0에서 목표치까지.
  동작 줄이기면 즉시 목표치.
- **T033** [P] [US1] `frontend/src/components/landing/__tests__/useCountUp.test.ts` — 동작
  줄이기에서 즉시 목표치를 돌려준다.
- **T034** [US1] `frontend/src/app/globals.css`에 `data-reveal` 진입 연출을 더한다. **숨김
  상태는 `@media (prefers-reduced-motion: no-preference)` 안에만 둔다.**
- **T035** [P] [US1] `frontend/src/components/landing/copy.ts` — 보이는 문구 상수.
- **T036** [P] [US1] `frontend/src/components/landing/demoScenario.ts` — 예시 시나리오 상수.
  요율 출처(`spec/plan.md §14`)와 계산 과정을 주석에 남긴다.

---

## Phase 4 — 절 다섯 개 ✅

- **T040** [US1] `frontend/src/components/landing/LandingHero.tsx` — 제목·부제·CTA. 관찰자를
  쓰지 않고 CSS 애니메이션으로 나타난다.
- **T041** [US2] `frontend/src/components/landing/CountryTour.tsx` — 국가 카드가 화면에 들어올
  때 `spotlight`를 옮기고 건수를 카운트업한다.
- **T042** [US3] `frontend/src/components/landing/NewsToStock.tsx` — `useNewsHeadlines()`로
  실제 헤드라인을 받아 `TodayHeadlineCard`에 넘기고, 그 아래에 흐름 세 단계를 그린다.
- **T043** [US4] `frontend/src/components/landing/JudgementScene.tsx` — 확인 항목이 차례로
  켜지고 `FeeBreakdown`에 예시 `Costs`를 넘겨 비용 내역을 그린다. 확인율 막대가 자란다.
- **T044** [US4] `frontend/src/components/landing/RankingScene.tsx` — 예시 랭킹 세 줄과
  마무리 CTA.
- **T045** [P] [US1] `frontend/src/components/landing/LandingCta.tsx` — `useLoginHref()`를
  쓰는 작은 클라이언트 컴포넌트. 히어로와 마지막 절이 공유한다.
- **T046** [US1] `frontend/src/app/page.tsx`를 서버 컴포넌트로 다시 만들고 다섯 절을 배치한다.
  지구본 진하기 전환은 히어로와 두 번째 절이 화면에 있는지로 정한다.

---

## Phase 5 — 테스트와 마무리

- **T050** [US1] `frontend/src/components/landing/__tests__/LandingPage.test.tsx` — 비로그인
  방문자에게 `/api/wallet`·`/api/ranking`을 부르지 않는다(호출된 경로 목록을 직접 단언).
  주 CTA가 `/news`를 가리킨다.
- **T051** [US2] 같은 파일 또는 `CountryTour.test.tsx` — 국가 절이 화면에 들어오면
  `spotlightCountry`가 그 나라로 바뀐다.
- **T052** [US4] `JudgementScene.test.tsx` — `예시` 표시가 있고 비용 줄의 숫자가
  `demoScenario`의 값과 같다.
- **T053** `pnpm lint` · `pnpm test` · `pnpm build`를 통과시킨다.
- **T054** [quickstart.md](quickstart.md)의 수동 시나리오를 브라우저에서 돈다. **모바일 폭에서
  지구본 위를 문질러 스크롤되는지 확인하는 항목을 빠뜨리지 않는다**(spec SC-003).
- **T055** ✅ `frontend/AGENTS.md`에 `components/landing/` 절을 더했다. 한 화면 전용이라 처음에는
  표에 올리지 않을 생각이었는데, 연출 장치 여섯 개(`useReveal`·`useOnScreen`·`useActiveIndex`·
  `useCountUp`·`useSequence`·`RevealRoot`)가 다른 화면에 없는 것이라 다음 사람이 절을 더할 때
  찾을 자리가 필요했다. `components/stock/`이 S5 전용으로 자기 절을 갖는 것과 같은 형태다.
  `ui/`나 `shell/`로 올린 것은 없다.

---

## Phase 6 — 재설계 (2026-09-08 추가 요청) ✅

오너 요청: *"사이드바는 랜딩 페이지에서 안 보이게 만들고 sticky를 잘 활용해서 만들고 화면에
너무 빈 공간을 많이 주지 마라."* 이 요청이 `spec.md`의 `FR-002a`·`FR-002b`·`FR-016`이 되었다.

- **T060** ✅ Cushion `spec/screens.md §3`·§4와 `spec/features.md §1`(GL-01·08·09·10),
  `specs/001-foundation/spec.md` `FR-030`에 랜딩 예외를 적는다. **001 FR-030은
  *"라우트에 따라 켜거나 끄지 않는다"*를 명시한 조항이라 이 정정 없이는 코드가 스펙과
  어긋난다**(헌법 I).
- **T061** ✅ `frontend/src/components/shell/navItems.ts` — `hidesGlobalNav()`를 더하고
  `hidesTabBar()`가 그것을 포함하게 한다. **완전 일치로 본다** — 접두사로 두면 모든 경로에서
  내비가 사라진다.
- **T062** ✅ `frontend/src/components/shell/ShellFrame.tsx` 신설 — 배경 슬롯·내비·콘텐츠 영역을
  이 컴포넌트가 갖고, 랜딩에서는 레일과 탭 바를 **아예 렌더하지 않는다.** `layout.tsx`는 문서
  골격과 포털 뿌리만 남는다.
- **T063** ✅ 절을 sticky 두 열로 다시 만든다 — `StickySection`·`SectionHead` 신설,
  `LandingTopBar` 신설, 히어로에 오늘 집계 카드 추가(`TodaySummaryRow` 재사용),
  국가 절에 진행 표시 추가, 흐름 절에 `IndustryBars` 추가, 판단 절을 2열 그리드로.
- **T064** ✅ `frontend/src/components/shell/__tests__/ShellFrame.test.tsx` 신설 — 랜딩에서
  내비를 렌더하지 않고 **환율 조회가 0건**이며 배경 슬롯이 비켜서지 않는다. 접두사로 새지
  않는다는 것도 함께 본다.
- **T065** ✅ `MobileTabBar.test.tsx`의 기본 경로를 `/news`로 바꾸고 랜딩 케이스를 더한다.
  `LandingPage.test.tsx`의 헤드라인 limit과 로그인 목적지를 맞춘다.

---

## Phase 7 — fullpage와 인디케이터 (2026-09-08 추가 요청 ②) ✅

오너 요청: *"폰트 사이즈를 더 키우고 fullpage와 같은 디자인을 넣어서 스크롤 다운하면 아래로
한 칸씩 내려가는 디자인으로 개선해 달라. 인디케이터도 넣어서 어디쯤 왔는지도 표기해 달라."*
이 요청이 `spec.md`의 `FR-017`·`FR-018`이 되었고 칸 수가 다섯에서 아홉으로 늘었다.

⚠️ **앞 단계에서 "스크롤 스냅을 쓰지 않는다"고 적어 둔 근거는 틀렸다.** 지구본 캔버스는
`fixed`라 스크롤을 타지 않으므로 스냅과 부딪히지 않는다. 실제 위험은 **칸이 뷰포트보다 길 때
`mandatory` 스냅이 그 아래쪽을 못 보게 가둔다**는 것이고, 세로가 짧은 창에서만 스냅을 끄는
방식으로 막았다(`FR-017` ⚠️).

- **T070** ✅ `spec.md`에 `FR-017`(칸 스냅 + 인디케이터)·`FR-018`(랜딩 타이포)과
  `SC-011`~`SC-013`을 적고, `FR-002`의 칸 수를 아홉으로 고친다. `frontend/AGENTS.md §2`에
  랜딩용 크기 사다리를 더한다 — **앱 화면 사다리 밖으로 나가는 변경이라 그 문서를 먼저 고친다.**
- **T071** ✅ `frontend/src/components/landing/landingPages.ts` 신설 — 칸 목록의 단일 출처.
  나라는 `COUNTRY_ORDER`에서 만든다.
- **T072** ✅ `frontend/src/app/globals.css`에 `html[data-landing-snap]` 스냅 선언을 더한다.
  **세로 699px 이하와 640px 미만에서 끈다.**
- **T073** ✅ `RevealRoot`를 `LandingRoot`로 바꾸고 문서 루트의 스냅 표시를 함께 켠다.
  **떠날 때 지운다** — 남으면 앱 화면 전체가 칸 단위로 튄다.
- **T074** ✅ `StickySection`을 한 칸(`min-h-[calc(100svh-3.5rem)] snap-start`)으로 바꾸고
  `id`를 받는다. 왼쪽 열의 `lg:sticky`는 스냅이 꺼진 폭을 위해 남긴다.
- **T075** ✅ `CountryTour`를 나라 다섯 칸으로 쪼갠다. 왼쪽은 다섯 칸에서 같은 진행 표시이고
  오른쪽만 나라를 따라 바뀐다.
- **T076** ✅ `LandingIndicator` 신설 — `#id` 앵커 링크 아홉 개, `aria-current`, 640px 미만 숨김.
- **T077** ✅ 랜딩 전체의 글자 크기를 `FR-018` 사다리로 올린다.
- **T078** ✅ `LandingIndicator.test.tsx` 신설. `LandingPage.test.tsx`에 **목록과 화면의 어긋남을
  잡는 단언**을 더한다 — 모든 id가 실제로 있고 그 요소에 `snap-start`가 붙는지, 떠날 때 문서의
  스냅 표시가 지워지는지. 흐름 칸의 id를 일부러 바꿔 두 단언이 빨개지는 것을 확인했다.

---

## Phase 8 — 첫 화면 정리 (2026-09-08 추가 요청 ③) ✅

오너 요청: *"첫 화면에서 오늘 뉴스 정보 카드는 제거해 달라. 히어로 카드를 중앙 정렬해 달라.
헤더를 제거하고 `아래로 내려서 살펴보세요`는 중앙으로 옮긴 뒤 아래에 아래 방향 셰브론을 붙이고,
이 둘을 묶어서 바운스 애니메이션을 넣어 달라."* 이 요청이 `FR-002b`를 다시 쓰게 했고
`FR-016`에서 상단 바를 걷어냈다.

- **T080** ✅ `spec.md`의 `FR-002b`를 다시 쓰고 `FR-016`에서 상단 바를 걷어낸다. `SC-014`를
  더한다. **오늘 집계 카드를 없애면 "첫 화면이 주장을 증명한다"는 근거가 사라지므로**, 그 증거가
  나라 칸과 흐름 칸으로 옮겨 갔다는 사실을 조항에 적는다.
- **T081** ✅ `LandingHero.tsx` — `TodayCard`를 지우고 카드 하나를 화면 가운데에 둔다. 글자도
  가운데 정렬이다. **브랜드를 카드 첫 줄로 옮긴다** — 헤더를 걷어도 이 화면이 무엇인지는
  남아야 한다.
- **T082** ✅ 안내와 셰브론을 한 상자에 묶고 `animate-bounce-hint`를 그 상자에 건다.
  **진입 애니메이션과 요소를 나눈다** — 둘 다 `animation`을 쓰므로 한 요소에 겹치면 나중에
  정의된 쪽이 이긴다.
- **T083** ✅ `globals.css`에 `bounce-hint` 키프레임과 유틸을 더하고 동작 줄이기에서 끈다.
  6px · 1.6초다 — 지구본 자전(1회전 90초)보다 크게 움직이면 안내가 먼저 읽힌다.
- **T084** ✅ `LandingTopBar.tsx`를 지우고 `copy.ts`의 `TOP_BAR`를 걷는다. `HERO.brand`를 더한다.
- **T085** ✅ 3.5rem 보정을 전부 걷는다 — `StickySection`의 칸 높이(`min-h-svh`)와 sticky
  오프셋(`lg:top-10`), `globals.css`의 `scroll-padding-top`.
- **T086** ✅ `LandingPage.test.tsx`에 세 단언을 더한다 — 랜딩 뿌리의 직계 자식에 `<header>`가
  없다, 히어로에 `aside`가 없다, 안내 상자에 `animate-bounce-hint`와 셰브론이 함께 있다.
  바운스 클래스를 일부러 지워 그 단언이 빨개지는 것을 확인했다.
  - ⚠️ `role="banner"`로 찾지 않는다. 카드 헤더도 `<header>`이고 jsdom의 역할 계산은
    `<section>` 안의 `<header>`가 banner가 아니라는 범위 규칙을 적용하지 않는다.

---

## Phase 9 — 첫 화면 다듬기 (2026-09-08 추가 요청 ④) ✅

오너 요청: *"`아래로 내려서 살펴보기`를 bottom 16px 정도의 위치로 옮겨 달라. 카드의 내용도 더
깔끔하게 바꿔 달라. 지금 너무 주저리가 많다."*

- **T090** ✅ 안내를 흐름에서 빼고 칸 기준 `absolute bottom-4 left-1/2 -translate-x-1/2`로 옮긴다.
  **흐름 안에 두면 카드의 세로 중앙 정렬이 그 상자 높이만큼 위로 밀린다.**
- **T091** ✅ 카드 문구를 줄인다 — 제목을 서른 글자에서 스물셋으로, **부제 문장을 사실 한 줄로**
  (`5개국 · 6업종 · 시드 ₩10,000,000`). 값은 `spec/plan.md §14` 확정 상수이고 금액 표기는
  `lib/format`을 지난다(`AGENTS.md §5`).
- **T092** ✅ `spec.md`의 `FR-002b`와 `SC-014`를 다시 쓴다.
- **T093** ✅ `LandingPage.test.tsx`에 두 단언을 더한다 — 안내 상자가 `absolute bottom-4`다,
  사실 한 줄에 **종결어미가 없다**(문장으로 되돌리면 걸린다). 위치 클래스를 일부러 지워 그
  단언이 빨개지는 것을 확인했다.
  - ⚠️ **길이로 재지 않는다.** 사실 한 줄은 제목보다 세 글자 길지만 읽는 부담은 훨씬 작다.
    문장인지 아닌지가 판정 기준이므로 종결어미를 본다.

---

## Phase 10 — 나라 칸의 왼쪽 문구를 진짜 sticky로 (2026-09-08 추가 요청 ⑤) ✅

오너 요청: *"2~6 슬라이드 좌측에 있는 문구는 6번에서 7번으로 넘어갈 때 사라지고 그 전까지는
그 위치에 sticky 되게 만들어 달라."* 이 요청이 `spec.md`의 `FR-002c`와 `SC-015`가 되었다.

⚠️ **그전 구현은 sticky가 아니었다.** 칸마다 같은 문구를 다시 그리고 있었고, 가만히 보면 붙어
있는 것 같지만 **칸이 넘어가는 동안 그 문구도 함께 움직였다** — 칸마다 자기 사본을 갖고 있으니
스크롤을 타는 것이 당연하다. `StickySection`의 `lg:sticky`는 칸 안에 스크롤이 없어 발동조차
하지 않았다.

- **T100** ✅ `spec.md`에 `FR-002c`·`SC-015`를 더한다.
- **T101** ✅ `CountryTour`를 `StickySection` 다섯 번 호출에서 **두 열 상자 하나**로 바꾼다.
  왼쪽에 문구 하나(`lg:sticky lg:top-0 lg:h-svh lg:self-start`), 오른쪽에 다섯 칸.
  **붙는 범위를 구조가 정하는 것이 이 변경의 요점이다** — 컨테이닝 블록이 다섯 칸 전체
  높이이므로 다섯째 칸이 끝나는 순간 저절로 떠난다. 사라지는 시점을 계산하지 않는다.
- **T102** ✅ 진행 표시를 하나로 줄인다. `active` 하나가 그 목록의 강조를 정한다.
- **T103** ✅ `LandingPage.test.tsx`에 세 단언을 더한다 — 문구가 **한 번만** 그려진다,
  붙는 상자가 나라 다섯 칸을 전부 품고 흐름 칸은 품지 않는다, `aria-current`가 하나다.
  문구를 칸마다 복제해 첫 단언이 빨개지는 것을 확인했다.

---

## Phase 11 — 나라 칸 배치 (2026-09-08 추가 요청 ⑥) ✅

오너 요청: *"`토픽 N건` 텍스트를 우측으로 빼서 `[국가] ← [텍스트]`로 배치해 달라. 좌측 텍스트
하단의 스크롤 안내는 제거해 달라."*

- **T110** ✅ `spec.md`의 `FR-002c`·`FR-004`에 배치를 적고 `SC-016`을 더한다.
- **T111** ✅ `CountryPanel`에서 이름과 건수를 **한 줄의 양 끝**으로 옮긴다
  (`flex-wrap items-baseline justify-between`). 건수 크기를 이름과 같은 단계로 내린다 —
  한 줄에 서면 둘의 크기가 서로를 기준으로 읽힌다.
- **T112** ✅ 왼쪽의 스크롤 안내를 제거하고 `copy.ts`의 `COUNTRY_SECTION.hint`를 걷는다.
  **히어로가 이미 같은 말을 한다** — 붙어 있는 문구라 다섯 칸 내내 남는 것이 더 문제였다.
  `SectionHead`의 `hint` prop도 쓰는 곳이 없어져 함께 걷었다(쓰이지 않는 단계를 남기지
  않는다 — `AGENTS.md §10`).
- **T113** ✅ `LandingPage.test.tsx`에 두 단언을 더한다 — 이름과 건수가 `justify-between`인
  한 줄에 함께 있다, `스크롤을 내리면`이 문서에 없다. 건수를 다시 아래로 내려 첫 단언이
  빨개지는 것을 확인했다.

---

## Phase 12 — 인디케이터 겹침과 나라 칸의 자리 (2026-09-08 추가 요청 ⑦) ✅

오너 요청: *"국가명과 뉴스 보기 버튼도 건수와 같이 옮겨 달라. 인디케이터와 겹쳐서 안 보이니
지구본 기준 중앙에서 오른쪽에 위치시켜 달라."*

⚠️ **겹침은 나라 칸만의 문제가 아니었다.** 흐름·판단·랭킹 칸도 오른쪽 끝까지 내용을 두고
있어서 같은 자리에서 가려진다. 나라 칸만 고치면 세 칸이 같은 결함을 그대로 갖는다.

- **T120** ✅ `spec.md`의 `FR-004`에 셋이 한 덩어리로 중앙 오른쪽에 선다는 것을,
  `FR-017`에 **인디케이터 여백 규칙**을 적고 `SC-016`·`SC-017`을 더한다.
- **T121** ✅ `CountryTour`의 두 열을 `lg:grid-cols-2`로 바꾼다. 상자가 뷰포트 가운데
  정렬이므로 **오른쪽 열의 시작이 곧 지구본의 중앙**이다. 왼쪽 문구의 글자 폭은 그 열 안에서
  `lg:max-w-[22rem]`으로 묶는다.
- **T122** ✅ 이름·건수 크기를 `wide`에서만 한 단계 키운다. 열이 절반이라 `lg`에서 `text-5xl`은
  이름만으로 폭을 다 쓰고 건수가 아래로 접힌다.
- **T123** ✅ `StickySection`과 나라 칸의 오른쪽 열에 `lg:pr-40`을 준다 — **비워야 하는 폭은
  가장 긴 인디케이터 라벨이 정한다.** 그래서 라벨을 여섯 글자 안으로 줄였다
  (`판단 과정으로 줄 세우기` → `랭킹` 등).
- **T124** ✅ 히어로 카드는 폭을 42rem으로 줄인다. **가운데 정렬을 지켜야 하므로 여백으로는
  풀 수 없다** — 오른쪽에만 여백을 주면 카드가 왼쪽으로 밀린다.
- **T125** ✅ 단언 셋을 더한다 — 나라 칸이 `lg:grid-cols-2`다, 네 칸이 모두 `lg:pr-40`을
  비운다, 인디케이터 라벨이 여섯 글자 이하다. 여백을 지우고 라벨을 길게 되돌려 각각
  빨개지는 것을 확인했다.

---

## Phase 13 — 나라 칸을 한 박스로 (2026-09-08 추가 요청 ⑧) ✅

오너 요청: *"국가코드·국가명 + 토픽수 + 버튼을 하나의 박스로 묶어서 세로로 정렬해 달라."*

- **T130** ✅ `CountryPanel`을 `Surface` 하나로 묶고 국기·이름 · 건수 · 링크를 세로로 쌓는다.
  폭을 `max-w-[26rem]`으로 묶는다 — **박스가 열 전체를 쓰면 지구본을 가로로 덮고**, 그러면
  표면으로 묶어서 얻은 것이 사라진다. 이 칸의 1급은 지구본이다.
- **T131** ✅ 이름·건수 크기를 `wide`에서만 키운다. 박스 폭이 26rem이라 `lg`(1024)에서
  `text-5xl`은 이름 한 줄이 그 폭을 거의 다 쓴다.
- **T132** ✅ 이전 배치를 못박아 둔 단언을 박스 단언으로 바꾼다(`glass`·`flex-col`·`max-w`).
  - **이 자리의 `FR-014` 예외가 사라졌다.** 표면이 없던 동안에는 지형의 밝은 쪽과 어두운 쪽에서
    `text-ink`가 각각 AA를 넘는다는 계산이 근거였는데, `glass`가 뒤를 흐려 주므로 그 계산이
    필요 없어졌다. **규칙을 우회한 자리가 하나 줄었다.**

---

## Phase 14 — 첫 칸의 지구본과 히어로 (2026-09-09 추가 요청 ⑨) ✅

오너 요청: *"히어로 섹션이 카드로 묶인 것은 맞지만 굳이 카드에 배경을 넣지 않아도 된다. 첫
슬라이드에서는 지구본이 바텀에서 70% 정도 아래가 가려져 있고 국가별 토픽을 설명할 때 위로
올라오게 만들어 달라. 시드 천만원 화면에 넣지 마라. 버튼 디자인도 조금 더 신경 써 달라."*

⚠️ **앞의 둘은 한 쌍이다.** 표면을 깔던 이유는 장식이 아니라 지형 위의 대비이므로(FR-014),
지구본을 내려 글자 뒤에 오지 않게 만드는 것이 표면을 뺄 수 있는 조건이다. 하나만 하면
첫 화면이 무너진다.

- **T140** ✅ `engine.ts`에 `GLOBE_PEEK`(0.3)과 `fitProjection`의 `sink`를 더한다. 남는 몫을
  **지름 기준**으로 잡는다 — 화면 높이로 재면 세로가 짧은 화면에서 남는 띠가 지구본 크기와
  무관하게 달라진다. 스토어에 `globeSunken`, `step()`에 매 프레임 다가가는 `sink`를 둔다.
- **T141** ✅ `HeroGlobeSink`를 신설한다(아무것도 그리지 않는다). 첫 칸을 `threshold: 0.5`로
  관찰해 목표만 켜고 끄며 **떠날 때 되돌린다.**
- **T142** ✅ 히어로에서 `glass`와 반경·패딩을 걷고 **맨몸 글자를 1급 색으로** 올린다.
  음영진 지형 위에서 `ink-dim`은 2.69:1이고 `ink`는 5.39:1이다.
- **T143** ✅ `copy.ts`의 사실 한 줄에서 시드 금액을 뺀다(`5개국 · 6업종`). `SEED_KRW`와
  `formatKrw` 임포트를 지운다.
- **T144** ✅ `ui/Button`에 `xl` 한 단계를 더하고 세 변형에 hover와 press를 붙인다.
  **`/90`으로 옅게 하지 않는다** — 밝은 배경에서는 흰 글자가 진홍에서 4.51:1까지 떨어진다.
  `brightness-95`는 반대 방향이라 대비가 오히려 오른다.
- **T145** ✅ 테스트 21건 — `fitProjection`의 잠김 기하 5, 스토어 3, `HeroGlobeSink` 5,
  랜딩 8. 가드를 여섯 가지로 부숴 각각 그 단언만 빨개지는 것을 확인했다.
  - ⚠️ **화면 단위 테스트가 `HeroGlobeSink`의 정리를 지켜 주지 못했다.** 떠날 때
    `leaveStage()`도 같은 값을 비우므로 정리를 지워도 초록으로 남는다. 그래서 **컴포넌트를
    따로 세우는 테스트 파일**을 만들었다. 겹이 둘인 것은 의도지만 각자의 몫은 각자 본다.
  - ⚠️ **보조 CTA의 글자를 1급으로 올리려던 것은 되돌렸다.** `text-ink`와 `text-ink-dim`은
    특이도가 같고 생성된 CSS에서 `.text-ink`가 먼저 오므로 덧붙인 클래스가 **조용히 무시된다.**
    실제 CSS를 확인하고 지웠다.

---

## Phase 15 — dev 병합과 둘러보기 인계 (2026-09-09) ✅

`dev`가 22커밋 앞서 있었고 그중 `feat(001) 둘러보기`(S15P21E103-168)가 **첫 화면이 지구본이라는
전제**로 만들어져 있었다.

- **T150** ✅ 충돌 셋을 푼다 — `app/page.tsx`(랜딩 유지 + `data-tour="countries"`를 옮겨 간
  `app/news/page.tsx`로), `app/layout.tsx`(`ShellFrame` + `TutorialOverlay` 둘 다),
  `AccountMenu.tsx`(주석 — `/`의 뜻이 뉴스에서 랜딩으로 바뀌었다).
- **T151** ✅ `lib/tutorial/steps.ts`의 `TOUR_AREA.globe`를 `/`에서 **`/news`**로 옮긴다.
  고치지 않으면 1·2단계가 가리킬 대상을 찾지 못하고 오버레이가 뒷 단계로 건너뛰어
  **둘러보기가 조용히 3단계부터 시작한다.** 화면은 멀쩡해 보인다.
- **T152** ✅ 마지막 단계가 돌려보내는 곳을 `/news`로 옮긴다 — 둘러보기를 마친 사람을 소개
  화면으로 보내면 방금 본 것을 다시 소개받는다.
- **T153** ✅ **여는 조건은 건드리지 않는다.** 경로가 아니라 로그인 여부이므로 랜딩에서 열리되
  1단계의 구역이 `/news`라 `active`가 거짓이 되어 아무것도 그리지 않는다. `pathname === "/"`를
  조건에 넣는 안은 기각했다 — "언제 여는가"와 "어디서 보이는가"가 두 곳으로 나뉜다.
- **T154** ✅ `data-tour` 앵커 일곱 개가 모두 남아 있는지 대조한다.

---

## Dependencies

- Phase 0(스펙)은 코드 MR의 선행 조건이다(헌법 I).
- Phase 1은 독립이고 이것만으로 배포 가능하다.
- Phase 2·3은 서로 독립이며 Phase 4의 선행 조건이다.
- Phase 4의 T046은 T040~T045 전부에 의존한다.
- Phase 5는 마지막이다.
- Phase 6~15는 착수 뒤에 들어온 요청과 병합이다. 앞의 Phase를 되돌리지 않고 그 위에 얹는다.
- **Phase 0b는 코드가 먼저 간 결정을 문서에 싣는 것이다.** 헌법 I이 요구하는 순서와 반대이므로
  같은 docs MR에서 함께 닫는다 — 코드 MR(!251)이 먼저 머지된 상태를 문서가 뒤따라간다.
