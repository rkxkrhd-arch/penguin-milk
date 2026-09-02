"use client";

import { useState } from "react";
import type { CountryCode } from "@/api/news";
import { AreaState } from "@/components/stock/AreaState";
import { BriefingPanel } from "@/components/news/BriefingPanel";
import { CountryFallbackList } from "@/components/news/CountryFallbackList";
import { CountryTooltip } from "@/components/news/CountryTooltip";
import { GlobeStage } from "@/components/news/GlobeStage";
import { SearchEntryIcon } from "@/components/news/SearchEntryIcon";
import { useNewsGlobe } from "@/lib/news";
import { getEngine } from "@/lib/globe/engine";
import { useGlobeStore } from "@/lib/globe/store";

/**
 * 뉴스 페이지 — 지구본 (005 US1 · FR-001~007).
 *
 * **지구본을 카드로 감싸지 않는다.** 감싸는 순간 4번째 위젯이 되고, "1급은 지구본 하나"라는
 * 규칙이 깨진다(`screens.md §5 S1`).
 */
export default function NewsPage() {
  const globe = useNewsGlobe();
  const selected = useGlobeStore((s) => s.selectedCountry);
  const select = useGlobeStore((s) => s.select);
  const [tooltip, setTooltip] = useState<{ code: CountryCode; x: number; y: number } | null>(null);

  const countries = globe.data?.countries ?? [];
  const hoveredCountry = tooltip ? countries.find((c) => c.code === tooltip.code) : undefined;
  const selectedCountry = countries.find((c) => c.code === selected) ?? null;

  /**
   * 폴백 목록에서 고를 때도 지구본이 그 나라로 돈다(FR-006·007).
   * 중심 좌표는 지형에서 오므로 아직 로드 전이면 회전 없이 패널만 연다 —
   * 목록으로 고르는 사람에게 지형 로딩을 기다리게 하지 않는다.
   */
  function pickFromList(code: CountryCode) {
    const found = getEngine()?.geo?.countries.find((c) => c.code === code);
    select(code, found?.centroid ?? null);
  }

  return (
    <div className="starfield -mx-4 -my-6 flex min-h-[70vh] flex-col items-center gap-6 px-4 py-6">
      {/*
        검색 진입 (FR-019). ⚠️ **임시 자리다** — 최종은 오늘 요약 줄 우측이고
        US5의 T072가 요약 줄을 만들면서 흡수한다.
      */}
      <div className="flex w-full max-w-[min(78vmin,620px)] justify-end">
        <SearchEntryIcon />
      </div>

      {/*
        지구본 무대 — `min(78vmin, 620px)`(screens.md §5 S1). 620이 상한인 이유는
        1440×900에서 제목까지 872px로 폴드 안에 들어가기 때문이다.
        모바일은 vmin이 알아서 줄인다(T034) — 임의 px 분기를 두지 않는다(AGENTS.md §2).
      */}
      <div className="relative w-[min(78vmin,620px)]">
        <GlobeStage onPick={select} onHoverChange={setTooltip} />
        {tooltip && hoveredCountry && (
          <CountryTooltip
            code={hoveredCountry.code}
            name={hoveredCountry.name}
            viewOnly={hoveredCountry.viewOnly}
            // 조회에 실패하면 지구본은 그대로 있고 **건수만 `—`** 가 된다(spec.md Edge Case).
            topicCount={globe.isError ? null : (hoveredCountry.topicCount ?? null)}
            x={tooltip.x}
            y={tooltip.y}
          />
        )}
      </div>

      {/*
        국가 목록은 **조건 없이 항상 있다**(FR-007). 지구본이 실패했을 때만 띄우면
        키보드 사용자는 영영 못 쓴다 — 캔버스는 정상이고 실패한 적이 없기 때문이다.
        조회 실패·로딩은 이 목록에만 걸린다. 지구본은 데이터 없이도 돈다.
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

      <BriefingPanel country={selectedCountry} onClose={() => select(null, null)} />
    </div>
  );
}
