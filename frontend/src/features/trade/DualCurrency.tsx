import { formatKrw } from "@/lib/format";
import { usd } from "./format";

/**
 * 원화·달러 병기 — `AGENTS.md §5`가 003 몫으로 예고한 그 컴포넌트다.
 *
 * <p><b>원화가 1급이고 달러는 보조다</b>(헌법 II, `screens.md S5` 헤더 표).
 * 기준 통화는 KRW 하나이므로 헤더·랭킹에는 병기하지 않고(FR-011), 병기가 필요한 자리는
 * 003의 거래·지갑 화면뿐이다. 그 자리들이 각자 `₩`와 `$`를 조립하면 크기·순서·색이
 * 화면마다 어긋나므로 여기 하나로 모은다.
 *
 * @param usdAmount 달러 값. **국내 종목은 `null`** — 그러면 원화 한 줄만 나온다.
 * @param layout `stack`은 주문 패널의 예상 금액처럼 원화가 큰 자리, `inline`은 목록 행.
 */
export function DualCurrency({
  krw,
  usdAmount,
  layout = "inline",
  className = "",
}: {
  krw: number;
  usdAmount?: number | null;
  layout?: "inline" | "stack";
  className?: string;
}) {
  if (layout === "stack") {
    return (
      <div className={className}>
        <p className="num font-display text-2xl font-bold text-ink">{formatKrw(krw)}</p>
        {usdAmount != null && <p className="num text-sm text-ink-faint">{usd(usdAmount)}</p>}
      </div>
    );
  }

  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className="num text-ink">{formatKrw(krw)}</span>
      {usdAmount != null && <span className="num text-xs text-ink-faint">{usd(usdAmount)}</span>}
    </span>
  );
}
