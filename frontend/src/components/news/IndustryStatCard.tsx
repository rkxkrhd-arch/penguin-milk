"use client";

import type { NewsGlobe } from "@/api/news";
import { useGlobeStore } from "@/lib/globe/store";
import { screenerHref } from "@/lib/routes";
import { IndustryRatioBar } from "./IndustryRatioBar";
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
 * <h2>2026-09-18 — 여섯 행에서 한 줄 막대로 (오너 요청)</h2>
 * <p>*"관심도 높은 업종이 영역 차지를 너무 많이 해"*. 업종마다 한 행이라 카드가 여섯 줄이었고,
 * 좌측 열에서 그 아래 카드를 밀어냈다. <b>그림과 규칙은 `IndustryRatioBar`가 갖는다</b> —
 * 브리핑 패널의 업종 분포가 같은 것을 쓰므로 두 곳이 같은 모양이어야 한다.
 *
 * <p><b>이 카드가 남긴 것은 셋이다.</b> 카드 껍데기와 머리, 지구본 강조(FR-023)를 스토어에
 * 잇는 배선, 스크리너 목적지. 나머지(길이·색·툴팁·범례)는 전부 그 컴포넌트로 내려갔다.
 */
export function IndustryStatCard({ industries }: { industries: Industry[] }) {
  const highlight = useGlobeStore((s) => s.highlight);

  return (
    <InsightCard>
      {/*
        ⚠️ **머리에 총계를 두지 않는다**(FR-023 · `S15P21E103-215`). 막대는 접지 않은
        업종별 토픽 수라, 그 합은 `GlobalSummaryCard`가 말하는 나라별 합과 다르다.
        둘을 한 화면에 나란히 두면 `N건`이라고 적힌 숫자 둘이 서로 다른 값을 말하게 된다.
        업종별 규모는 조각 폭과 툴팁이 말하므로 잃는 것이 없다. `hint`는 아래 `OverlapCard`와
        같은 `오늘`이다.
      */}
      <InsightCardHeader title="관심도 높은 업종" hint="오늘" />

      {/*
        강조를 푸는 것도 같은 배선이다 — 컴포넌트가 상자를 벗어나는 순간 빈 배열을 준다.
        `highlight`를 그대로 넘기는 것이 가능한 이유는 `IndustrySlice.countries`가 계약의
        `CountryCode`로 좁혀져 있어서다 — 스토어가 받는 것과 같은 타입이라 캐스트가 없다.
      */}
      <IndustryRatioBar items={industries} hrefFor={screenerHref} onHighlight={highlight} />
    </InsightCard>
  );
}
