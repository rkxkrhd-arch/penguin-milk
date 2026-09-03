"use client";

import { useState } from "react";
import type { CountryCode } from "@/api/news";
import { AreaState } from "@/components/stock/AreaState";
import { BriefingPanel } from "@/components/news/BriefingPanel";
import { CountryFallbackList } from "@/components/news/CountryFallbackList";
import { CountryTooltip } from "@/components/news/CountryTooltip";
import { GlobeStage } from "@/components/news/GlobeStage";
import { IndustryStatCard } from "@/components/news/IndustryStatCard";
import { OverlapCard } from "@/components/news/OverlapCard";
import { TodaySummaryRow } from "@/components/news/TodaySummaryRow";
import { TrendingKeywordCard } from "@/components/news/TrendingKeywordCard";
import { getEngine } from "@/lib/globe/engine";
import { useGlobeStore } from "@/lib/globe/store";
import { markPanelClick } from "@/lib/perf";
import { useNewsGlobe, useNewsOverlaps, useTrendingKeywords } from "@/lib/news";

/**
 * 뉴스 페이지 — 지구본 + 오늘 요약 (005 US1·US5 · FR-001~007 · FR-022~027).
 *
 * **지구본을 카드로 감싸지 않는다.** 감싸는 순간 4번째 위젯이 되고, "1급은 지구본 하나"라는
 * 규칙이 깨진다(`screens.md §5 S1` · FR-027).
 */
export default function NewsPage() {
  const globe = useNewsGlobe();
  const overlaps = useNewsOverlaps();
  const trending = useTrendingKeywords();

  const selected = useGlobeStore((s) => s.selectedCountry);
  const select = useGlobeStore((s) => s.select);
  const [tooltip, setTooltip] = useState<{ code: CountryCode; x: number; y: number } | null>(null);

  const countries = globe.data?.countries ?? [];
  const hoveredCountry = tooltip ? countries.find((c) => c.code === tooltip.code) : undefined;
  const selectedCountry = countries.find((c) => c.code === selected) ?? null;

  /*
   * **데이터가 없는 카드는 통째로 숨긴다**(FR-026 · T077).
   * `AreaState`의 `empty`를 쓰지 않는 것이 의도다 — 그건 "이 영역은 비었습니다"를 그리는데,
   * 여기서 요구되는 것은 **자리 자체를 없애는 것**이다. `0건` 카드가 남으면 첫 화면이
   * 빈 상자로 채워지고 지구본이 그만큼 밀린다.
   *
   * 로딩 중에도 그리지 않는다. 스켈레톤 카드 셋이 떴다가 사라지면 화면이 덜컹인다 —
   * 이 카드들은 지구본을 읽는 보조 장치라 늦게 나타나도 손해가 없다.
   */
  const industries = globe.data?.industries ?? [];
  const overlapItems = overlaps.data?.items ?? [];
  const keywords = trending.data ?? [];

  return (
    <div className="starfield -mx-4 -my-6 flex min-h-[70vh] flex-col items-center gap-6 px-4 py-6">
      {globe.data && <TodaySummaryRow globe={globe.data} />}

      {/*
        좌우 열 + 가운데 지구본 (`screens.md §5 S1`). 데스크톱은 각 300px,
        모바일은 전폭 세로 스택이다 — 좁은 화면에서 3열은 지구본을 짓누른다.
      */}
      <div className="flex w-full flex-col items-center gap-6 lg:flex-row lg:items-start lg:justify-center">
        <div className="flex w-full flex-col gap-4 lg:w-[300px]">
          {industries.length > 0 && <IndustryStatCard industries={industries} />}
        </div>

        <div className="flex flex-col items-center gap-6">
          <div className="relative w-[min(78vmin,620px)]">
            <GlobeStage onPick={pickFromGlobe} onHoverChange={setTooltip} />
            {tooltip && hoveredCountry && (
              <CountryTooltip
                code={hoveredCountry.code}
                name={hoveredCountry.name}
                viewOnly={hoveredCountry.viewOnly}
                // 조회에 실패하면 지구본은 그대로 있고 **건수만 `—`** 가 된다.
                topicCount={globe.isError ? null : (hoveredCountry.topicCount ?? null)}
                x={tooltip.x}
                y={tooltip.y}
              />
            )}
          </div>

          {/*
            국가 목록은 **조건 없이 항상 있다**(FR-007). 지구본이 실패했을 때만 띄우면
            키보드 사용자는 영영 못 쓴다 — 캔버스는 정상이고 실패한 적이 없기 때문이다.
          */}
          <AreaState
            isPending={globe.isPending}
            error={globe.error}
            hasData={globe.data !== undefined}
            onRetry={() => void globe.refetch()}
            skeleton={<div className="h-8 w-64 animate-pulse rounded-full bg-line-faint/30" />}
          >
            <CountryFallbackList countries={countries} selected={selected} onSelect={pickFromList} />
          </AreaState>
        </div>

        <div className="flex w-full flex-col gap-4 lg:w-[300px]">
          {overlapItems.length > 0 && <OverlapCard items={overlapItems} />}
          {keywords.length > 0 && <TrendingKeywordCard keywords={keywords} />}
        </div>
      </div>

      <BriefingPanel country={selectedCountry} onClose={() => select(null, null)} />
    </div>
  );

  /**
   * 폴백 목록에서 고를 때도 지구본이 그 나라로 돈다(FR-006·007).
   * 중심 좌표는 지형에서 오므로 아직 로드 전이면 회전 없이 패널만 연다 —
   * 목록으로 고르는 사람에게 지형 로딩을 기다리게 하지 않는다.
   */
  function pickFromList(code: CountryCode) {
    const found = getEngine()?.geo?.countries.find((c) => c.code === code);
    pickFromGlobe(code, found?.centroid ?? null);
  }

  /** 지구본·목록 어느 쪽으로 골라도 같은 지점에서 계측이 시작된다(SC-001). */
  function pickFromGlobe(code: CountryCode, centroid: [number, number] | null) {
    markPanelClick();
    select(code, centroid);
  }
}
