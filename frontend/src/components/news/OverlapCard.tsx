import type { NewsOverlaps } from "@/api/news";
import { formatMultiple, formatSignedPct } from "@/lib/format";
import { LinkRow } from "@/components/ui/Row";
import { companyHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";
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
            <LinkRow href={companyHref(item.company.id)}>
              <span className="num shrink-0 text-xs text-ink">{item.company.code}</span>
              <span className={`num shrink-0 text-xs ${pctTone(item.changePct)}`}>
                {formatSignedPct(item.changePct)}
              </span>
              <span className="num ml-auto shrink-0 text-xs text-ink-faint">
                {/* 배수는 소수 1자리 **버림**이다 — `formatMultiple`이 그 이유를 갖는다. */}
                거래량 {formatMultiple(item.volumeRatio)} · 뉴스 {item.topicCount}건
              </span>
            </LinkRow>
          </li>
        ))}
      </ul>
    </InsightCard>
  );
}
