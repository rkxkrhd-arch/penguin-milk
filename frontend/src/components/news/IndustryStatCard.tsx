"use client";

import type { NewsGlobe } from "@/api/news";
import { useGlobeStore } from "@/lib/globe/store";
import { industryLabel } from "@/lib/industry";
import { industryFillClass, industryTextClass } from "@/lib/industryColor";
import { LinkRow } from "@/components/ui/Row";
import { Meter } from "@/components/ui/Meter";
import { screenerHref } from "@/lib/routes";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

type Industry = NonNullable<NewsGlobe["industries"]>[number];

/**
 * 관심도 높은 업종 — 업종별 토픽 통계 (T074 · FR-023).
 *
 * <p><b>아래 `거래가 활발한 종목`과 짝이다</b>(2026-09-08 오너 결정). 둘이 나란히
 * <b>`관심은 여기에 · 돈은 여기로`</b>를 말한다 — 이쪽은 뉴스가 몰린 곳(업종), 저쪽은 실제로
 * 거래가 붙은 곳(종목)이다. 제목이 `업종별 토픽`이던 동안에는 그냥 집계표였고, 아래 카드가
 * 거래량만 말하게 되면서 <b>뉴스가 몰렸다는 사실을 말하는 자리가 화면에서 사라졌다.</b>
 * 그 절반을 이 카드가 맡는다.
 *
 * **호버하면 그 업종 토픽이 있는 국가 마커만 밝아진다.** 지구본은 업종을 모르므로
 * 서버가 준 `industries[].countries`를 스토어에 넣어 렌더러가 읽게 한다 —
 * 그래서 계약 추가 ②가 업종 합계가 아니라 **업종 × 국가 조합**을 요구했다.
 *
 * 클릭하면 스크리너(002)의 그 업종으로 간다.
 *
 * <h2>행의 색은 업종이 정한다 (2026-09-16 사용자 요청)</h2>
 * <p>라벨과 막대가 <b>그 업종의 포인트 컬러</b>를 쓴다(`lib/industryColor.ts`). 그전에는
 * 라벨이 2급 무채색, 막대가 전부 `neon-blue`였다 — 여섯 행이 같은 파랑이라 <b>막대는 길이만
 * 말하고 어느 업종인지는 왼쪽 글자 혼자</b> 지고 있었고, 그 파랑은 활성·강조의 의미색이라
 * "지금 고른 업종"으로 읽힐 여지도 있었다.
 *
 * <p><b>건수는 1급 무채색 그대로다.</b> 색이 업종을 말하고 숫자가 크기를 말한다 — 숫자까지
 * 물들이면 여섯 행에서 비교해야 할 값이 저마다 다른 색이 되어 세로로 견주기 어려워진다.
 */
export function IndustryStatCard({ industries }: { industries: Industry[] }) {
  const highlight = useGlobeStore((s) => s.highlight);

  // 바 길이는 **최다 업종 대비 비율**이다. 전체 합 대비로 하면 업종이 고를 때
  // 모든 바가 짧아져 차이가 안 보인다.
  const max = Math.max(...industries.map((i) => i.count));

  return (
    <InsightCard>
      {/*
        ⚠️ **머리에 총계를 두지 않는다**(FR-023 · `S15P21E103-215`). 아래 막대는 접지 않은
        업종별 토픽 수라, 그 합은 `GlobalSummaryCard`가 말하는 나라별 합과 다르다.
        둘을 한 화면에 나란히 두면 `N건`이라고 적힌 숫자 둘이 서로 다른 값을 말하게 된다.
        행의 건수는 그대로 남으므로 업종별 규모를 읽는 데에는 잃는 것이 없다 — FR-023과
        NW-08이 요구한 것도 행의 건수였다. `hint`는 아래 `OverlapCard`와 같은 `오늘`이다.
      */}
      <InsightCardHeader title="관심도 높은 업종" hint="오늘" />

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
              {/* 업종 이름은 이 행에서 색 점이 없는 유일한 자리라 글자가 색을 받는다(`AssetMix` 범례와 갈린다). */}
              <span className={`w-16 shrink-0 text-xs ${industryTextClass(item.industry)}`}>
                {industryLabel(item.industry)}
              </span>
              {/*
                바 자체에 테두리·배경을 주지 않는다 — 카드 안에 카드가 된다(FR-027).
                건수는 바로 옆에 텍스트로 있으므로 막대에 라벨을 주지 않는다(장식이다).
              */}
              <Meter
                percent={(item.count / max) * 100}
                fillClass={industryFillClass(item.industry)}
                className="flex-1"
              />
              <span className="num w-6 shrink-0 text-right text-xs text-ink">{item.count}</span>
            </LinkRow>
          </li>
        ))}
      </ul>
    </InsightCard>
  );
}
