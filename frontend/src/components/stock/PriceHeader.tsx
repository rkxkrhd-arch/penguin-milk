"use client";

import { useEffect } from "react";
import { DelayedBadge } from "@/components/shell/DelayedBadge";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { BadgeLink } from "@/components/ui/Badge";
import { FxRateLabel } from "@/components/shell/FxRateLabel";
import { useCompanyDetail } from "@/lib/stocks";
import { useQuote } from "@/lib/quotes/useQuote";
import type { Quote } from "@/lib/quotes/merge";
import { StaleQuoteBadge } from "@/components/shell/StaleQuoteBadge";
import { formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { industryTintClass } from "@/lib/industryColor";
import { markScreenReady, SCREEN_ENTRY } from "@/lib/perf";
import { screenerHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";
import { AreaState } from "@/components/shell/AreaState";
import { TermTooltip } from "./TermTooltip";

import { Skeleton } from "@/components/ui/Skeleton";

/**
 * S5 헤더 — **1급 정보** (T023 · 002 FR-008·FR-012·FR-013 · `spec/screens.md S5`).
 *
 * ```
 * [반도체]  NVDA  엔비디아
 * $412.30                          ← USD 보조
 * ₩536,196   +3.42%                ← KRW 주 · 화면에서 가장 큰 숫자
 *            52주 최고 대비 -8.2%   ← 2급
 * 오늘의 기준환율 ₩1,384.20 · 고시 11:00  [15분 지연]
 * ```
 *
 * ### 002가 만들지 않은 것
 *
 * 지연 배지와 기준환율 줄은 **001이 소유한다.** `shell/DelayedBadge`(001 T061)와
 * `shell/FxRateLabel`(001 T055)을 삽입만 한다 — 001 태스크에 각각 *"현재가 근처, 002가 삽입"*
 * · *"002·004가 그 화면에 삽입"*으로 적혀 있다. 여기서 `15분 지연`을 다시 타이핑하면
 * 2차에서 지연 시간이 바뀔 때 두 곳을 고쳐야 한다.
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
    if (drawn) markScreenReady(SCREEN_ENTRY.detail);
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
  const priceKrw = quote.asOf === detail.quote.asOf ? detail.priceKrw : krwOf(quote, fx);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/*
          업종 칩 — 국가 배지와 같은 형태(`screens.md S2`). 업종은 의미색도 국가색도 아니고,
          **자기 포인트 컬러를 쓴다**(2026-09-16 · `lib/industryColor.ts`). 톤이 `soft`(테두리 +
          `void-2` 바닥)에서 tint로 바뀐 것은 국가 배지와 같은 옷을 입히기 위해서다 — 두 배지가
          한 줄에 나란히 서는데 한쪽만 테두리를 가지면 같은 급으로 안 보인다.

          **누르면 그 업종의 스크리너로 돌아간다**(2026-09-08). 이 줄 위에 이미 `목록으로`가
          있지만 그것은 **떠나온 목록**이 아니라 기본 업종으로 연 `/stocks`다 —
          `/stocks/{id}`로 바로 들어온 사용자(공유 링크·검색)에게는 옆 종목을 볼 길이 없었다.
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
        <span className="num text-lg font-bold text-ink">{company.code}</span>
        <span className="text-lg text-ink-dim">{company.name}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
        <DualCurrency krw={priceKrw} usd={company.currency === "USD" ? quote.price : null} />
        <ChangePct changePct={quote.changePct} />
        {live.stale && <StaleQuoteBadge />}
      </div>

      {/*
       * FR-012 — 52주 최고 대비. 신규 상장이면 계약이 `week52: null`을 준다.
       * 그때는 `0%`나 `-`를 그리지 않고 줄째 없앤다(FR-023 · §7).
       *
       * ⓘ가 붙은 이유: **`-8.2%`가 무엇에 대한 -8.2%인지**를 글자만으로는 알기 어렵다.
       * 등락률(전일 대비)과 같은 화면에 나란히 서 있어 특히 그렇다 — 둘 다 퍼센트이고 둘 다
       * 음수일 수 있는데 기준 시점이 다르다.
       */}
      {week52 && (
        /*
         * ⚠️ `<p>`가 아니라 `<div>`다 — `ui/Tooltip`이 트리거를 `<div>`로 감싸므로 `<p>` 안에
         * 두면 HTML 파서가 `<p>`를 먼저 닫아 하이드레이션이 어긋난다(`ChartSection`도 같다).
         */
        <div className="num mt-1 flex items-center gap-1 text-xs text-ink-faint">
          52주 최고 대비 {week52.fromHighPct.toFixed(1)}%
          <TermTooltip term="week52FromHigh" />
        </div>
      )}

      {/*
       * 미국 종목만 기준환율 + 지연 배지 (FR-008 · SC-007).
       * 판정 기준은 `fx !== null`이다 — 계약이 *"미국 종목만. 국내는 null"*로 못박았다.
       * `currency === "USD"`로 판정하면 계약이 통화를 늘릴 때 둘이 어긋난다.
       */}
      {fx && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <FxRateLabel />
          <DelayedBadge delayedMinutes={quote.delayedMinutes} />
        </div>
      )}
    </>
  );
}

/**
 * 현재가를 원화로 환산한다 — **서버의 `priceKrw`를 못 쓰는 경우에만 부른다**(위 주석).
 *
 * 돌려주는 `null`은 "환율 성공값이 한 번도 없다"는 뜻이고(001 FR-019·020), 그 자리는
 * `DualCurrency`가 `FxUnavailable`로 대신 채운다. 계약의 `priceKrw`가 `null`을 주는 조건과
 * 같은 조건이어야 서버가 준 값과 여기서 만든 값이 같은 규칙을 따른다.
 */
function krwOf(
  quote: Quote,
  fx: NonNullable<ReturnType<typeof useCompanyDetail>["data"]>["fx"],
): number | null {
  // 국내 종목은 종목 통화가 곧 원화다. 계약이 `fx: null`을 주는 쪽이기도 하다.
  if (quote.currency === "KRW") return quote.price;
  if (fx === null || fx === undefined) return null;
  return quote.price * fx.rate;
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
     * `items-baseline`이라 `text-lg` 숫자와 `size-3.5` 아이콘의 아랫선이 맞는다.
     */
    <div className="flex items-baseline gap-1">
      <span className={`num text-lg font-bold ${pctTone(changePct)}`}>
        {formatSignedPct(changePct)}
      </span>
      <TermTooltip term="changePct" />
    </div>
  );
}

/** 도착 후 배치와 같은 높이·순서. 자리가 어긋나면 값이 들어올 때 화면이 튄다. */
function HeaderSkeleton() {
  return (
    <div>
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="h-6 w-48" />
      <Skeleton className="mt-3 h-7 w-32" />
      <Skeleton className="mt-2 h-12 w-64" />
      <Skeleton className="mt-3 h-4 w-56" />
    </div>
  );
}
