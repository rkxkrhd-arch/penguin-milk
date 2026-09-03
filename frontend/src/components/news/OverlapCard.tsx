import Link from "next/link";
import type { NewsOverlaps } from "@/api/news";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

type Overlap = NewsOverlaps["items"][number];

/**
 * 오늘의 겹침 — 뉴스와 거래량이 같이 튄 종목 (T075 · FR-024).
 *
 * **이 카드가 이 서비스의 명제를 진입 즉시 증명한다** — *"뉴스가 종목으로 이어진다"*.
 * 그전에는 종목 상세까지 들어가야 만났다.
 *
 * 판정은 002 겹침 캡션과 **같은 계산**이다(SC-010). 화면은 서버가 준 값을 그리기만 한다 —
 * 여기서 배수 기준을 다시 쓰면 같은 날 첫 화면과 종목 상세가 다른 종목을 지목한다.
 */
export function OverlapCard({ items }: { items: Overlap[] }) {
  return (
    <InsightCard>
      <InsightCardHeader title="오늘의 겹침" hint="오늘" />

      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.company.id}>
            <Link
              href={`/stocks/${item.company.id}`}
              className="flex items-center gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-void-2"
            >
              <span className="num shrink-0 text-xs text-ink">{item.company.code}</span>
              <span
                className={
                  "num shrink-0 text-xs " +
                  (item.changePct < 0 ? "text-neon-pink" : "text-neon-emerald")
                }
              >
                {item.changePct >= 0 ? "+" : ""}
                {item.changePct.toFixed(2)}%
              </span>
              <span className="num ml-auto shrink-0 text-[11px] text-ink-faint">
                {/* 배수는 소수 1자리면 충분하다 — `3.2×`가 `3.21×`보다 읽힌다. */}
                거래량 {item.volumeRatio.toFixed(1)}× · 뉴스 {item.topicCount}건
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </InsightCard>
  );
}
