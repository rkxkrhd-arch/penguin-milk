import type { TrendingKeywords } from "@/api/news";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";
import { KeywordChip } from "./KeywordChip";

/**
 * 급증 키워드 (T076 · FR-025).
 *
 * **칩 컴포넌트를 새로 만들지 않는다** — 브리핑 패널의 `KeywordChip`(T043)을 그대로 쓴다.
 * 같은 모양의 칩을 두 벌 두면 006 검색으로 가는 목적지도 두 곳이 된다.
 *
 * 데이터는 006 소유다. 005는 화면만 갖는다 — 006 `/api/search`의 `suggestions`와
 * **같은 산출**이어야 첫 화면의 칩과 검색 제안이 어긋나지 않는다(SC-010).
 */
export function TrendingKeywordCard({ keywords }: { keywords: TrendingKeywords }) {
  return (
    <InsightCard>
      <InsightCardHeader title="급증 키워드" hint="최근 7일" />

      <div className="flex flex-wrap gap-1">
        {keywords.map((k) => (
          <KeywordChip key={k.id} term={k.term} />
        ))}
      </div>
    </InsightCard>
  );
}
