"use client";

import type { NewsGlobe } from "@/api/news";
import { useGlobeStore } from "@/lib/globe/store";
import { industryLabel } from "@/lib/industry";
import { LinkRow } from "@/components/ui/Row";
import { Meter } from "@/components/ui/Meter";
import { screenerHref } from "@/lib/routes";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

type Industry = NonNullable<NewsGlobe["industries"]>[number];

/**
 * 업종별 토픽 통계 (T074 · FR-023).
 *
 * **호버하면 그 업종 토픽이 있는 국가 마커만 밝아진다.** 지구본은 업종을 모르므로
 * 서버가 준 `industries[].countries`를 스토어에 넣어 렌더러가 읽게 한다 —
 * 그래서 계약 추가 ②가 업종 합계가 아니라 **업종 × 국가 조합**을 요구했다.
 *
 * 클릭하면 스크리너(002)의 그 업종으로 간다.
 */
export function IndustryStatCard({ industries }: { industries: Industry[] }) {
  const highlight = useGlobeStore((s) => s.highlight);

  // 바 길이는 **최다 업종 대비 비율**이다. 전체 합 대비로 하면 업종이 고를 때
  // 모든 바가 짧아져 차이가 안 보인다.
  const max = Math.max(...industries.map((i) => i.count));
  const total = industries.reduce((sum, i) => sum + i.count, 0);

  return (
    <InsightCard>
      <InsightCardHeader title="업종별 토픽" hint={`오늘 ${total}건`} />

      <ul
        className="flex flex-col gap-2"
        // 목록을 벗어나면 강조를 반드시 푼다. 행 단위로만 처리하면 커서가 카드 밖으로
        // 빠르게 나갈 때 마지막 강조가 남아 지구본이 어두운 채로 굳는다.
        onMouseLeave={() => highlight([])}
      >
        {industries.map((item) => (
          <li key={item.industry}>
            <LinkRow
              href={screenerHref(item.industry)}
              onMouseEnter={() => highlight(item.countries)}
              onFocus={() => highlight(item.countries)}
              onBlur={() => highlight([])}
            >
              <span className="w-16 shrink-0 text-xs text-ink-dim">
                {industryLabel(item.industry)}
              </span>
              {/*
                바 자체에 테두리·배경을 주지 않는다 — 카드 안에 카드가 된다(FR-027).
                건수는 바로 옆에 텍스트로 있으므로 막대에 라벨을 주지 않는다(장식이다).
              */}
              <Meter percent={(item.count / max) * 100} className="flex-1" />
              <span className="num w-6 shrink-0 text-right text-xs text-ink">{item.count}</span>
            </LinkRow>
          </li>
        ))}
      </ul>
    </InsightCard>
  );
}
