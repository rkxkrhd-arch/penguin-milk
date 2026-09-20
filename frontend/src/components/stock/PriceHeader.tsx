"use client";

import { useEffect } from "react";
import { DelayedBadge } from "@/components/shell/DelayedBadge";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { BadgeLink } from "@/components/ui/Badge";
import { useCompanyDetail } from "@/lib/stocks";
import { useQuote } from "@/lib/quotes/useQuote";
import { krwOfQuote } from "@/lib/fx";
import { StaleQuoteBadge } from "@/components/shell/StaleQuoteBadge";
import { formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { industryTintClass } from "@/lib/industryColor";
import { markScreenReady, openedWith, SCREEN_ENTRY } from "@/lib/perf";
import { COMPANY_PARAM, screenerHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";
import { AreaState } from "@/components/shell/AreaState";
import { TermTooltip } from "./TermTooltip";

import { Skeleton } from "@/components/ui/Skeleton";

/**
 * S5 헤더 — **1급 정보** (T023 · 002 FR-008·FR-012·FR-013 · `spec/screens.md S5`).
 *
 * ```
 * [반도체]                              $412.30 ₩536,196   ← 달러 보조 · 원화가 가장 큰 숫자
 * 엔비디아 NVDA   [15분 지연] 52주 최고 대비 -8.2% 전일 대비 +3.42%
 * ```
 *
 * ### 왼쪽은 무엇인가, 오른쪽은 얼마인가 (2026-09-16 요청)
 *
 * 넷이 위에서 아래로 쌓여 있던 것을 두 열로 갈랐다. 종목명은 뱃지 아래에서 커지고, 가격
 * 덩어리는 카드 오른쪽에 붙는다. 근거는 아래 렌더 안 주석에 있다.
 *
 * **기준환율 줄은 여기 없다** — 종목마다 달라지는 값이 아니라 화면에 하나뿐인 값이라
 * 목록 위 카드로 올렸다(`components/stock/FxCard`).
 *
 * ### 002가 만들지 않은 것
 *
 * 지연 배지는 **001이 소유한다.** `shell/DelayedBadge`(001 T061)를 삽입만 한다 — 001 태스크에
 * *"현재가 근처, 002가 삽입"*으로 적혀 있다. 여기서 `15분 지연`을 다시 타이핑하면 2차에서
 * 지연 시간이 바뀔 때 두 곳을 고쳐야 한다.
 *
 * ### `h1`은 어떤 상태에서도 있다
 *
 * `StockDetailShell`이 갖고 있던 `sr-only` 제목을 여기로 옮겼다. **조회 중·실패에도 `h1`을
 * 내보낸다** — 로딩일 때만 제목이 사라지면 스크린리더에서 이 페이지는 잠깐 제목 없는
 * 영역 묶음이 된다. 도착하면 같은 `h1`이 종목명으로 바뀐다.
 */
export function PriceHeader({ companyId }: { companyId: number }) {
  const { data, isPending, error, refetch } = useCompanyDetail(companyId);

  /*
   * 상세 화면이 값을 처음 그린 순간을 잰다(S15P21E103-226).
   *
   * **차트나 지표가 아니라 이 헤더다** — 상세는 네 영역이 각각 조회하는데, 화면 맨 위에서
   * 가장 먼저 스켈레톤이 물러나는 곳이 여기다. 현재가는 `useQuote`가 이어받지만 첫 값은
   * 이 응답이 들고 온다(`useQuote`의 `quote` 주석).
   */
  const drawn = data !== undefined;
  useEffect(() => {
    /*
     * **이 문서를 `?company=`로 연 경우에만 잰다**(2026-09-16). 목록과 상세가 한 주소가 되면서
     * `/stocks`를 열어 훑다가 종목을 고르는 경로가 생겼는데, 그때 재면 훑어본 시간이 통째로
     * 들어간다(`lib/perf`의 §`when`이 생긴 이유).
     */
    if (drawn) markScreenReady(SCREEN_ENTRY.detail, openedWith(COMPANY_PARAM));
  }, [drawn]);

  return (
    <section aria-label="현재가">
      {/*
       * 값이 오기 전에는 `종목 상세`, 온 뒤에는 종목명. 눈에 보이는 이름은 아래 줄이 갖고
       * 있으므로 여기서는 `sr-only`로 두 번 읽히지 않게 한다 — 보이는 제목을 그대로 `h1`으로
       * 만들면 업종 칩·코드까지 제목에 섞여 읽힌다.
       */}
      <h1 className="sr-only">{data ? `${data.company.name} 종목 상세` : "종목 상세"}</h1>

      <AreaState
        isPending={isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => refetch()}
        skeleton={<HeaderSkeleton />}
      >
        {data && <HeaderBody detail={data} />}
      </AreaState>
    </section>
  );
}

function HeaderBody({ detail }: { detail: NonNullable<ReturnType<typeof useCompanyDetail>["data"]> }) {
  const { company, week52, fx } = detail;

  /*
   * 현재가의 소유자는 시세 스토어 하나다(`lib/quotes/quoteStore.ts`). 이 헤더는 폴링이 없어서
   * 예전에는 화면을 연 시점의 값에 그대로 멈춰 있었고, 60초마다 갱신되는 주문 패널과 같은
   * 화면에서 최대 1분까지 벌어졌다.
   *
   * 스토어가 아직 비어 있으면 상세 응답이 들고 온 값을 쓴다 — 첫 프레임과 쿼리 캐시 적중이
   * 그 자리다(`useQuote`의 `quote` 주석).
   */
  const live = useQuote(company.id);
  const quote = live.quote ?? detail.quote;

  /*
   * **원화는 서버가 준 값을 그대로 쓰는 것이 기본이다.** 서버의 환산과 화면의 환산이 갈리면
   * 같은 금액이 원 단위로 어긋난다(AGENTS.md §4).
   *
   * 다만 현재가가 서버 응답보다 새 값으로 바뀌었다면 `detail.priceKrw`는 **그보다 이전 시각의
   * 환산값**이다. 그대로 두면 이 헤더 안에서 달러 줄과 원화 줄이 서로 다른 시각을 가리킨다.
   * 그때만 다시 환산한다 — 쓰는 환율은 서버가 같은 응답에 실어 준 `fx`다.
   */
  const priceKrw = quote.asOf === detail.quote.asOf ? detail.priceKrw : krwOfQuote(quote, fx);

  return (
    /*
      **왼쪽은 종목이 무엇인가, 오른쪽은 얼마인가**로 가른다 (2026-09-16 요청).

      예전에는 넷이 위에서 아래로 쌓여 있었다(뱃지+코드+이름 / 가격 / 52주 / 환율+지연).
      카드 폭이 넓어지면 오른쪽이 통째로 비고, 현재가는 화면에서 가장 큰 숫자인데도(FR-008)
      왼쪽 끝에 붙어 이름과 세로로 겹쳐 읽혔다. 두 덩어리를 양 끝에 세우면 눈이 한 번에 간다.

      `items-start`라 두 열의 윗선이 맞는다.

      ⚠️ **접히는 조건을 내용이 아니라 열 폭으로 정한다** (2026-09-16). `flex-wrap`으로 두면
      **들어가는 만큼만** 접히는데, 달러를 32px로 키운 뒤로 미국 종목에서만 먼저 넘쳐서
      1024와 390에서 헤더가 국내보다 84px·23px 높아졌다(실측). 시장에 따라 높이가 달라지지
      않게 하려던 앞의 변경이 그 자리에서 되살아난 것이다.

      `@2xl`(컨테이너 672px)은 미국 종목의 두 덩어리가 나란히 설 수 있는 가장 낮은 단계다 —
      열 폭 584(뷰포트 1024)에서는 넘치고 672(뷰포트 768)에서는 들어간다. 그 아래에서는
      **두 시장 모두** 세로로 쌓이므로 줄 수가 같다. 컨테이너는 `StockDetailShell`이 연다.
    */
    <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between @2xl:gap-x-6">
      <div className="min-w-0">
        {/*
          업종 칩 — 국가 배지와 같은 형태(`screens.md S2`). 업종은 의미색도 국가색도 아니고,
          **자기 포인트 컬러를 쓴다**(2026-09-16 · `lib/industryColor.ts`).

          **누르면 그 업종의 목록으로 돌아간다**(2026-09-08). 공유 링크나 검색으로 종목에 바로
          들어온 사용자가 옆 종목을 볼 길이었는데, 넓은 화면에서는 종목 레일이 그 일을 대신한다.
          좁은 화면에는 레일이 없으므로 이 칩이 여전히 유일한 길이다.
        */}
        <BadgeLink
          href={screenerHref(company.industry)}
          tone="none"
          className={industryTintClass(company.industry)}
          size="md"
          shape="rounded"
        >
          {industryLabel(company.industry)}
        </BadgeLink>

        {/*
          **종목명이 뱃지 아래에서 커진다** (2026-09-16 요청). 이 카드가 무엇에 대한 것인지를
          말하는 말이므로 카드 안에서 가장 큰 글자다.

          ⚠️ **현재가보다 크지 않다.** `text-2xl`(24px)이고 현재가는 `text-4xl`(36px)이다 —
          SC-001이 *"현재가가 화면의 가장 큰 숫자"*로 못 박았고, 이름은 숫자가 아니지만
          나란히 서는 자리라 눈에 먼저 들어오면 그 기준이 뜻을 잃는다.

          코드는 옆에 보조로 둔다. 두 시장이 섞인 목록에서 훑어 찾는 단위가 코드가 아니라
          이름이라는 판단(2026-09-07)과 같은 방향이다.
        */}
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[32px] leading-10 font-bold text-ink">{company.name}</span>
          <span className="num text-sm text-ink-dim">{company.code}</span>
        </div>
      </div>

      {/* 가격 덩어리 — 카드 오른쪽에 붙어 오른쪽 정렬로 읽힌다 */}
      <div className="text-right">
        {/* 가격 줄 — 여기는 값 하나다. 딸린 표시는 전부 아래 줄로 내려갔다(2026-09-16 요청). */}
        <div className="flex flex-wrap items-end justify-end gap-x-3 gap-y-1">
          <DualCurrency
            krw={priceKrw}
            usd={company.currency === "USD" ? quote.price : null}
            className="text-right"
          />
          {live.stale && <StaleQuoteBadge />}
        </div>

        {/*
         * **2급 줄 하나에 둘을 함께 둔다** (2026-09-16).
         *
         * 52주와 `15분 지연`이 각자 줄을 갖고 있었는데, 지연 배지는 미국 종목에만 붙으므로
         * **그 줄 하나 때문에 헤더가 시장마다 21px 달라졌다**(1440에서 실측 86 대 65).
         * 달러를 원화 옆으로 눕혀 없앤 차이가 여기서 그대로 되살아나 있었다. 한 줄로 합치면
         * 국내·미국이 같은 높이가 되고, 종목을 갈아탈 때 아래 차트가 움직이지 않는다.
         *
         * ⚠️ 신규 상장(`week52: null`)인 국내 종목은 이 줄이 통째로 없어 여전히 낮다. 그것은
         * 시장이 아니라 **자료 유무**가 만드는 차이라 FR-012가 이미 그렇게 정해 둔 것이다.
         *
         * FR-012 — 52주 최고 대비. 신규 상장이면 계약이 `week52: null`을 준다. 그때는 `0%`나
         * `-`를 그리지 않고 줄째 없앤다(FR-023 · §7).
         *
         * ⓘ가 붙은 이유: **`-8.2%`가 무엇에 대한 -8.2%인지**를 글자만으로는 알기 어렵다.
         * 등락률(전일 대비)과 같은 화면에 나란히 서 있어 특히 그렇다 — 둘 다 퍼센트이고 둘 다
         * 음수일 수 있는데 기준 시점이 다르다.
         *
         * 지연 배지는 **미국 종목만**이다(FR-008 · SC-007). 판정 기준은 `fx !== null`이다 —
         * 계약이 *"미국 종목만. 국내는 null"*로 못박았다. `currency === "USD"`로 판정하면
         * 계약이 통화를 늘릴 때 둘이 어긋난다.
         *
         * **기준환율은 여기 없다** — 종목마다 달라지는 값이 아니라 화면에 하나뿐인 값이라
         * 목록 위 카드로 올렸다(`FxCard`).
         */}
        {/*
         * ⚠️ `<p>`가 아니라 `<div>`다 — `ui/Tooltip`이 트리거를 `<div>`로 감싸므로 `<p>` 안에
         * 두면 HTML 파서가 `<p>`를 먼저 닫아 하이드레이션이 어긋난다(`ChartSection`도 같다).
         */}
        <div className="mt-1 flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1">
          {fx && <DelayedBadge delayedMinutes={quote.delayedMinutes} />}
          {week52 && (
            <div className="num flex items-baseline gap-1 text-xs text-ink-faint">
              52주 최고 대비 {week52.fromHighPct.toFixed(1)}%
              <TermTooltip term="week52FromHigh" />
            </div>
          )}
          <ChangePct changePct={quote.changePct} />
        </div>
      </div>
    </div>
  );
}

/**
 * FR-008 — **`%`만 쓰고 절대 등락액은 쓰지 않는다.** 미국 종목에서 등락액을 달러로 쓸지
 * 원화로 쓸지가 애매하고, 둘 다 쓰면 헤더에 숫자가 넷이 된다.
 *
 * 색만으로 방향을 말하지 않는다 — 부호를 항상 붙인다(AGENTS.md §6).
 * 0%는 오르지도 내리지도 않은 것이라 의미색을 칠하지 않는다.
 *
 * ### 판정은 **보이는 값**으로 한다
 *
 * 원본값으로 판정하면 `-0.004`가 **`-0.00%`라고 쓰인 채 분홍으로** 칠해진다. 사용자는
 * "0%인데 왜 손실 색이지"를 보게 되고, 그건 이 함수 설명이 하지 않겠다고 말한 바로 그것이다
 * (§2-2 · AGENTS.md §1 — 모르는 값·중립에 의미색을 칠하지 않는다).
 * 표시와 색과 부호가 **같은 숫자 하나**에서 나와야 어긋나지 않는다.
 *
 * 그래서 `lib/format`의 `roundedPct`·`formatSignedPct`를 쓴다 — 겹침 캡션의 주가(FR-016,
 * 소수 1자리)도 같은 함수를 지난다. 각자 구현하면 한쪽만 반올림 처리를 놓친다.
 */
function ChangePct({ changePct }: { changePct: number }) {
  return (
    /*
     * ⓘ는 값 **옆**에 두고 `text-ink-faint`로 남는다 — 의미색을 물려받으면 초록·분홍 ⓘ가 되어
     * 설명 아이콘이 방향을 주장하게 된다(§2-2 — 의미색은 신호이고 장식이 아니다).
     * `items-baseline`이라 숫자와 `size-3.5` 아이콘의 아랫선이 맞는다.
     */
    <div className="flex items-baseline gap-1">
      {/*
        **무엇에 대한 퍼센트인지 말한다** (2026-09-16 요청). 옆의 `52주 최고 대비`와 한 줄에
        서면서 둘 다 퍼센트·둘 다 음수일 수 있게 됐고, 라벨이 없으면 어느 쪽이 무엇인지
        글자만으로는 알 수 없다.

        `전날`이 아니라 **`전일`**이다 — 계약(*"등락률은 전일 종가 대비"*)과 코드 주석이 쓰는
        말이 그것이다. 화면에 새로 나가는 문구라 스펙 정정에 올렸다.
      */}
      <span className="text-xs text-ink-faint">전일 대비</span>
      {/*
        종목명과 **같은 증가량**(+8px)으로 키웠다 — 14 → 22 (2026-09-16 요청).
        임의 크기는 줄 높이를 따라오지 않으므로 `leading`을 함께 적는다.
      */}
      <span className={`num text-[22px] leading-7 font-bold ${pctTone(changePct)}`}>
        {formatSignedPct(changePct)}
      </span>
      <TermTooltip term="changePct" />
    </div>
  );
}

/**
 * 도착 후 배치와 **같은 모양**이다 — 두 열이고 오른쪽이 오른쪽 정렬이다. 자리가 어긋나면
 * 값이 들어올 때 화면이 튄다. 2026-09-16에 배치를 바꾸면서 이 자리도 함께 바꿨다.
 */
function HeaderSkeleton() {
  return (
    <div className="flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between @2xl:gap-x-6">
      <span className="sr-only">불러오는 중</span>
      <div>
        {/* 업종 뱃지 자리 */}
        <Skeleton className="h-6 w-16" radius="full" />
        {/* 종목명 + 코드 자리 */}
        <Skeleton className="mt-2 h-8 w-44" />
      </div>
      <div className="flex flex-col items-end">
        {/* 달러 보조 줄 · 현재가 · 52주 */}
        <Skeleton className="h-5 w-20" />
        <Skeleton className="mt-1 h-10 w-52" />
        <Skeleton className="mt-2 h-4 w-32" />
      </div>
    </div>
  );
}
