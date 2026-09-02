"use client";

import { DelayedBadge } from "@/components/shell/DelayedBadge";
import { FxRateLabel } from "@/components/shell/FxRateLabel";
import { useCompanyDetail } from "@/lib/stocks";
import { formatSignedPct, roundedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { AreaState } from "./AreaState";
import { DualCurrency } from "./DualCurrency";
import { Skeleton } from "./Skeleton";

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
  const { company, quote, priceKrw, week52, fx } = detail;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* 업종 칩 — 국가 배지와 같은 형태(`screens.md S2`). 업종은 의미색도 국가색도 아니다 */}
        <span className="rounded-lg border border-glass-border bg-void-2 px-3 py-1 text-xs text-ink-dim">
          {industryLabel(company.industry)}
        </span>
        <span className="num text-lg font-bold text-ink">{company.code}</span>
        <span className="text-lg text-ink-dim">{company.name}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1">
        <DualCurrency priceKrw={priceKrw} price={quote.price} currency={company.currency} />
        <ChangePct changePct={quote.changePct} />
      </div>

      {/*
       * FR-012 — 52주 최고 대비. 신규 상장이면 계약이 `week52: null`을 준다.
       * 그때는 `0%`나 `-`를 그리지 않고 줄째 없앤다(FR-023 · §7).
       */}
      {week52 && (
        <p className="num mt-1 text-xs text-ink-faint">
          52주 최고 대비 {week52.fromHighPct.toFixed(1)}%
        </p>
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
  const shown = roundedPct(changePct);
  const tone = shown > 0 ? "text-neon-emerald" : shown < 0 ? "text-neon-pink" : "text-ink-dim";

  return <span className={`num text-lg font-bold ${tone}`}>{formatSignedPct(changePct)}</span>;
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
