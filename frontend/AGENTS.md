# 펭귄밀크 프론트엔드 규칙

**스펙은 여기 없다.** 화면 설계·토큰 값·상태 문구의 진실은 Cushion `penguin-milk/spec/screens.md`,
원칙은 `constitution.md`다. 이 문서는 **그것을 코드로 옮기는 방법**만 담는다.

규칙이 낡았다고 판단되면 고치는 게 맞다 — 다만 고치기 전에 알린다.

---

## 만들기 전에 — **있는 것부터 찾는다** ★

1. **아래 표에서 찾는다.** 버튼·칩·배지·카드·빈 상태·스켈레톤·목록 행은 이미 있다.
2. 비슷한 게 있으면 **variant를 늘린다.** 새 파일을 만들지 않는다(§10).
3. 없으면 만든다. 어디에 둘지는 §10이 정한다.

> **어기면**: 같은 것이 화면마다 갈린다. 실제로 나왔던 것 — 활성 칩 배경 3종, 다이얼로그
> 취소 버튼 테두리 2종, 국가 배지 tint `/10`과 `/15`, 스켈레톤 농도 `/30`과 `/20`.
> 하나를 고쳐도 나머지가 낡고, 어느 쪽이 정본인지 코드만 봐서는 알 수 없다.

### `components/ui/` — 모양만 아는 것

| 만들려는 것 | 쓸 것 | variant |
| --- | --- | --- |
| 버튼 | **`Button`** | `variant` primary·danger·outline / `size` xs·sm·md·lg / `shape` rounded·pill / `fullWidth` |
| 버튼처럼 보이는 `<a>`·`<Link>` | **`buttonClass()`** | 같음. `<button>`으로 감싸지 않는다 — 새 탭·주소 복사가 사라진다 |
| 고르는 칩·탭 | **`Chip`** | `size` xs·sm·compact·md·lg / `idle` plain·outline·filled / `active` / `role="tab"` |
| 목적지가 있는 칩 | **`ChipLink`** | 같음. 선택 상태가 없다 |
| 못 누르는 표시 | **`Badge`** | `tone` neutral·outline·soft·nested·up·down·mixed / `size` sm·md / `shape` pill·rounded |
| 목적지가 있는 배지 | **`BadgeLink`** | 같음. 선택 상태가 없다 — 토글이 아니라 이동이다. 업종 뱃지가 S6으로 간다 |
| 국가 배지 | **`CountryBadge`** | tint는 **10%** 고정(`screens.md §2-8`) |
| 카드·패널 껍데기 | **`Surface`** | `radius` sm·md·lg / `pad` none·sm·md·lg·xl / `as` |
| 제목이 붙은 섹션 카드 | **`SectionCard`** | `title` + 위 두 가지 |
| 로딩 자리 | **`Skeleton`** | `radius` md·lg·full. 색은 `line-faint/30` 하나 |
| "없음" 안내 | **`EmptyState`** | `align` center·start / `message` `hint` `actions`. 문구는 `screens.md §7`에서 가져온다 |
| 라벨-값 한 쌍 | **`Stat`** | `layout` stack·inline. `<dl>` 안에 둔다 |
| 왼쪽 라벨 · 오른쪽 금액 | **`AmountRow`** | `emphasis`(합계 줄) |
| 비율 막대 | **`Meter`** | `size` sm·md |
| 현금 + 업종 자산 구성 | **`AssetMix`** | variant 없음 — 누적 막대 한 줄 + 색 점 범례. 조각을 짚으면(호버·포커스) 비중과 금액을 읽어 준다. **지갑(S10)·포트폴리오(S9)·뉴스 화면 지갑 카드(S1) 셋이 같은 것을 쓴다.** 보유 없는 업종은 조각도 범례도 없다 |
| 구분선 있는 목록 행 | **`DataRow`** | `divider` bottom·top / `href` — 주면 **줄 전체**가 링크가 된다(안에 링크를 또 두지 않는다) |
| 카드 안 링크 행 | **`LinkRow`** | `align` center·baseline |
| 화면 첫 줄의 나가는 길 | **`BackLink`** | `href` + 문구 / `history` — 온 길로 되돌아간다. **`href`는 그래도 필수다**: 주소로 직접 열었거나 새 탭이면 돌아갈 자리가 없어 눌러도 아무 일이 없는 버튼이 된다 |
| 확인 항목 4개 | **`SawChecklist`** | — |
| 호버·포커스에 뜨는 말 | **`Tooltip`** | `placement` top·right / `variant` line·block / `open`(위가 열림을 가질 때) / `anchorStyle`(감싸는 상자가 폭을 가져야 할 때 — 자산 구성 막대의 조각) |
| 커서를 따라다니는 말 | **`CursorTooltip`** | `variant`. 붙을 **요소**가 없을 때만 — 지금은 지구본 국가 툴팁 하나 |

### `components/stock/` — S5 안에서만 쓰는 것 (다른 화면이 쓰게 되면 위로 올린다)

| 만들려는 것 | 쓸 것 |
| --- | --- |
| ⓘ + `이게 뭔가 / 뭘 보면 되나 / 다만` 3줄 | **`HelpTooltip`** — 열림은 부르는 쪽이 갖는다 |
| ↳ 참고 지표용(스트립이 하나만 연다) | **`MetricTooltip`** |
| ↳ 차트·헤더 용어용(스스로 열고 바깥 클릭으로 닫는다) | **`TermTooltip`** — 문구는 `lib/stockTerms` |
| 차트 축 눈금 · 눈금 칸 + 플롯 한 줄 | **`ValueAxis`** · **`DateAxis`** · **`ChartAxisRow`** (`ChartAxis.tsx`) |
| 차트 위 값 읽기(호버·탭·키보드) | **`ChartCursor`** + **`ChartReadout`** |

**툴팁은 직접 조립하지 않는다 — `overflow`에 잘린다.** `Tooltip`은 `#tooltip-root`(z-40, §7)로
포털하고 뷰포트를 보고 자리를 정한다. 트리거 옆에 `absolute`로 붙이면 조상 중 하나만
`overflow-*`여도 잘리고, **`position: fixed`로도 못 빠져나온다** — `backdrop-filter`를 쓰는
조상(`glass`)이 fixed 자손의 컨테이닝 블록을 만든다(`screens.md §3` ⚠️).

**보조 기술 배선은 `children`의 모양이 정한다.** 이미 트리거의 이름인 말을 눈에 보이게만
할 때는 노드를 넘긴다(패널이 `aria-hidden`이 된다 — 이으면 "랭킹 랭킹"으로 두 번 읽힌다).
이름에 **없는 정보**를 줄 때는 함수 `(id) => 노드`를 넘겨 받은 id를 트리거의
`aria-describedby`에 건다. 플래그를 따로 두지 않은 것은 *"함수를 쓰면서 플래그를 안 켠"*
조합에서 `aria-describedby`가 조용히 빠지는 것을 막기 위해서다.

**툴팁 표면은 서비스에 하나다.** 둘은 붙는 방식만 다르고 `glass rounded-xl`·포털·z·포인터
규칙은 같은 것을 쓴다(§2-6). **`rounded-full` 알약 툴팁을 다시 만들지 않는다** — 2026-09-04까지
지구본 국가 툴팁만 알약이었고, 같은 서비스에서 툴팁 모양이 둘이었다.

### `components/landing/` — S12 안에서만 쓰는 것 (다른 화면이 쓰게 되면 위로 올린다)

랜딩은 **스크롤을 내리는 동안 절이 차례로 재생되는 화면**이라 다른 화면에 없는 장치를 갖는다
(`specs/010-landing/spec.md`). 절을 더하거나 순서를 바꿀 때 이 표를 본다.

| 만들려는 것 | 쓸 것 |
| --- | --- |
| **칸 하나** | **`StickySection`** + **`SectionHead`** — 세로 한 화면, `snap-start`. 왼쪽은 그 칸의 말, 오른쪽은 내용 |
| **여러 칸에 걸쳐 붙는 문구** | 칸들을 **한 상자**에 넣고 두 열로 두어 왼쪽에 `lg:sticky lg:top-0 lg:h-svh lg:self-start`를 건다(`CountryTour`). **붙는 범위는 컨테이닝 블록이 정한다** — 상자가 끝나면 저절로 떠난다. 칸마다 사본을 두면 sticky가 아니라 그냥 다시 그리는 것이다 |
| 칸 목록(스냅 순서) | **`landingPages.ts`의 `LANDING_PAGES`** — 인디케이터와 각 칸이 같은 배열을 읽는다 |
| 아래로 내리라는 안내 | **`animate-bounce-hint`** — 글자와 셰브론을 **한 상자에 묶어** 그 상자에 건다. 자리는 칸 기준 `absolute bottom-4`이고 흐름에서 뺀다(흐름 안이면 위 덩어리의 세로 중앙 정렬이 밀린다). **이 글자는 잠긴 지구본 위에 앉으므로 1급 색이다.** 진입 애니메이션과는 요소를 나눈다(둘 다 `animation`을 쓴다) |
| 어디쯤 왔는지 | **`LandingIndicator`** — 점이 아니라 `#id` 앵커 링크다. **라벨은 여섯 글자 이하** — 가장 긴 라벨이 칸의 오른쪽에 비워야 하는 폭을 정한다 |
| 문서에 켜는 표시 | **`LandingRoot`** — `data-reveal-ready`와 `data-landing-snap`. 떠날 때 지운다 |
| 첫 칸에서 지구본을 아래로 내리는 것 | **`HeroGlobeSink`** — 아무것도 그리지 않고 `setGlobeSunken`만 켜고 끈다(010 FR-003a). 내려가는 양은 `lib/globe/engine.ts`의 `GLOBE_PEEK`(지름의 30%만 남는다)이고 엔진이 매 프레임 다가간다. **떠날 때 반드시 되돌린다** — 남기면 다른 화면의 지구본이 아래에 잠긴 채로 굳는다 |
| 화면에 들어올 때 한 번 나타나는 것 | **`useReveal`** + `data-reveal` 속성. 한 번 참이 되면 되돌리지 않는다 |
| 배경 지구본의 진하기를 따라가는 것 | **`useOnScreen`** — 들어오고 나가는 것을 그대로 따라간다 |
| 여러 요소 중 지금 화면에 있는 것 | **`useActiveIndex`** — 지구본이 비출 나라를 이 값이 정한다 |
| 0에서 목표까지 올라가는 숫자 | **`useCountUp`** — 값이 없으면 `null`을 돌려준다 |
| 항목이 하나씩 켜지는 것 | **`useSequence`** |
| 동작 줄이기 설정 판단 | **`motion.ts`의 `prefersReducedMotion()`** — 랜딩 안의 단일 지점 |
| 들어가는 길 | **`LandingCta`** — 히어로와 **마지막 칸(`EntryScene`)** 둘만 쓴다. **랜딩에는 전역 내비도 상단 바도 없다**(010 FR-016) |
| 마지막 칸(진입 권유 + 버튼 둘) | **`EntryScene`** — 010 FR-011a. ⚠️ **다른 칸에 CTA를 두지 않는다**: 랭킹 표 옆에 버튼이 함께 서 있으면 그 칸이 읽으라는 것인지 누르라는 것인지가 흐려진다(2026-09-09 오너 요청으로 떼어 냈다). `StickySection`을 쓰지 않는 두 번째 칸이고(첫째는 히어로) 이유도 같다 — 오른쪽에 둘 내용이 없다. 인디케이터 자리는 여백이 아니라 `max-w-[42rem]`으로 피한다 |
| 보이는 문구 | **`copy.ts`** — 절마다 흩어 두면 같은 주장을 두 절이 다른 말로 한다 |
| 예시 숫자 | **`demoScenario.ts`** — 요율 출처(`spec/plan.md §14`)와 계산 과정을 주석에 남긴다 |
| 업종 분포 막대 | **`IndustryBars`** — `news/IndustryStatCard`를 쓰지 않는다(호버가 지구본 초점을 다툰다) |

**스크롤은 칸 단위로 넘어간다**(010 FR-017). 스냅 선언은 `globals.css`의
`html[data-landing-snap]`에 있고 `LandingRoot`가 그 표시를 켠다 — **스크롤 컨테이너가
선언해야 하고 이 서비스의 스크롤 주인은 문서다**(001 FR-032). 칸 하나는 `min-h-svh`이고
상단 바가 없으므로 정렬 보정(`scroll-padding-top`)도 없다.

> ⚠️ **세로 699px 이하와 640px 미만에서는 스냅을 끈다.** `mandatory`는 칸이 뷰포트보다 길 때
> **그 아래쪽을 볼 수 없게 가둔다** — 스크롤을 내려도 브라우저가 되돌린다. 그때는 자유
> 스크롤이 되고, 칸의 왼쪽 열에 남겨 둔 `lg:sticky`가 맥락을 잡아 준다. 스냅이 켜진 폭에서는
> 칸 안에 스크롤이 없으므로 그 `sticky`는 발동하지 않는다.

**칸마다 화면 하나를 비워 두지 않는다**(010 FR-002a). 칸 가운데에 카드 한 장만 놓으면 스크롤을
내리는 동안 화면의 대부분이 빈 채로 지나가고, 소개할 것이 열 칸인데 열 번 빈 화면을 보게
된다. 그래서 그 칸이 하려는 말을 왼쪽에 두고 오른쪽에 내용을 둔다.

**칸의 내용은 오른쪽에 인디케이터 자리를 비운다**(`lg:pr-40`). 인디케이터는 뷰포트 오른쪽에
고정된 층이라 내용이 그 아래로 흘러 들어가면 글자가 가려진다 — **이름표가 오른쪽에서 왼쪽으로
뻗으므로 점 하나 폭으로는 부족하다.** 가운데 정렬을 지켜야 하는 히어로 카드는 여백 대신
**폭을 줄여** 피한다(오른쪽에만 여백을 주면 카드가 왼쪽으로 밀린다).

**칸 목록은 `LANDING_PAGES` 하나다.** 인디케이터와 각 칸이 같은 배열을 읽는다 — 두 곳이 각자
목록을 들면 칸을 하나 더할 때 한쪽만 늘어나고 인디케이터가 허공을 가리킨다.
`LandingPage.test.tsx`가 목록의 모든 id가 실제로 있는지, 그 요소에 `snap-start`가 붙었는지를
단언해 그 어긋남을 잡는다.

**숨김은 `RevealRoot`가 붙이는 표시 안쪽에서만 걸린다.** 진입 연출은 `opacity: 0`에서
출발하는데, 관찰자가 없거나 자바스크립트가 실행되지 않으면 그 상태가 최종 상태가 되어
**내용이 통째로 사라진다.** 그래서 `globals.css`의 숨김 규칙에 조건이 둘 붙어 있다 —
`prefers-reduced-motion: no-preference`와 `[data-reveal-ready]`. 훅 쪽에 폴백을 두지 않는
이유도 이것이다(effect 본문의 `setState`는 렌더를 한 번 더 돌리고 lint가 잡는다, §8).

**랜딩에는 전역 내비가 없다**(010 FR-016 · 001 FR-030 정정). 판정은 `shell/navItems.ts`의
`hidesGlobalNav()`가 하고 `shell/ShellFrame`이 그것을 읽는다 — **화면이 자기가 내비를 끄지
않는다.** 그리고 레일을 "그리지 않는 것"과 "렌더하지 않는 것"은 다르다: 레일 안에서 이른 반환을
하면 훅은 그대로 돌아 랜딩에서 환율 조회가 나간다. `ShellFrame`이 아예 렌더하지 않는다.

**랜딩에 지구본 조작판(`news/GlobeStage`)을 얹지 않는다.** 그 판은 뷰포트를 덮고
`touch-action: none`을 걸어야 드래그를 받는데, 스크롤로 읽는 화면에 두면 **좁은 폭에서
지구본 위를 문질러도 화면이 스크롤되지 않는다.** 나라를 비추는 것은 `lib/globe/store`의
`spotlight`이고, `select`를 쓰면 있지도 않은 브리핑 패널을 위해 지구본이 460px 밀리고 커진다
(005 FR-033·035).

### `components/shell/` — 문구·훅을 아는 것

| 상황 | 쓸 것 |
| --- | --- |
| 셸의 골격(배경 슬롯 · 내비 · 콘텐츠 영역) | **`ShellFrame`** — `layout.tsx`가 이것 하나만 부른다. **랜딩에서 내비를 렌더하지 않는 판단이 여기 있다**(`hidesGlobalNav`) |
| 조회 중 / 실패 / 빈 상태 | **`AreaState`** — 실패해도 그 영역만 죽는다(FR-029) |
| 보유 종목 목록 | **`HoldingsSection`** — S9·S10이 **같은 것**을 쓴다. 수량·달러 현재가는 지갑만 채운다(FR-015) |
| 조회 실패 카드 | **`RetryCard`** — 문구는 `RETRY_MESSAGE` 고정 |
| 다이얼로그 | **`DialogShell`** — `#dialog-root`(z-40) 포털 · 모바일 풀 바텀시트 |
| 원화·달러 병기 | **`DualCurrency`** — `variant` detail·card·stack·inline |
| 환율 없음 / 지연 / 기준환율 줄 | **`FxUnavailable`** · **`StaleFxBadge`** · **`FxRateLabel`** |
| 시세 지연 배지 | **`DelayedBadge`** — `delayedMinutes > 0`일 때만 |
| 로그인 전용 화면 가드 | **`RequireAuth`** |
| 로그인 진입(아이콘) | **`LoginIconLink`** |
| 랭킹 면책 문구 | **`RankingDisclaimer`** — 문구 고정 |

### `lib/` — 말·숫자·색·목적지

**화면에서 직접 타이핑하지 않는다.** 두 벌이 되면 한쪽만 고쳐진다.

| 필요한 것 | 쓸 것 |
| --- | --- |
| 금액·환율·퍼센트·배수·주식 수·시각 표기 | `lib/format` (§5) |
| 손익·등락의 **색** | `lib/tone` — `signTone` · `pctTone` |
| 링크 목적지 | `lib/routes` — `topicHref` · `companyHref` · `screenerHref` · `portfolioHref` · `searchByKeyword` · `industryNewsHref` |
| 업종 · 국가(이름·국기) · 방향/영향 라벨 | `lib/industry` · `lib/country` · `lib/topicMeta` |
| **`?industry=` 진입값 검사** | `lib/industry` — `industryOrNull`. 정렬은 `stock/ScreenerFilters`의 `sortOrNull` (§8) |
| 자산 구성 조각의 **색 클래스** | `lib/assetColor` — 세 번째 색 축(위 §1 ⚠️) |
| 확인 항목 4개 | `lib/saw` |
| **주식 용어 3줄 설명**(MA20·거래량 급증·등락률 등) | `lib/stockTerms` — `STOCK_TERMS`. 참고 지표 7개는 서버(`Metric.help`)가 준다 |
| 코드 → 라벨·클래스 조회 | `lib/lookup` — **`??`를 쓰지 않는다**(아래 §1) |
| 로그인 주소 | `lib/loginHref` |
| 서버 호출 | `lib/session` · `fx` · `stocks` · `news` · `ranking` · `trade` · `search` (§4) |

> 표에 없는 것을 새로 만들었으면 **여기 한 줄을 더한다.** 화면별 대응은 `screens.md §6`.

---

## 0. 스택 — 있는 것만 쓴다

| | 쓴다 | 쓰지 않는다 |
| --- | --- | --- |
| 서버 상태 | **TanStack Query** | SWR, 직접 `useEffect` + `useState` |
| 클라이언트 전역 상태 | **Zustand** — UI 상태만 (§4) | 서버 데이터를 스토어에 복사하는 것 |
| 스타일 | **Tailwind 4** (`@theme` 토큰) | CSS-in-JS, 인라인 `style` |
| 아이콘 | **lucide-react** | 이모지로 아이콘 대체 (`🐧` 브랜드 마크만 예외) |
| HTTP | **`@/api/client`의 `api.get/post/delete`** | `fetch`·`axios` 직접 호출 |
| 타입 | **`@/api/schema`의 `paths[...]`** | 손으로 쓴 응답 인터페이스 |

`schema.d.ts`는 `pnpm gen:api`가 계약(`openapi.yaml`)에서 만든다. **직접 고치지 않는다.**

**인라인 `style`의 예외는 하나 — 데이터가 정하는 기하다.** `width: ${pct}%` · `left: ${pct}%`처럼
값이 런타임에 정해지는 것은 Tailwind 임의값(`left-[${pct}%]`)으로 쓸 수 없다(JIT가 빌드 때
문자열을 못 본다). 색·간격 같은 **고정 스타일**은 여전히 클래스다.

> `swr`·`axios` import와 컴포넌트의 `fetch` 직접 호출은 `pnpm lint`가 에러로 잡고 위반
> 메시지에 절 번호를 찍는다(`eslint.config.mjs`). 기계로 잡을 수 있는 규칙이 생기면 거기로 옮긴다.

---

## 1. 색 — 토큰 밖으로 나가지 않는다

`globals.css`의 `@theme` 밖에서 색을 만들지 않는다. Tailwind 기본 팔레트(`gray-*`, `red-*`,
`slate-*`)와 인라인 hex(`bg-[#eee]`)를 쓰지 않는다.

### 무채색 사다리

| 유틸 | 쓰임 |
| --- | --- |
| `bg-void` | 페이지 바닥 |
| `bg-void-2` | 콘텐츠 안 fill — 칩·hover |
| `glass` | 떠 있는 표면(카드·패널·다이얼로그) |
| `border-glass-border` | 표면 경계 · 버튼 테두리 |
| `bg-line-faint` | **비텍스트 전용** — 구분선·스켈레톤·차트 보조선 |

**`glass` 위에 `shadow-*`를 더 얹지 않는다** — 4단 그림자 램프를 이미 품고 있다.

### 텍스트 3단 (그 밖의 회색 금지)

| 유틸 | 쓰임 |
| --- | --- |
| `text-ink` | 1급 — 본문·숫자 |
| `text-ink-dim` | 2급 — 보조·비활성 |
| `text-ink-faint` | 3급 — 캡션·면책·참고 지표 (흰 배경 4.93:1) |

### 유채색은 신호다 — 장식으로 쓰지 않는다

허용되는 자리는 셋뿐이고, **셋은 다른 축이라 섞지 않는다.**

1. **의미색** — `neon-emerald`(호재·이익) · `neon-pink`(악재·손실) · `neon-blue`(활성·강조)
2. **국가 식별색** — `country-kr/us/cn/jp/de`
3. **자산 구성색** — `asset-*`(업종 6 + 현금). **자산 비율 누적 막대 한 곳에서만 쓴다**

> ⚠️ **③은 2026-09-08에 늘어난 축이고 `screens.md §2-2`는 아직 둘만 안다.** 자산 비율을 한 줄
> 막대로 합치면서 조각을 가를 수단이 색밖에 없어 생겼다(사용자 결정). **스펙 정정이 필요하다.**
> 값과 고른 기준은 `globals.css`의 `@theme`과 `lib/assetColor.ts`에 있다 — 진홍을 넣지 않은 것이
> 그 표의 규칙이다. 손익 막대가 아닌데 붉은 조각이 크면 "손실이 크다"로 읽힌다.

> **어기면**: "예뻐서" 칠한 초록을 사용자가 이익으로 읽는다. 돈을 다루는 화면에서 거짓말이다.

**모르는 값·0에 의미색을 칠하지 않는다.** 조회 전·실패·본전은 `text-ink-dim`이고, 판정은
`lib/tone`의 `signTone`·`pctTone`을 지난다. 퍼센트는 **보이는 값으로** 판정한다 —
원본으로 정하면 `-0.004`가 `-0.00%`로 쓰인 채 분홍이 된다.

**대비 4.5:1은 헌법 II의 요구다.** `neon-blue`(#1462cf) 위 검정은 **3.68:1**로 미달, 흰색이
**5.71:1**이다(`screens.md §2-9`). ⚠️ 2026-09-09까지 이 자리가 2.33:1과 9.03:1이었다 —
**결정은 그대로이고 여유만 다르다.** 흰 글자만 4.5:1을 넘는다.

**그러니 채움색을 옅게 만들지 않는다.** 불투명도 90%로 hover를 주면 밝은 배경 쪽으로 끌려가
`neon-pink` 위 흰 글자가 **4.51:1**까지 떨어진다. 어둡게 하면(`brightness-95`) 대비가 오히려
오른다 — 그것이 `ui/Button`이 hover를 그 방향으로 두는 이유다.

**`MAP[key] ?? fallback`을 쓰지 않는다.** 객체 리터럴은 `Object.prototype`을 상속해
`MAP["constructor"]`가 **함수**를 돌려주고, 함수는 nullish가 아니라 `??`가 발동하지 않는다.
라벨이면 빈 칩이 되고 클래스면 색이 통째로 안 붙는다. `lib/lookup`의 `lookup()`을 쓴다.

**클래스를 문자열로 조립하지 않는다** — `` `bg-country-${code}` ``는 Tailwind가 빌드 때 못 본다.

---

## 2. 타이포 · 간격

**폰트는 Pretendard 한 벌이다.** 자체 호스팅 + dynamic subset이라 `layout.tsx`가 npm 패키지에서
import한다. **구글 폰트 `@import`를 되살리지 않는다** — 렌더를 막는 외부 요청이라 SC-009
(헤더 p95 1초) 예산을 폰트 왕복이 먼저 먹는다.

| 단계 | 유틸 | 쓰임 |
| --- | --- | --- |
| 제목 | `text-2xl` / `text-lg` + `font-bold` | 페이지·섹션 제목 |
| 본문 | `text-sm` | 본문·라벨·탭 |
| 캡션 | `text-xs` | 면책·메타·배지 |
| **숫자** | **`num`** | **금액·수량·환율·비율** |

**숫자는 `num`을 쓴다.** `font-mono`는 이제 등폭이 아니라 아무 일도 하지 않는다 — `num`이
`tabular-nums`까지 묶어 둔 것이다. 빼면 랭킹표에서 금액 자릿수가 세로로 어긋난다.

- **임의 px 금지**(`text-[13px]`). **최소 크기는 `text-xs`(12px)** — 그 아래는 못 읽는다.
- 간격은 Tailwind 기본 스케일(`gap-2`, `px-4`, `py-6`)만.
- 위계를 폰트로 만들지 않는다 — 크기·굵기·색으로 만든다.

### 랜딩(S12)은 한 단계 위를 쓴다 ★

**위 사다리는 정보 밀도가 높은 앱 화면의 것이다.** 헌법 II가 지키려는 것은 3급 정보가 1급을
가리지 않는 것이고, 그래서 본문이 `text-sm`이다. **랜딩은 한 칸에 한 가지만 말하는 화면이라
같은 크기를 쓰면 뷰포트 안에서 글자가 작아 보인다**(010 FR-018).

| 단계 | 유틸 | 쓰임 |
| --- | --- | --- |
| 랜딩 제목 | `text-3xl sm:text-5xl` | 히어로의 `h1` 하나 |
| 랜딩 칸 제목 | `text-2xl sm:text-3xl` | 각 칸의 `h2`. 나라 칸은 `text-4xl sm:text-5xl`(그 칸의 본문이 이름과 숫자뿐이다) |
| 랜딩 본문 | `text-base sm:text-lg` | 설명·리드 |
| 랜딩 큰 숫자 | `text-5xl sm:text-6xl` + `num` | 나라별 오늘 토픽 건수 |
| 랜딩 캡션 | `text-sm` | 힌트·근거. **`text-xs`를 쓰지 않는다** |

**랜딩 밖으로 이 단계를 가져가지 않는다.** 앱 화면에서 제목을 `text-5xl`로 올리면 헌법 II의
위계가 무너진다 — 종목 상세에서 화면에서 가장 큰 숫자는 현재가(`text-4xl`)여야 한다.

**히어로는 표면 없이 글자를 둔다** — 그 자리에서만 허용되는 예외이고, 근거는 크기가 아니라
**지구본이 아래로 잠겨 있다는 사실**이다(010 FR-003a·FR-014 · `HeroGlobeSink`). 지구본이
글자 뒤에 오는 자리에는 반드시 표면을 준다(나라 칸의 박스가 그래서 `glass`다). 지형의 음영
위에서 `text-ink-dim`은 **2.69:1**이고 `text-ink`는 5.39:1이다 — **맨몸 글자는 1급 색으로
둔다.**

**랜딩의 CTA는 `Button`의 `xl` 한 단계를 쓴다**(010 FR-018). 글자 크기만 덮어쓰면 여백이
따라오지 않아 글자가 테두리에 닿는다. **버튼의 치수는 버튼이 갖는다** — 랜딩에서만 쓰는
값이라도 한 단계를 `ui/Button`에 둔다.

**반대 방향도 마찬가지다 — 재사용한 컴포넌트의 크기를 랜딩에 맞춰 키우지 않는다.**
`ui/Badge`와 `news/TodaySummaryRow`는 랜딩에서도 자기 `text-xs`를 쓴다. 그것을 키우려면 그
컴포넌트를 고쳐야 하고, 그러면 앱 화면 20여 곳의 배지가 함께 커진다. **공유물의 크기는 그것을
소유한 화면의 사다리가 정한다.**

---

## 3. 상태 처리

`screens.md §7`이 상태별 처리를 정해 두었다. 코드로 자주 틀리는 것:

| 상황 | 이렇게 | 이렇게 하지 않는다 |
| --- | --- | --- |
| 로딩 | `Skeleton` (`line-faint/30`) | 가짜 값·빈 화면 |
| **조회 실패** | **`AreaState` → `RetryCard`를 그 자리에만** | **화면 전체를 에러로 덮는 것** |
| 값 없음 | `공시 자료 없음` 등 §7의 문구. **좁은 열은 `—`**(아래) | `0` |
| 환율 지연 | `StaleFxBadge` + **매매는 계속 가능** | 화면 차단 |

> **어기면**: FR-029는 "**해당 카드만** 실패하고 화면 나머지는 산다"를 요구한다. 실패를
> 화면 밖(전역 오버레이)에서 알리면 **어느 카드가 죽었는지가 사라진다.**

**값이 없을 때 문구를 쓸 자리가 없으면 `—`다.** 랭킹 수익률·포트폴리오 확인율·국가 뉴스
건수·주문 패널 가용현금·참고 지표 스트립이 이 글자를 쓴다. 표 한 칸이나 3열 스트립처럼
좁은 자리에서는 `공시 자료 없음` 같은 문구가 두 줄로 접혀 옆 칸과 기준선이 어긋난다.
**`0`은 여전히 금지다** — `—`는 "값이 없다"고 말하지만 `0`은 "값이 0이다"라고 거짓말한다.

> `—`(em dash)는 `−`(U+2212, 음수 부호)와 다른 글자다. 둘이 같은 열에 설 수 있으면
> (참고 지표의 `현금흐름 −`) 길이가 확연히 다른 쪽을 골라야 헷갈리지 않는다.

**사용자에게 보이는 문구는 상수다.** `RETRY_MESSAGE` · `RANKING_DISCLAIMER` ·
`FX_UNAVAILABLE_MESSAGE` · `NO_RELATED_NEWS`를 import해서 쓰고 다시 타이핑하지 않는다.

**도착 전에 그럴듯한 값을 그리지 않는다.** 진짜 데이터로 소리 없이 갈아끼워진다.
**비어 보이는 상태도 먼저 그리지 않는다** — 인증 확인 중에 `로그인`을 그리면 로그인
사용자에게 깜빡임이 보인다.

---

## 4. 데이터 — 화면은 `fetch`하지 않는다

서버 호출은 전부 `src/lib/`의 훅을 지난다. 화면에서 `api.get`을 직접 부르지 않는다.

| 훅 | 준다 |
| --- | --- |
| `useAuth()` | `authenticated` · `nicknameConfirmed` · `user` |
| `useWallet(enabled)` | 지갑. **`enabled`는 필수 인자다** |
| `useFx()` | `{ fx, stale, unavailable }` — **헌법 III의 프론트 단일 통과 지점** |

**환율을 화면이 따로 계산하지 않는다.** 두 갈래가 생기면 지갑과 랭킹의 같은 금액이 원 단위로
어긋난다(NF-01).

### 쿼리 키는 `lib/queryKeys.ts`의 `qk`에서만

**URL이 아니라 무효화 단위로 짠다.**

```ts
qk.company(42)                 // 부모
qk.companyQuote(42)            // ['company', 42, 'quote'] — 시세도 종목 아래다
```

`/api/quotes/{id}`는 URL상 별개지만 키는 종목 아래 둔다. 매매 후 `qk.company(42)` 하나를
무효화하면 시세·주문패널·지표가 따라오게 하기 위해서다. 인라인 배열 키
(`queryKey: ["wallet"]`)는 오타가 조용히 별개 캐시를 만든다.

### 체결 후 무효화는 `invalidateAfterTrade()`

```ts
await mutateAsync(order);
invalidateAfterTrade(qc, companyId, userId);   // 키를 손으로 나열하지 않는다
```

> **어기면**: 한 줄 빠지면 옛날 잔고가 남는다. "갱신이 늦음"이 아니라 **"내 돈이 틀리게 보임"**
> 이고, 빠진 줄은 diff에 안 보여 리뷰로도 안 잡힌다. 체결에 영향받는 값을 새로 읽기 시작하면
> 그 키를 **그 함수 안에** 추가한다.

### 쓰기는 `useMutation`

`isPending`을 버튼의 로딩 상태로 그대로 쓴다. `useState`로 만들면 에러 시 되돌리는 걸 빠뜨린다.
`retry`는 서버의 `Error.retryable`을 따른다(`lib/queryClient.ts`) — 훅에서 임의로 켜지 않는다.

### 보호 API는 로그인 확인 후에만 부른다

```tsx
const { authenticated } = useAuth();
const { wallet } = useWallet(authenticated);   // ← 조건 없이 부르지 않는다
```

> **어기면**: 401 → `client.ts`가 `auth:required`를 쏨 → **아무것도 누르지 않은 사용자에게
> 로그인 다이얼로그가 뜬다.** FR-007은 "필요할 때" 띄우라고 한다.
> 지갑은 `authenticated`가 아니라 **`nicknameConfirmed`**로 건다 — 닉네임 미확정 사용자에게는
> 지갑이 아직 없어서 403이 나고 닉네임 화면으로 되돌려진다.

### Zustand — 소유자는 하나다

다이얼로그의 **열림 상태와 들고 갈 식별자**를 Zustand로 관리한다. 서버 값을 스토어에 둬도
되지만(2026-09-01 오너 결정) **한 데이터의 소유자는 하나여야 한다.**

| 데이터 | 소유자 |
| --- | --- |
| 요청 → 응답으로 오는 것 (대부분) | **쿼리 캐시** |
| 푸시로 오는 것 (WebSocket 시세 등) | **Zustand** |
| 여러 화면이 공유하는 순수 UI 상태 | **Zustand** |

```ts
useOrderDialog.open({ companyId: 42, side: "BUY" })   // ○ 식별자만
useOrderDialog.open({ company: {…시세·재무 전부} })    // ✗ 쿼리가 가진 것의 사본
```

> **어기면**: 쿼리 캐시가 갱신돼도 스토어의 사본은 그대로다. **매수 확인 시트가 3분 전
> 가격으로 체결을 보여주는 사고**가 이 형태다. 다이얼로그 안에서 `useQuery`로 다시 읽는다.

스토어는 관심사별로 나누고, 상태 변경은 액션으로 캡슐화한다.

---

## 5. 숫자 · 통화

**화면에 보이는 숫자는 전부 `@/lib/format.ts`를 지난다.**

| 함수 | 씀 |
| --- | --- |
| `formatKrw` · `formatSignedKrw` | `₩10,240,000` · `+₩120,000` |
| `formatSignedPct` · `formatPct` · `roundedPct` | `+2.40%` · `66.67%`(방향 없는 값) |
| `formatRate` · `formatUsd` | `₩1,384.20` · `$412.30` |
| `formatMultiple` · `formatMetricValue` | `3.2×`(**버림**) · `17.4` |
| `formatCount` · `formatCompactCount` | `42,812,000`(주식 수) · `4,281만`·`1.2억`(**축 눈금 전용**) |
| `formatLocalPrice` | `$412.30` · `₩71,200` — **종목 통화 그대로**. 차트 축·읽음창이 쓴다 |
| `formatHhmm` · `formatMonthDay` · `formatYmd` | `14:30`(**Asia/Seoul 고정**) · `8/31` · `2026.08.31` |

`Intl.NumberFormat`을 렌더 안에서 `new` 하지 않는다 — 만드는 비용이 수 ms다.

**기준 통화는 KRW 하나다.** 헤더·랭킹에 달러를 병기하지 않는다(FR-011).
병기가 필요한 자리는 `shell/DualCurrency`가 맡는다.

**차트만 예외다 — 축과 읽음창은 종목 통화로 쓴다**(`formatLocalPrice`). `Bar.close`는 **그날의**
종목 통화 종가인데 우리가 가진 환율은 **오늘 것 하나**뿐이라, 그걸로 1년치를 곱하면 환율이
움직인 만큼을 주가가 움직인 것처럼 그리게 된다. 헌법 III이 환율 통과 지점을 하나로 묶은 취지와
같다. `screens.md §2-5`에 이 예외를 적어 달라고 요청해 두었다(`contracts/README.md` 요청 ㉕).

---

## 6. 접근성 · 아이콘

**아이콘은 `lucide-react`다. 이모지를 아이콘으로 쓰지 않는다.**

```tsx
<Trophy aria-hidden className="size-[18px]" />     // ○
<span aria-label="랭킹">🏆</span>                   // ✗
```

> **어기면**: 컬러 이모지는 색 폰트라 **`currentColor`를 무시한다.** `⚠`에 건 `text-neon-pink`가
> 플랫폼에 따라 안 물들었다. 광학 크기도 OS마다 다르다.
>
> **예외는 `🐧`(브랜드 마크)와 국기다.** 국기는 `screens.md §2-3`이 국가색의 AA 경계를 보완하려
> 병기를 요구한 것이라 `lib/country`의 `countryFlag()`를 쓰고 **국가명을 함께** 적는다.

- 아이콘 크기는 `size-*`, 색은 부모의 `text-*`를 상속시킨다.
- 아이콘만 있는 버튼·링크는 **`aria-label` 필수**, 아이콘 자체는 `aria-hidden`.
- **`aria-label`로 보이는 값을 덮지 않는다** — 접근 가능한 이름이 통째로 대체된다.
  설명은 `<span className="sr-only">`를 값 **앞에** 둔다.
  (헤더 총자산에 `aria-label`을 걸어 스크린리더에서 금액이 사라진 적이 있다.)
- **색만으로 의미를 전달하지 않는다.** 손익은 색 + 부호, 지연은 색 + 아이콘 + 문구.
- 활성 상태는 `aria-current="page"`(내비) 또는 `aria-pressed`(토글)로도 알린다.
- 살아 있는 영역(`role="status"`)에는 읽을 텍스트가 있어야 한다 — 자식이 전부 `aria-hidden`
  이면 아무것도 안 읽힌다. 스켈레톤 옆에 `sr-only` 한 줄을 둔다.
- **호버로만 되는 정보는 없는 정보다.** 차트 커서(`ChartCursor`)가 `role="slider"`인 이유가
  이것이다 — ←→로 봉을 옮기고 `aria-valuetext`가 그 봉의 값을 읽는다. 값이 바뀌는 것을 role이
  스스로 알리므로 live 영역이 따로 필요 없다.
- **`ui/Tooltip`은 트리거를 `<div>`로 감싼다.** 그래서 `<p>` 안에 툴팁을 두지 않는다 — HTML
  파서가 `<p>`를 먼저 닫아 **서버 렌더와 클라이언트 렌더의 트리가 갈린다**(§8).

---

## 7. 레이어 — z와 클릭은 다른 문제다

**z-index 값은 `screens.md §3` 표에서만.** 배경 0 · 콘텐츠 20 · 헤더/푸터 30 · 다이얼로그 40 ·
컷인 45 · 전체화면 50. 임의 `z-50` 하나가 컷인을 다이얼로그 밑으로 보낸다.

**높은 z가 클릭까지 가져가면 안 된다.** 화면을 덮는 상자는 `pointer-events-none`,
실제로 보이는 부분만 `pointer-events-auto`.

```tsx
<div className="pointer-events-none …">
  <nav className="glass pointer-events-auto …">   {/* 이 알약만 클릭된다 */}
```

> **어기면**: 투명한 양옆이 본문 링크·텍스트 선택을 전부 막는다. 배경 지구본
> (`#globe-backdrop`)도 같은 이유로 `pointer-events-none`이다.

---

## 8. SSR / CSR 경계

**`useSearchParams()`를 가볍게 쓰지 않는다.** Suspense 경계를 요구하고 그 아래 트리가
클라이언트 렌더로 내려간다. 전역 셸에 쓰면 서버 렌더된 내비게이션을 통째로 잃는다.

서버와 클라이언트가 다른 값을 봐야 하면 `useSyncExternalStore`를 쓴다
(`lib/loginHref.ts`의 `useLoginHref` 참고). **effect 안에서 `setState`로 때우지 않는다** —
렌더가 한 번 더 돌고 lint가 잡는다.

`window`·`document`는 `"use client"` 안에서만. 모듈 최상단에서 만지지 않는다.

**클라이언트 경계는 조회하는 영역까지만 내린다.** 배치만 하는 껍데기는 서버 컴포넌트로 남긴다.

### 화면의 조건이 주소에 있으면 소유자는 URL 하나다

S6 스크리너의 업종·정렬이 그렇다(`app/stocks/page.tsx`). **`useState`로 한 벌 더 들지 않는다** —
뒤로 가기가 주소만 되돌리고 화면은 그대로인 어긋남이 생긴다(§4 — 한 데이터의 소유자는 하나다).

- 진입값이 계약 enum에 없으면 **그 축만 기본값으로** 떨어뜨린다. 그대로 서버에 넘기면 400이라
  낡은 링크 하나가 목록을 통째로 죽인다. `MAP[key] !== undefined`로 거르지 않는다(§1).
- 쓸 때는 **바꾸지 않은 축도 함께 적는다.** 생략한 축은 나중에 기본값이 바뀌면 다른 화면을 연다.
- 주소는 `lib/routes`의 함수가 만든다. 화면에서 문자열을 잇지 않는다.
- 목록을 좁히는 컨트롤은 `replace`다 — `push`면 칩을 누른 횟수만큼 뒤로 가기가 쌓인다.

**진입값만 받고 그 뒤로는 안 따라가는 화면도 있다.** S4 검색이 그쪽이고(`app/search/page.tsx`),
`key`로 다시 마운트해 진입값을 초기값으로 되쓴다. 갈림길은 **주소를 공유할 수 있어야 하는가**다.

---

## 9. 테스트

**렌더 결과가 아니라 실제로 일어난 일을 단언한다.**

```tsx
expect(routes.called).not.toContain("/api/wallet");   // ○ 가드를 지우면 깨진다
expect(screen.queryByTestId("header-asset")).toBeNull(); // × 가드가 없어도 통과한다
```

- 새 규칙을 코드로 넣었으면 **일부러 부숴 보고** 그 테스트만 빨개지는지 확인한다.
- 쿼리 캐시는 테스트마다 새로 만든다 — `QueryClient`를 공유하면 앞 테스트의 응답이 샌다.
- 접근성 쿼리(`getByRole`, `getByLabelText`)를 우선한다. `data-testid`는 다른 방법이 없을 때만.
- **`waitFor`에 `timeout`을 개별로 붙이지 않는다.** 기다리는 한도는 `vitest.setup.ts`가 한 곳에서
  정하고(`asyncUtilTimeout`), `testTimeout`은 그보다 넉넉해야 한다. 테스트마다 붙이기 시작하면
  새로 쓰는 테스트가 다시 기본값을 물려받아 같은 문제가 돌아온다.
- **간헐적으로 실패하는 테스트를 재시도(`retry`)로 덮지 않는다.** 붉은색은 사라지지만 원인이 남고
  진짜로 불안정한 코드까지 가려진다. 흔들리는 스위트는 아무도 믿지 않게 되고, 그러면 진짜 실패도
  함께 무시된다.

---

## 10. 파일 배치

```
src/
  api/                client.ts(HTTP 래퍼) · schema.d.ts(생성물, 수정 금지)
  lib/                훅과 순수 함수 — session · fx · format · tone · routes · perf
  components/ui/      표현 프리미티브 — 모양만 안다
  components/shell/   전역 공유물 — 문구·훅·계약 타입을 안다
  app/                라우트. 화면 조립만 한다
```

**만들기 전에 맨 앞 절의 표를 본다.** 화면별 대응은 `screens.md §6`.

### 어느 층에 두나 — 기준은 **문구나 데이터를 아는가**

| | `components/ui/` | `components/shell/` |
| --- | --- | --- |
| 아는 것 | 토큰과 모양뿐 | 스펙 문구 · 훅 · 계약 타입 |
| props | variant · size · shape | 대개 없거나 계약 타입 하나 |

**둘 다 전역 공유물 전용이다.** 한 화면에서만 쓰는 것은 그 화면 옆에 둔다 —
**두 번째 소비처가 생기는 순간이 올릴 때다.**

### variant를 만들 때

- **지금 화면에 있는 값에만 이름을 붙인다.** 쓰이지 않는 단계를 미리 만들지 않는다.
- **색·문구를 여는 variant는 만들지 않는다.** `EmptyState`가 `message`를 받는 것은 상황마다
  `screens.md §7`이 다른 문구를 정했기 때문이고, `RetryCard`가 props 없이 문구를 들고 있는
  것은 그 문구가 하나로 고정이기 때문이다.
- **완성된 클래스를 표에 적는다** — 문자열 조립은 Tailwind가 못 본다(§1).

### 컴파운드는 조립이 호출부마다 달라지는 것만

```tsx
<Dialog><Dialog.Header/><Dialog.Body/><Dialog.Footer/></Dialog>   // ○ 화면마다 내용이 다르다
<RetryCard onRetry={…} />                                          // ○ 문구가 스펙에 고정이다
```

> **어기면**: `<RetryCard.Message>불러오기 실패 😢</RetryCard.Message>`가 가능해진다.
> FR-029("문구 고정")를 우회하는 구멍이다.
>
> 판단 기준: **스펙이 내용을 고정했나?** 고정했으면 props 없는 단일 컴포넌트, 아니면 컴파운드.

다이얼로그 내부 폼은 페이지에 인라인으로 쓰지 않고 별도 파일로 뺀다.

---

## 11. 다크 모드

**코드는 라이트 전용이다.** `dark:` prefix를 쓰지 않는다. 다크가 필요해지면 토큰 재정의부터
시작한다 — 컴포넌트에 `dark:`를 뿌리는 방식이 아니다.

---

## AI 에게

- **컴포넌트를 만들기 전에 맨 앞 절의 표를 확인한다.** 비슷한 게 있으면 파일을 늘리지 말고
  variant를 늘린다. 없어서 새로 만들었으면 그 사실을 보고한다 — 표에 한 줄이 빠졌다는 뜻이다.
- **색·문구·목적지를 화면에 직접 쓰지 않는다.** `lib/tone`·`format`·`routes`·`industry`·
  `country`·`topicMeta`를 지난다.
- 이 규칙과 어긋나는 코드를 발견하면 **고치기 전에 알린다.** 규칙이 낡았을 수 있다.
- 스펙(`screens.md`·`constitution.md`)과 이 문서가 충돌하면 **스펙이 이긴다**(헌법 I).
  그리고 그 충돌을 보고한다 — 둘 중 하나는 틀린 것이다.
- 스펙을 어겨야 할 근거가 있으면 **코드에 주석으로 이유를 남기고 스펙 정정을 제안한다.**
  조용히 다르게 짜지 않는다.
- 커밋·푸시·MR 생성은 **사람의 승인을 받고** 한다.
