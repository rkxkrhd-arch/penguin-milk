# 펭귄밀크 프론트엔드 규칙

**스펙은 여기 없다.** 화면 설계·토큰 값·상태 문구의 진실은 Cushion `penguin-milk/spec/screens.md`이고,
원칙은 `constitution.md`다. 이 문서는 **그 스펙을 코드로 옮길 때 반복해서 틀렸던 것**만 모은 것이다.
값이 궁금하면 스펙을, 짜는 방법이 궁금하면 여기를 본다.

규칙마다 **어겼을 때 무슨 일이 나는지** 적어 두었다. 이유가 낡았다고 판단되면 고치는 게 맞다 —
다만 고치기 전에 알린다.

---

## 0. 스택 — 있는 것만 쓴다

| | 쓴다 | 쓰지 않는다 |
| --- | --- | --- |
| 서버 상태 | **TanStack Query** | SWR(2026-09-01 이관), 직접 `useEffect` + `useState` |
| 클라이언트 전역 상태 | **Zustand** — UI 상태만 (§4) | 서버 데이터를 스토어에 복사하는 것 |
| 스타일 | **Tailwind 4** (`@theme` 토큰) | CSS-in-JS, 인라인 `style` |
| 아이콘 | **lucide-react** | 이모지로 아이콘 대체 (`🐧` 브랜드 마크만 예외) |
| HTTP | **`@/api/client`의 `api.get/post/delete`** | `fetch`·`axios` 직접 호출 |
| 타입 | **`@/api/schema`의 `paths[...]`** | 손으로 쓴 응답 인터페이스 |

`schema.d.ts`는 `pnpm gen:api`가 계약(`openapi.yaml`)에서 만든다. **직접 고치지 않는다.**

> **이 표의 일부는 lint가 강제한다** — `swr`·`axios` import, 컴포넌트에서의 `fetch` 직접 호출은
> `pnpm lint`가 에러로 잡고 위반 메시지에 이 문서의 절 번호를 찍는다(`eslint.config.mjs`).
> **문서에만 있는 규칙은 반년이면 아무도 안 지킨다.** 기계로 잡을 수 있는 규칙이 새로 생기면 거기로 옮긴다.

---

## 1. 색 — 토큰 밖으로 나가지 않는다

`globals.css`의 `@theme` 밖에서 색을 만들지 않는다. Tailwind 기본 팔레트(`gray-*`, `red-*`,
`slate-*`)와 인라인 hex(`bg-[#eee]`)를 컴포넌트에 쓰지 않는다.

> **어기면**: 화면마다 회색이 미묘하게 어긋나고, 라이트 테마 대비 검증(§2-9)이 무의미해진다.
> 필요한 색이 토큰에 없으면 **그 색이 정말 필요한지부터 의심한다.**

### 무채색 사다리

| 토큰 | 유틸 | 쓰임 |
| --- | --- | --- |
| `--color-void` | `bg-void` | 페이지 바닥 |
| `--color-void-2` | `bg-void-2` | 콘텐츠 안 fill — 칩·hover·코드 |
| `--color-glass` + `@utility glass` | `glass` | 떠 있는 표면(헤더 알약·카드·다이얼로그) |
| `--color-glass-border` | `border-glass-border` | 표면 경계 |
| `--color-line-faint` | `bg-line-faint` | 구분선·스켈레톤 |

**`glass`는 4단 그림자 램프를 이미 품고 있다.** 그 위에 `shadow-*`를 더 얹지 않는다 —
라이트 테마에서 깊이는 한 번만 만든다.

### 텍스트 3단 (그 밖의 회색 금지)

| 토큰 | 유틸 | 쓰임 |
| --- | --- | --- |
| `--color-ink` | `text-ink` | 1급 — 본문·숫자 |
| `--color-ink-dim` | `text-ink-dim` | 2급 — 보조·비활성 탭 |
| `--color-ink-faint` | `text-ink-faint` | 3급 — 캡션·면책·참고 지표 (흰 배경 4.93:1) |

### 유채색은 신호다 — 장식으로 쓰지 않는다

무채색 위에서 색이 보이면 사용자는 **의미를 찾는다.** 허용되는 자리는 둘뿐이다.

1. **의미색** — `neon-emerald`(호재·이익) · `neon-pink`(악재·손실) · `neon-blue`(활성·강조)
2. **국가 식별색** — `country-kr/us/cn/jp/de`. **의미색과 다른 축이다. 섞지 않는다.**

> **어기면**: "예뻐서" 칠한 초록을 사용자가 이익으로 읽는다. 돈을 다루는 화면에서 이건 거짓말이다.

**모르는 값에 의미색을 칠하지 않는다.** 조회 전·실패는 `text-ink-dim`이다.
(`shell/Header.tsx`의 `assetTone()` 참고 — 실제로 지갑 실패가 초록으로 보였다.)

**대비 4.5:1은 헌법 II의 요구다.** 색 조합을 새로 만들면 반드시 확인한다.
`neon-blue`(#1462cf) 위 검정은 2.33:1로 미달이고 흰색이 9.03:1이다.

---

## 2. 타이포 · 간격

**폰트는 Pretendard 한 벌이다** (2026-09-01 전면 교체). 자체 호스팅 + dynamic subset이라
`layout.tsx`가 npm 패키지에서 import한다. **구글 폰트 `@import`를 되살리지 않는다** —
렌더를 막는 외부 요청이라 SC-009(헤더 p95 1초) 예산을 폰트 왕복이 먼저 먹는다.

| 단계 | 유틸 | 쓰임 |
| --- | --- | --- |
| 제목 | `text-2xl` / `text-lg` + `font-bold` | 페이지·섹션 제목 |
| 본문 | `text-sm` | 본문·라벨·탭 |
| 캡션 | `text-xs` | 면책·메타·배지 |
| **숫자** | **`num`** | **금액·수량·환율·비율** |

**숫자는 `num` 유틸을 쓴다.** 폰트가 한 벌이 되면서 `font-mono`는 아무 일도 하지 않으므로,
등폭은 이제 `font-variant-numeric: tabular-nums`가 혼자 만든다.
`num`은 그 둘을 묶어 둔 것이다(`globals.css`).

> **어기면**: 랭킹표·포트폴리오에서 `₩10,240,000`과 `₩9,180,000`의 자릿수가 세로로 어긋난다.
> 예전엔 `font-mono`가 JetBrains Mono라 저절로 맞았지만 지금은 아니다.
> **위계를 폰트로 만들지 않는다** — 크기·굵기·색으로 만든다.

- `text-[13px]` 같은 **임의 px 금지.** 스케일을 우회하면 화면마다 크기가 어긋난다.
- 간격은 Tailwind 기본 스케일(`gap-2`, `px-4`, `py-6`)만. 임의 값 금지.

---

## 3. 상태 처리 — **toast를 쓰지 않는다**

`screens.md §7`이 상태별 처리를 이미 정해 두었다. 그중 코드로 자주 틀리는 것:

| 상황 | 이렇게 | 이렇게 하지 않는다 |
| --- | --- | --- |
| 로딩 | 스켈레톤(`animate-pulse` + `bg-line-faint/30`) | 가짜 값·빈 화면 |
| **조회 실패** | **`shell/RetryCard.tsx`를 그 카드 자리에만** | **toast·alert·전체 화면 에러** |
| 값 없음 | `공시 자료 없음` 등 §7의 문구 | `0`이나 `-` |
| 환율 지연 | `StaleFxBadge` + **매매는 계속 가능** | 화면 차단 |

> **toast/alert가 금지인 이유**: FR-029는 "**해당 카드만** 실패하고 화면 나머지는 산다"를 요구한다.
> toast는 전역 오버레이라 **어느 카드가 죽었는지가 사라진다.** 성공 피드백도 마찬가지다 —
> 체결 결과는 `TradeResultDialog`가 맡는다. toast를 넣고 싶어지면 그건 대개 실패 지점을
> 화면에 표시할 자리를 못 찾은 것이다.

**사용자에게 보이는 문구는 상수다.** `RETRY_MESSAGE`·`DISCLAIMER`·`RANKING_DISCLAIMER`를
import해서 쓰고, 화면에서 다시 타이핑하지 않는다.

**로딩을 대체 텍스트로 숨기지 않는다.** 도착 전에 그럴듯한 값을 보여주면 진짜 데이터가
소리 없이 갈아끼워진다. 그리고 **비어 보이는 상태를 먼저 그리지 않는다** —
헤더가 인증 확인 중에 `로그인`을 그리면 로그인 사용자에게 깜빡임이 보인다.

---

## 4. 데이터 — 화면은 `fetch`하지 않는다

서버 호출은 전부 `src/lib/`의 훅을 지난다. 화면 컴포넌트에서 `api.get`을 직접 부르지 않는다.

| 훅 | 준다 |
| --- | --- |
| `useAuth()` | `authenticated` · `nicknameConfirmed` · `user` |
| `useWallet(enabled)` | 지갑. **`enabled`는 필수 인자다** (아래) |
| `useFx()` | `{ fx, stale, unavailable }` — **헌법 III의 프론트 단일 통과 지점** |

> **환율을 화면이 따로 계산하지 않는다.** 원화 환산이 필요하면 `useFx()`다.
> 두 갈래가 생기면 지갑과 랭킹의 같은 사용자 금액이 원 단위로 어긋난다(NF-01 위반).

### 쿼리 키는 `lib/queryKeys.ts`의 `qk`에서만 가져온다

**키를 URL로 짜지 않는다. 무효화 단위로 짠다.**

```ts
qk.company(42)                 // 부모
qk.companyQuote(42)            // ['company', 42, 'quote'] — 시세도 종목 아래다
```

`/api/quotes/{id}`는 URL상 별개 경로지만 키는 종목 아래 둔다. 매매 후
`qk.company(42)` 하나를 무효화하면 시세·주문패널·지표가 **따라오게** 하기 위해서다.

> **어기면**: 계층이 사라져 무효화를 다시 손으로 나열하게 된다. 인라인 배열 키
> (`useQuery({ queryKey: ["wallet"] })`)를 쓰면 오타가 조용히 별개 캐시를 만든다.

### 체결 후 무효화는 `invalidateAfterTrade()`를 부른다

```ts
const qc = useQueryClient();
await mutateAsync(order);
invalidateAfterTrade(qc, companyId, userId);   // 키를 손으로 나열하지 않는다
```

> **어기면**: 한 줄 빼먹으면 헤더에 옛날 잔고가 남는다. "화면이 좀 늦게 갱신됨"이 아니라
> **"내 돈이 틀리게 보임"**이고, 빠진 줄은 diff에 안 보여서 리뷰로도 안 잡힌다.
> 체결에 영향받는 값을 새로 읽기 시작하면 그 키를 **그 함수 안에** 추가한다.

### 쓰기는 `useMutation`

`isPending`을 버튼의 로딩 상태로 그대로 쓴다(§3). `useState`로 직접 만들지 않는다 —
에러 시 되돌리는 걸 꼭 한 곳에서 빼먹는다.

`retry`는 기본이 서버의 `Error.retryable`을 따른다(`lib/queryClient.ts`).
훅에서 임의로 켜지 않는다 — 401·404를 세 번 더 두드려도 같은 답이다.

### 보호 API는 로그인 확인 후에만 부른다

```tsx
const { authenticated } = useAuth();
const { wallet } = useWallet(authenticated);   // ← 조건 없이 부르지 않는다
```

> **어기면**: 비로그인 401 → `client.ts`가 `auth:required` 이벤트를 쏨 → **아무것도 누르지 않은
> 사용자에게 로그인 다이얼로그가 뜬다.** FR-007은 "필요할 때" 띄우라고 한다.
> `Header.test.tsx`가 이 가드를 지키고 있다.

새 보호 엔드포인트도 같다. `useQuery({ enabled })`를 쓴다.

### Zustand — 소유자는 하나다

다이얼로그·모달의 **열림 상태와 그 다이얼로그가 들고 갈 데이터**를 Zustand로 관리한다.
**서버에서 온 값을 스토어에 둬도 된다**(2026-09-01 오너 결정) — 다만 규칙이 하나 있다.

> **한 데이터의 소유자는 하나여야 한다.** 같은 값을 쿼리 캐시와 스토어 양쪽에 두지 않는다.
> 두 벌이 되면 갱신 시점이 갈려 **헤더와 지갑 화면의 총자산이 다른 순간**이 생긴다 —
> NF-01("같은 사용자 값이 원 단위까지 같다")이 깨진다. SWR과 TanStack을 함께 쓰지 않기로 한 것과
> 같은 이유다.

**소유자를 고르는 기준:**

| 데이터 | 소유자 |
| --- | --- |
| 요청 → 응답으로 오는 것 (대부분) | **쿼리 캐시** |
| 푸시로 오는 것 (WebSocket 시세 등) — 요청이 없어 `useQuery`가 잡을 게 없다 | **Zustand** |
| 여러 화면이 공유하는 순수 UI 상태 (다이얼로그 열림 등) | **Zustand** |

```ts
useOrderDialog.open({ companyId: 42, side: "BUY" })   // ○ 식별자만
useOrderDialog.open({ company: {…시세·재무 전부} })    // ✗ 쿼리가 가진 것의 사본
```

> 두 번째가 위험한 이유: 쿼리 캐시가 갱신돼도 스토어의 사본은 그대로다.
> **매수 확인 시트가 3분 전 가격으로 체결을 보여주는 사고**가 정확히 이 형태다.
> 다이얼로그 안에서 `useQuery`로 다시 읽으면 항상 최신이다.

스토어는 관심사별로 나누고, 상태 변경은 액션으로 캡슐화한다.

---

## 5. 숫자 · 통화

**화면에 보이는 숫자는 전부 `@/lib/format.ts`를 지난다.**

| 함수 | 씀 |
| --- | --- |
| `formatKrw` | `₩10,240,000` — 총자산·현금 |
| `formatSignedKrw` | `+₩120,000` — 손익 |
| `formatRate` | `₩1,384.20` — 환율(소수 2자리 고정) |
| `formatHhmm` | `14:30` — 고시 시각(**Asia/Seoul 고정**) |

> **어기면**: 화면마다 `toLocaleString` 옵션이 달라 같은 금액이 다르게 보인다.
> `Intl.NumberFormat`을 렌더 안에서 `new` 하지 않는다 — 만드는 비용이 수 ms다.

**기준 통화는 KRW 하나다.** 헤더·랭킹에 달러를 병기하지 않는다(FR-011).
달러 병기가 필요한 자리는 003이 만들 `DualCurrency`가 맡는다.

---

## 6. 접근성 · 아이콘

**아이콘은 `lucide-react`다. 이모지를 아이콘으로 쓰지 않는다.**

```tsx
<Trophy aria-hidden className="size-[18px]" />     // ○
<span aria-label="랭킹">🏆</span>                   // ✗
```

> **어기면**: 컬러 이모지는 색 폰트라 **`currentColor`를 무시한다.** 실제로 `⚠`(U+26A0)에
> `text-neon-pink`를 걸었는데 플랫폼에 따라 안 물들었다. 광학 크기·굵기도 OS마다 다르다.
>
> **예외는 `🐧` 하나** — 아이콘이 아니라 브랜드 마크이고 lucide에 대체물이 없다.

- 아이콘 크기는 `size-*` 유틸로. 색은 부모의 `text-*`를 상속시킨다.
- 아이콘만 있는 버튼·링크는 **`aria-label` 필수**, 아이콘 자체는 `aria-hidden`.
- **`aria-label`로 보이는 값을 덮지 않는다.** 링크·버튼의 접근 가능한 이름이 통째로 대체된다.
  설명을 붙이려면 `<span className="sr-only">`를 값 **앞에** 두고, 장식은 `aria-hidden`.
  > 실제로 헤더 총자산에 `aria-label`을 걸어 **스크린리더에서 금액이 사라졌다.** 1급 정보다.
- **색만으로 의미를 전달하지 않는다.** 손익은 색 + 부호, 지연은 색 + 아이콘 + 문구.
- 활성 상태는 `aria-current="page"`로도 알린다. 배경색만으로는 안 된다.

---

## 7. 레이어 — z와 클릭은 다른 문제다

**z-index 값은 `screens.md §3` 표에서만 가져온다.** 배경 0 · 콘텐츠 20 · 헤더/푸터 30 ·
다이얼로그 40 · 컷인 45 · 전체화면 50. 임의 `z-50` 하나가 컷인을 다이얼로그 밑으로 보낸다.

**높은 z가 클릭까지 가져가면 안 된다.** 화면을 덮는 상자는 `pointer-events-none`,
실제로 보이는 부분만 `pointer-events-auto`.

```tsx
<header className="pointer-events-none sticky top-4 z-30">
  <nav className="glass pointer-events-auto …">   {/* 이 알약만 클릭된다 */}
```

> **어기면**: sticky 헤더의 투명한 양옆이 본문 링크·텍스트 선택을 전부 막는다.
> 배경 지구본(`#globe-backdrop`)도 같은 이유로 `pointer-events-none`이다.

---

## 8. SSR / CSR 경계

**`useSearchParams()`를 가볍게 쓰지 않는다.** Suspense 경계를 요구하고, 그 아래 트리는
클라이언트 렌더로 내려간다. 전역 셸에 쓰면 서버 렌더된 내비게이션을 통째로 잃는다.

서버와 클라이언트가 다른 값을 봐야 하면 `useSyncExternalStore`를 쓴다
(`Header.tsx`의 `returnTo` 참고). **effect 안에서 `setState`로 때우지 않는다** —
렌더가 한 번 더 돌고, lint가 잡는다.

`window`·`document`는 `"use client"` 안에서만. 모듈 최상단에서 만지지 않는다.

---

## 9. 테스트

**렌더 결과가 아니라 실제로 일어난 일을 단언한다.**

```tsx
expect(routes.called).not.toContain("/api/wallet");   // ○ 가드를 지우면 깨진다
expect(screen.queryByTestId("header-asset")).toBeNull(); // × 가드가 없어도 통과한다
```

> 첫 버전이 아래쪽이었다. **가드를 지워도 초록불이었다** — 회귀를 못 잡는 테스트는
> 없는 것보다 나쁘다. 거짓말을 하기 때문이다.

- 새 규칙을 코드로 넣었으면 **일부러 부숴 보고** 그 테스트만 빨개지는지 확인한다.
- SWR 캐시는 모듈 전역이다. `<SWRConfig value={{ provider: () => new Map() }}>`로 감싸지 않으면
  앞 테스트의 응답이 다음으로 샌다.
- 접근성 쿼리(`getByRole`, `getByLabelText`)를 우선한다. `data-testid`는 다른 방법이 없을 때만.

---

## 10. 파일 배치

```
src/
  api/      client.ts(HTTP 래퍼) · schema.d.ts(생성물, 수정 금지)
  lib/      훅과 순수 함수 — session · fx · format · perf
  components/shell/   모든 화면이 공유하는 것
  app/      라우트. 화면 조립만 한다
```

**만들기 전에 `components/shell/`을 먼저 본다.** 비슷한 걸 새로 만들지 않는다 —
`RetryCard` 대신 각자 에러 카드를 만드는 순간 FR-029가 깨진다.
어디에 무엇이 있는지는 `screens.md §6-1` 표에 있다.

`components/shell/`은 **전역 공유물 전용**이다. 한 화면에서만 쓰는 것은 그 화면 옆에 둔다.

**조립이 호출부마다 달라지는 것만 컴파운드 패턴으로 만든다.**

```tsx
<Dialog><Dialog.Header/><Dialog.Body/><Dialog.Footer/></Dialog>   // ○ 화면마다 내용이 다르다
<RetryCard onRetry={…} />                                          // ○ 문구가 스펙에 고정이다
```

> **어기면**: 문구가 고정된 컴포넌트에 컴파운드를 씌우면
> `<RetryCard.Message>불러오기 실패 😢</RetryCard.Message>`가 가능해진다.
> FR-029("문구 고정")를 우회하는 구멍이고, `RETRY_MESSAGE` 상수를 둔 의미가 사라진다.
>
> 판단 기준: **스펙이 내용을 고정했나?** 고정했으면 props 없는 단일 컴포넌트,
> 화면마다 달라지면 컴파운드.

다이얼로그 내부 폼은 페이지 컴포넌트에 인라인으로 쓰지 않고 별도 파일로 뺀다.

---

## 11. 다크 모드

**코드는 라이트 전용이다.** `dark:` prefix를 쓰지 않는다.
Figma 변수에는 Light/Dark 2모드가 있지만 1차에서 다크를 내보내지 않기로 했다.
다크가 필요해지면 토큰 재정의부터 시작한다 — 컴포넌트에 `dark:`를 뿌리는 방식이 아니다.

---

## AI 에게

- 이 규칙과 어긋나는 코드를 발견하면 **고치기 전에 알린다.** 규칙이 낡았을 수 있다.
- 스펙(`screens.md`·`constitution.md`)과 이 문서가 충돌하면 **스펙이 이긴다**(헌법 I).
  그리고 그 충돌을 보고한다 — 둘 중 하나는 틀린 것이다.
- 스펙을 어겨야 할 근거가 있으면(대비 미달 등) **코드에 주석으로 이유를 남기고 스펙 정정을 제안한다.**
  조용히 다르게 짜지 않는다.
- 기존 파일의 패턴을 먼저 찾는다. 비슷한 것을 새로 만들지 않는다.
- 커밋·푸시·MR 생성은 **사람의 승인을 받고** 한다.
