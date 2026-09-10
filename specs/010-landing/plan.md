# Implementation Plan: 펭귄밀크 랜딩 화면 — 스크롤로 읽는 서비스 소개 (010-landing)

**Branch**: `docs-S15P21E103-<번호>-spec-010-landing` (스펙 디렉터리 `010-landing`) | **Date**: 2026-09-08 | **Spec**: [spec.md](spec.md)

**Baseline**: `origin/dev` **`f1d7bc8`** (2026-09-08 fetch) — `feat(005): 뉴스 첫 화면에 오늘의 헤드라인과 랭킹 미리보기를 세운다` 머지분. 아래 경로와 재사용 대상은 전부 이 커밋에서 확인했다.

**Input**: Feature specification from `/specs/010-landing/spec.md`

## Summary

`/`를 서비스 소개 화면으로 바꾸고 뉴스 화면을 `/news`로 옮긴다. 소개는 읽고 끝나는 문장이 아니라
**스크롤을 내리는 동안 여섯 칸이 한 번에 하나씩 넘어가는 서술**이다. 지구본은 **여섯 칸 내내
무대에 있고**(2026-09-11 요청 ㉘ — 두 칸에서 다섯 칸으로, 다시 여섯 칸으로 늘었다) 나라 칸에서
고른 나라를 정면으로 돌려 보인다. **첫 칸에서는 화면 아래로 잠겨 지름의 30%만 남고**(FR-003a)
**나라 칸에서는 왼쪽으로 비켜선다**(요청 ㉕) — 그 칸의 주어는 소개 문구이고, 나라 칸에서
올라오는 순간이 지구본이 주어가 되는 자리다. ⚠️ 이 문장은 칸이 열이던 때 "일곱째 칸부터 흐린
배경으로 물러난다"고 적혀 있었다 — 칸 수가 여섯으로 줄고(요청 ⑲) 무대가 전부가 된 뒤로 두 번
낡았던 자리다.
백엔드 변경은 없고 새 의존성도 없다.

기술 접근 열 가지:

1. **지구본은 이미 있는 것을 그대로 쓴다.** `lib/globe`의 엔진·별 배경·정면 회전(`focus`)·
   렌더러가 전부 005의 산출물이고 랜딩은 그것을 조작하는 얇은 층만 더한다. 새 그래픽
   라이브러리를 넣지 않는다(헌법 V). React Bits 같은 배경 컴포넌트 모음도 넣지 않는다 —
   대부분 어두운 배경을 전제로 만들어져 있어 라이트 토큰(`--color-void: #f2f6fd`)과 맞지
   않고, `frontend/AGENTS.md §11`이 다크를 금지한다.
2. **연출의 시작 신호만 스크롤에서 받는다.** `IntersectionObserver`로 절이 화면에 들어온
   순간을 잡고, 그 뒤의 진행은 시간 기반이다. 스크롤 위치에 매 프레임 묶는 방식은 두 가지
   이유로 기각했다 — 지구본 엔진이 이미 rAF 루프를 돌리는데 스크롤 핸들러가 매번 레이아웃을
   읽으면 둘이 경쟁하고, 스크롤을 멈추면 재생 중인 장면이 그 자리에서 멈춘다.
3. **랜딩에는 지구본 조작판을 얹지 않는다.** `components/news/GlobeStage.tsx`의 판은 뷰포트를
   덮고 `touch-none`(`touch-action: none`)을 걸어야 드래그를 받는데, 스크롤로 읽는 화면에서는
   그것이 **좁은 폭에서 스크롤을 막는다.** 지구본이 조작 대상이 아니게 되면 키보드 대체
   경로도 필요하지 않다 — 지구본이 말하는 것이 전부 본문 텍스트에 있다(spec FR-005).
4. **나라를 비출 때 `select()`를 쓰지 않는다.** `selectedCountry`가 차면 엔진이 브리핑 패널
   자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다(005 FR-033·035). 랜딩에는
   패널이 없으므로 회전과 강조만 필요하다. 스토어에 `spotlight`를 새로 두어 `focusLonLat`만
   갱신하면, 엔진의 기존 구독(`engine.ts` `useGlobeStore.subscribe`)이 0.6초 감속 회전을
   그대로 걸어 준다.
5. **칸은 sticky 두 열이다**(2026-09-08 추가 요청). 왼쪽에 그 칸의 제목·설명·요약을 붙여 두고
   오른쪽 열만 흐르게 한다. `min-h-svh` 상자에 카드 한 장을 가운데 놓는 방식은 기각했다 —
   소개할 것이 여러 칸인데 스크롤을 내리는 동안 화면의 대부분이 빈 채로 지나간다. 이 배치는
   **문서가 스크롤을 소유한다는 결정**(001 FR-032)에 기대고 있다: 콘텐츠 영역을 자체 스크롤
   컨테이너로 만들면 `sticky`의 기준이 그 상자가 되어 뷰포트가 아니라 상자 안쪽 끝에 붙는다.
6. **랜딩은 전역 내비를 그리지 않는다**(2026-09-08 추가 요청 · 001 FR-030 정정). 판단은
   `shell/navItems.ts`의 `hidesGlobalNav()`가 하고 `shell/ShellFrame`이 읽는다 — 화면이 자기가
   내비를 끄지 않으므로 001 FR-030의 목적(화면이 셸을 손대지 않는다)은 그대로다. **레일을
   렌더하지 않는 것이 중요하다**: 레일 안에서 이른 반환을 하면 훅은 그대로 돌아 랜딩에서
   환율 조회가 나간다.
7. **칸을 넘기는 것은 CSS 스크롤 스냅이다**(2026-09-08 추가 요청 ②). fullpage.js 같은
   라이브러리를 넣지 않는다(헌법 V) — `scroll-snap-type: y mandatory` 한 줄로 되는 일이고,
   라이브러리로 스크롤을 가로채면 키보드 `PageDown`과 브라우저의 스크롤 복원을 잃는다.
   선언은 문서 루트에 붙고(001 FR-032) 랜딩을 떠날 때 지운다.

   ⚠️ **앞 단계의 "스크롤 스냅을 쓰지 않는다"는 근거가 틀렸다.** 지구본 캔버스는 `fixed`라
   스크롤을 타지 않으므로 스냅과 부딪히지 않는다. 실제 위험은 **칸이 뷰포트보다 길 때
   `mandatory`가 그 아래쪽을 못 보게 가둔다**는 것이고, 세로 699px 이하에서 스냅을 끄는
   방식으로 막았다.
8. **첫 칸에서 지구본을 아래로 내리는 것은 투영의 중심을 옮기는 일이다**(2026-09-09 추가 요청
   ⑨ · FR-003a). 캔버스에 CSS 변환을 걸지 않는다 — 그러면 그려지는 자리와 눌리는 자리가
   어긋난다(005가 이미 겪은 자리다). `fitProjection`이 남는 몫을 **지름 기준**으로 계산하고,
   엔진이 `panelInset`·`fill`과 같은 지수 감쇠로 매 프레임 그 목표에 다가간다. 관찰자는
   **목표만 켜고 끈다**(`HeroGlobeSink`) — 스크롤 위치에 매 프레임 묶으면 rAF 루프와 경쟁한다.

   ⚠️ **표면을 걷는 것과 한 쌍이다.** 표면을 깔던 이유는 대비이므로(FR-014), 지구본을 내려
   글자 뒤에 오지 않게 만드는 것이 표면을 뺄 수 있는 조건이다. 하나만 하면 첫 화면이 무너진다.
9. **둘러보기의 첫 구역을 함께 옮긴다**(FR-019 · 001 FR-035·043). `dev`의 둘러보기가
   `pathname === "/"`를 지구본 구역으로 두고 있어, 그 자리를 랜딩이 가지면 1·2단계가 가리킬
   대상을 찾지 못하고 오버레이가 뒷 단계로 건너뛴다. **여는 조건은 건드리지 않는다** —
   경로가 아니라 로그인 여부이므로 랜딩에서 열리되 구역이 맞지 않아 아무것도 그리지 않고,
   지구본에 들어서는 순간 모습을 드러낸다.
10. **실제 데이터는 공개 조회 둘뿐이다.** 국가별 오늘 토픽 건수(`useNewsGlobe`)와 오늘의
   헤드라인(`useNewsHeadlines`). 둘 다 비로그인에 열려 있고 뉴스 화면과 쿼리 키를 공유하므로
   `/news`로 넘어갈 때 캐시가 이미 따뜻하다. 랭킹 미리보기(`RankingPreviewCard`)는
   로그인과 닉네임 확정을 요구해 쓰지 않는다 — 아무것도 누르지 않은 방문자에게 로그인
   다이얼로그가 뜨면 001 FR-007 위반이다.

**이 plan이 만드는 산출물**: `plan.md`, `tasks.md`, `quickstart.md`(수동 시나리오).

**이 plan이 만들지 않는 것**: `contracts/` — 랜딩은 새 경로를 만들지 않고 005의 공개 조회 둘을
소비만 한다. `data-model.md` — 새 엔티티가 없고 랜딩이 소유하는 것은 예시 상수 하나다.
`research.md` — 미결이 없다.

## Technical Context

**Language/Version**: Frontend **TypeScript 5 / Next.js 15 (App Router) / React 19 / Tailwind CSS 4**.
백엔드 변경 없음.

**Primary Dependencies**: **새 의존성 없음.** 연출은 브라우저의 `IntersectionObserver`,
`requestAnimationFrame`, CSS 전환으로 만들고, 지구본은 이미 설치된 `d3-geo`·`topojson-client`·
`zustand`를 그대로 쓴다.

**Storage**: 없음. 랜딩은 읽기만 하고 그 읽기도 005의 훅을 지난다.

**Testing**: vitest — 스토어의 `spotlight` 전이, `shouldAutoSpin`의 새 조건, 카운트업 훅의
동작 줄이기 처리, 랜딩 화면의 보호 API 미호출. 화면 흐름은 [quickstart.md](quickstart.md)
수동 시나리오(헌법 IX). **돈 경로 아님** — 주문·지갑·랭킹·환율을 건드리지 않는다.

**Target Platform**: Docker Compose `core` 프로파일. 브라우저는 데스크톱과 모바일 둘 다이고,
**모바일에서의 스크롤 가능 여부가 이 화면의 판정 기준 하나다**(spec SC-003).

**Project Type**: web application — `frontend/`만.

**Performance Goals**: 첫 화면의 제목과 CTA는 자바스크립트를 기다리지 않는다(spec SC-001).
지구본은 1회전 90초를 그대로 유지하고, 연출이 추가되어도 rAF 프레임 예산을 늘리지 않는다 —
새 rAF 루프는 카운트업 하나이고 목표치에 닿으면 스스로 멈춘다.

**Constraints**: 새 FR·새 엔티티 금지(헌법 I) · **의미색을 장식으로 쓰지 않는다**
(`frontend/AGENTS.md §1`) · 라이트 전용, `dark:` 금지(§11) · z 값은 `screens.md §3` 표에서만
(§7) · 예시 숫자의 요율 출처는 `spec/plan.md §14` 하나(헌법 추가 제약) · 비로그인에게 보호
API 금지(001 FR-007)

**Scale/Scope**: 화면 1(S12) · 칸 9 · 새 컴포넌트 10 · 새 훅 4 · 옮기는 파일 1 · 셸을 나누는
파일 2(`layout.tsx` → `ShellFrame`) · 경로 문자열을 고치는 파일 6 · 고치는 테스트 7

## Constitution Check

*GATE: Must pass before implementation.* — 헌법 **1.0.2**(2026-08-28) 기준.

| 원칙 | 판정 | 근거 |
| --- | --- | --- |
| **I 스펙이 진실** | **예** | 이 기능은 `screens.md §4` 화면 목록에 없던 화면이라 **스펙을 먼저 고친다.** Cushion `spec/screens.md`(§3·§4)와 `spec/features.md §1`, 그리고 005 `FR-028`·001 `FR-030`의 정정을 **이 docs MR에서 함께** 처리하고 코드 MR은 그 뒤에 올린다. 코드 MR에 `spec.md` 변경을 섞지 않는다 |
| **II 정보 위계** | **예** | 랜딩에 3급 재무 지표가 없다. 형제 규칙은 지킨다 — 지구본 위에 얹히는 글자는 표면을 가져 대비 4.5:1을 유지하고(spec FR-014), 예시 숫자에 의미색을 쓰는 자리는 손익 하나이며 `lib/tone`을 지난다 |
| **III 환율 단일 통과** | **N/A** | 랜딩에 환산 지점이 없다. 예시 비용은 **미리 계산된 원화 상수**이고 화면에서 요율을 곱하지 않는다(spec FR-010). `useFx()`를 부르지 않는다 |
| **IV LLM 격리** | **예** | 랜딩은 언어 모델을 부르지 않는다. 세 번째 절의 헤드라인 제목은 배치가 미리 만든 텍스트를 읽기만 한다(005 FR-014와 같은 경로) |
| **V 단순성** | **예** | **새 의존성 0.** 스크롤 연출 라이브러리(GSAP·Framer Motion)와 배경 컴포넌트 모음(React Bits와 그것이 요구하는 `ogl`·`three`)을 전부 기각했다. 지구본에 더하는 것은 스토어 필드 하나와 액션 하나, 선언적 훅 하나다 |
| **VI 2차 확장 대비** | **예** | DB를 건드리지 않는다. 2차에서 절을 더하거나 순서를 바꾸는 일은 `app/page.tsx`의 배치와 `landing/copy.ts`의 문구만 고치면 된다 |
| **VII 인증·개인정보** | **예** | 랜딩은 사용자 식별 정보를 읽지 않는다. 보호 API를 부르지 않으므로 `auth:required` 오발이 없다(spec FR-008·SC-002). 로그인 주소는 001의 `lib/loginHref`가 만든다 — 다만 `useLoginHref()`(지금 경로)가 아니라 `loginHref("/news", "")`다. 지금 경로를 실으면 로그인을 마친 사람이 소개 화면으로 되돌아온다(spec FR-011·013) |
| **VIII 용어** | **예** | 화면 문구는 `뉴스`·`토픽`만 쓴다. 새 스토어 필드 이름은 `spotlightCountry`이고 `mode`를 쓰지 않는다(`glossary.md §8` 금지어) |
| **IX 테스트** | **예**(돈 경로 아님) | 주문·지갑·랭킹·환율을 건드리지 않으므로 테스트 선행 의무는 없다. 단 **조용히 깨지는 셋은 단위 테스트를 먼저 쓴다** — `spotlight`가 `selectedCountry`를 건드리지 않는다는 것(건드리면 지구본이 밀리는데 화면은 그럴듯하다), `leaveStage`가 새 필드를 비운다는 것(안 비우면 다음 화면이 물려받는다), 비로그인에게 보호 API를 부르지 않는다는 것(호출은 눈에 보이지 않는다) |

**Complexity Tracking**: 위반 없음 — 표는 비어 있다(헌법 Governance).

## 설계 결정과 기각한 대안

### 왜 조작판을 두지 않는가 (spec FR-005)

`GlobeStage`는 `fixed inset-y-0 ... touch-none`인 투명한 판이다. 이 판을 랜딩에 두면 좁은
폭에서 히어로 전체가 스크롤을 먹지 않는 영역이 된다. 검토한 대안은 셋이다.

| 대안 | 왜 택하지 않았나 |
| --- | --- |
| 판에 `touch-action: pan-y`를 준다 | 세로 스크롤은 살지만 세로 드래그로 지구본을 위아래로 돌리는 조작(005 FR-002)이 죽는다. 같은 컴포넌트가 화면에 따라 다른 조작을 갖게 되어 뉴스 화면의 규칙이 흐려진다 |
| 판을 히어로 상자 크기로 줄인다 | 캔버스는 뷰포트를 채우므로 판과 그림의 좌표가 어긋난다. 지구본의 아래쪽 절반이 눌리지 않는다 |
| 데스크톱에서만 판을 얹는다 | 폭으로 조작 가능성이 갈리면 같은 화면을 설명하는 문장이 둘이 된다. 그리고 랜딩에서 지구본을 돌릴 수 있어야 할 이유가 없다 — 돌리는 즐거움은 `/news`가 갖는다 |

### 왜 시간 기반인가 (spec FR-002)

CSS `animation-timeline: view()`는 스크롤 위치에 연출을 묶는 표준 방법이지만 2026-09 기준
사파리와 파이어폭스에서 동작하지 않는다. 폴리필이나 `scroll` 핸들러로 흉내내면 위의 rAF 경쟁
문제가 돌아온다. 시작 신호만 받는 방식은 지원 범위가 넓고, 절이 한 번 재생되고 남는다는
요구(FR-002)와도 맞는다.

### 왜 숨김에 조건을 둘 붙였는가 (spec FR-006·FR-007)

진입 연출은 `opacity: 0`에서 시작하는데, 그 상태가 최종 상태로 남으면 **내용이 통째로
사라진다.** 그래서 숨김 규칙에 조건을 둘 붙였다.

1. `@media (prefers-reduced-motion: no-preference)` — 동작 줄이기를 켠 사용자에게는 아무것도
   숨지 않는다(FR-007).
2. `[data-reveal-ready]` — `LandingRoot`가 클라이언트에서 붙이는 표시다. 자바스크립트가 실행되지
   않거나 `IntersectionObserver`가 없으면 이 표시가 없으므로 역시 숨지 않는다.

**훅마다 폴백을 두는 방식은 기각했다.** 관찰자가 없을 때 `setShown(true)`를 effect 본문에서
부르는 형태가 되는데, 그건 렌더를 한 번 더 돌리고 `react-hooks/set-state-in-effect`가 잡는다
(`frontend/AGENTS.md §8`이 금지하는 바로 그것이다). 판단을 CSS 한 곳으로 옮기면 훅은 관찰
결과만 다루면 된다.

**깜빡임은 화면에 보이지 않는다.** 표시가 붙기 전 한 프레임 동안 아래쪽 절이 이미 보이는
상태인데, 그 절들은 전부 첫 화면 아래에 있다. 첫 화면(히어로)은 관찰자를 쓰지 않고
`animate-rise-in`으로 스스로 올라온다(FR-006).

### 왜 셸을 `ShellFrame`으로 나눴는가 (spec FR-016)

랜딩에서 내비를 렌더하지 않으려면 경로를 알아야 하고, 그 판단은 `usePathname`을 요구하므로
클라이언트에서만 할 수 있다. `layout.tsx`를 클라이언트로 내리면 문서 골격(`html`·`body`·
포털 뿌리)까지 함께 내려간다. 그래서 **셸의 골격만** 클라이언트 컴포넌트로 떼어 냈고,
`children`은 그 안을 서버 렌더된 그대로 통과한다.

새로 클라이언트로 내려간 것은 감싸는 `div` 셋이 전부다 — 레일과 탭 바는 이미 `usePathname`을
쓰는 클라이언트 컴포넌트였다.

## Project Structure

### Documentation (this feature)

```
specs/010-landing/
├── spec.md
├── plan.md      (이 문서)
├── tasks.md
└── quickstart.md
```

### Source Code (repository root)

```
frontend/src/
├── app/
│   ├── page.tsx                        ← 랜딩(서버 컴포넌트로 교체)
│   ├── landing.css                     ← 랜딩 전용 CSS(하늘 · 스크림 · 연출 · 스냅 · 가림막). globals.css가 @import한다(2026-09-10)
│   └── news/
│       ├── page.tsx                    ← 옮겨 온 뉴스 화면(내용 그대로)
│       └── layout.tsx                  ← metadata
├── components/
│   ├── landing/                        ← 신설
│   │   ├── landingPages.ts             ← 칸 목록의 단일 출처(스냅 순서 · 인디케이터)
│   │   ├── LandingIndicator.tsx        ← 어디쯤 왔는지. `#id` 앵커 링크다
│   │   ├── LandingSection.tsx          ← 칸 껍데기(한 화면 · snap-start · 이름 · 프레임 · 스크림) + SectionHead·SectionLead. 여섯 칸이 쓴다(2026-09-10)
│   │   ├── StickySection.tsx           ← 두 열 배치(왼쪽 말 · 오른쪽 내용). LandingSection 위에 선다
│   │   ├── CardHead.tsx                ← 카드 제목 + `예시` 배지(2026-09-10)
│   │   ├── LandingHero.tsx
│   │   ├── CountryTour.tsx
│   │   ├── NewsToStock.tsx             ← 이름·한 줄·세 단계만. 헤드라인 카드와 IndustryBars는 2026-09-10에 걷어 냈다
│   │   ├── JudgementScene.tsx
│   │   ├── RankingScene.tsx
│   │   ├── LandingCta.tsx
│   │   ├── LandingRoot.tsx           ← 문서에 켜는 표시 둘(reveal-ready · landing-snap)
│   │   ├── useReveal.ts
│   │   ├── useCountUp.ts
│   │   ├── useSequence.ts              ← 값이 단계를 따르는 곳만. 보이기만 차례로면 revealStagger(CSS 지연)
│   │   ├── motion.ts
│   │   ├── copy.ts
│   │   └── demoScenario.ts
│   └── shell/
│       ├── ShellFrame.tsx              ← 신설. 내비를 렌더할지 여기서 정한다
│       └── navItems.ts                 ← 뉴스 항목의 목적지 · hidesGlobalNav
└── lib/globe/
    ├── store.ts                        ← spotlight 추가
    ├── engine.ts                       ← shouldAutoSpin·강조 목록
    └── useGlobeStage.ts                ← 신설
```

## 남은 판단

- **지구본의 진하기 전환을 부드럽게 할지 여부.** `engine.ts`의 `layer()`에 `transition:
  opacity`를 한 줄 넣으면 무대와 배경 사이 전환이 매끄러워진다. 다만 뉴스 화면의 진입·이탈에도
  같이 걸리므로 005의 조항으로 다뤄야 한다. 1차는 넣지 않는다.
- **`spec/features.md`의 새 GL ID 번호.** 현재 문서의 마지막 번호를 확인한 뒤 정한다.
