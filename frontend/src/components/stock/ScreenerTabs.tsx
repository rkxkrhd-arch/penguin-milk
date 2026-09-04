"use client";

import type { ScreenerQuery } from "@/api/stocks";
import type { components } from "@/api/schema";
import { INDUSTRY_LABEL, type Industry } from "@/lib/industry";
import { Chip } from "@/components/ui/Chip";

type Market = components["schemas"]["Market"];
type Sort = NonNullable<ScreenerQuery["sort"]>;

export type { Market, Sort };

/**
 * 스크리너 탭 3종 — 업종 · 시장 · 정렬 (T044 · 002 FR-001·FR-002·FR-003 · `screens.md S6`).
 *
 * ```
 * 주식 거래소                                    시장 [ 미국 │ 국내 ]
 * 업종  [반도체] [자동차] [석유] [금융] [통신] [재생에너지]
 * 정렬  [많이 오른 순] [평소보다 많이 거래된 순] [이익 대비 싼 순] [잘 크고 있는 순]
 * ```
 *
 * ### 목록을 손으로 적지 않는다 (코드리뷰 2026-09-02)
 *
 * 처음에는 `readonly Industry[]` · `readonly {value: Sort}[]` 배열을 손으로 적어 두고
 * *"계약에서 파생시킨다"*고 주석에 써 놨다. **원소 타입만 파생이고 목록 완전성은 검사되지
 * 않았다** — 계약에 업종이 7번째로 생기면 `INDUSTRY_LABEL`(= `Record<Industry, string>`)은
 * 컴파일이 막혀 고쳐지지만, 여섯 개짜리 배열은 타입을 통과하고 **탭만 조용히 빠진다.**
 *
 * 이제 라벨 맵을 `Record<Industry|Market|Sort, string>`으로 두고 **목록은 `Object.keys`로
 * 파생시킨다.** 계약이 값을 늘리면 맵에서 컴파일이 막히고, 맵을 채우면 탭이 따라온다.
 *
 * ### 라벨의 출처
 *
 * 업종 라벨은 `lib/industry.ts`가 소유한다 — S5 헤더 칩·S1 업종별 토픽이 같은 말을 써야 한다.
 * **정렬 라벨은 FR-003이 "이 문구 그대로"로 못박았다** — 줄이거나 다듬으면 스펙 위반이다.
 */

/** FR-002 — 시장 탭. **기본은 `국내`**(KR). `screens.md S6`은 `[ 미국 │ 국내 ]` 순으로 그린다. */
const MARKET_LABEL: Record<Market, string> = {
  US: "미국",
  KR: "국내",
};

/** FR-003 — **라벨은 이 문구 그대로.** */
const SORT_LABEL: Record<Sort, string> = {
  change: "많이 오른 순",
  volume: "평소보다 많이 거래된 순",
  per: "이익 대비 싼 순",
  revenueYoy: "잘 크고 있는 순",
};

/**
 * 맵의 키가 곧 탭 목록이다.
 *
 * `Object.keys`가 `string[]`을 주므로 단언이 필요하지만, **완전성은 맵이 보장한다** —
 * 계약에 값이 늘면 `Record`가 컴파일을 막으므로 맵을 채우지 않고 지나갈 수 없다.
 * 순서는 객체 리터럴 작성 순서를 따른다(문자열 키는 삽입 순서가 보존된다).
 */
const INDUSTRIES = Object.keys(INDUSTRY_LABEL) as Industry[];
const MARKETS = Object.keys(MARKET_LABEL) as Market[];
const SORTS = Object.keys(SORT_LABEL) as Sort[];

export { INDUSTRIES, MARKETS, SORTS, MARKET_LABEL, SORT_LABEL };

export function MarketTabs({
  value,
  onChange,
}: {
  value: Market;
  onChange: (market: Market) => void;
}) {
  return (
    <div role="group" aria-label="시장" className="flex gap-1">
      {MARKETS.map((market) => (
        <Chip key={market} active={market === value} onClick={() => onChange(market)}>
          {MARKET_LABEL[market]}
        </Chip>
      ))}
    </div>
  );
}

export function IndustryTabs({
  value,
  onChange,
}: {
  value: Industry;
  onChange: (industry: Industry) => void;
}) {
  return (
    // 모바일에서 칩이 줄바꿈된다(§8 — "업종·정렬 칩 wrap")
    <div role="group" aria-label="업종" className="flex flex-wrap gap-1">
      {INDUSTRIES.map((industry) => (
        <Chip key={industry} active={industry === value} onClick={() => onChange(industry)}>
          {INDUSTRY_LABEL[industry]}
        </Chip>
      ))}
    </div>
  );
}

export function SortTabs({ value, onChange }: { value: Sort; onChange: (sort: Sort) => void }) {
  return (
    <div role="group" aria-label="정렬" className="flex flex-wrap gap-1">
      {SORTS.map((sort) => (
        <Chip key={sort} active={sort === value} onClick={() => onChange(sort)}>
          {SORT_LABEL[sort]}
        </Chip>
      ))}
    </div>
  );
}
