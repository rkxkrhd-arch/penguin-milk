"use client";

import { useFx } from "@/lib/fx";
import { FX_UNAVAILABLE_MESSAGE } from "./FxUnavailable";
import { formatHhmm, formatRate } from "@/lib/format";
import { StaleFxBadge } from "./StaleFxBadge";

/**
 * FR-015 — `오늘의 기준환율 ₩1,3xx.xx · 고시 HH:MM` (T055).
 * 미국 종목 화면·랭킹 화면이 삽입한다. 3급 정보라 ink-faint(§2-9에서 4.93:1 확인).
 */
export function FxRateLabel() {
  const { fx, unavailable, stale, isLoading } = useFx();

  if (isLoading) return <span className="text-xs text-ink-faint">기준환율 불러오는 중</span>;
  // 문구는 `FxUnavailable`이 갖는다 — 금액 자리와 이 줄이 다른 말을 하면 안 된다(T056).
  if (unavailable || !fx)
    return <span className="text-xs text-ink-faint">{FX_UNAVAILABLE_MESSAGE}</span>;

  return (
    <span className="num inline-flex items-center gap-2 text-xs text-ink-faint">
      <span>
        오늘의 기준환율 {formatRate(fx.rate)} · 고시 {formatHhmm(fx.asOf)}
      </span>
      {stale && <StaleFxBadge />}
    </span>
  );
}
