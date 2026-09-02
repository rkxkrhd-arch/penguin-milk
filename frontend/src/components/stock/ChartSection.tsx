"use client";

import { useState } from "react";
import { DEFAULT_RANGE, type ChartRange } from "@/api/stocks";
import { useCompanyChart } from "@/lib/stocks";
import { AreaState } from "./AreaState";
import { ChartGridOnly, PRICE_GRID_LINES, VOLUME_GRID_LINES } from "./ChartGrid";
import { PRICE_H, PRICE_PAD, VOLUME_H } from "./chartScale";
import { PriceChart } from "./PriceChart";
import { RangeTabs } from "./RangeTabs";
import { Skeleton } from "./Skeleton";
import { VolumeChart } from "./VolumeChart";

/**
 * 차트 영역 — 기간 탭 + 가격 + 거래량 (T027 조립 · 002 FR-009·FR-028).
 *
 * ### 기간 상태를 여기가 갖는 이유
 *
 * 탭·가격·거래량 셋이 같은 `range`를 봐야 하고, 셋 다 한 번의 `/chart` 응답을 나눠 쓴다.
 * 상태를 위(서버 컴포넌트)로 올릴 수는 없고 아래로 내리면 셋이 각자 기간을 갖는다.
 *
 * ⚠️ **US2에서 이 상태는 위로 올라간다.** T037이 *"기간 탭 변경 시 차트·핀·뉴스가 함께
 * 갱신"*을 요구하는데, 관련 뉴스는 이 섹션 밖(아래 행)에 있다. 그때 `range`의 소유자는
 * 상세 화면 전체를 감싸는 클라이언트 경계가 된다. **지금 미리 올리지 않는 이유**는 US2 전에는
 * 이 섹션 밖에 `range`를 읽는 것이 없어서다 — 쓰지 않는 경계를 먼저 만들면 그 아래가 전부
 * 클라이언트 렌더로 내려간다(AGENTS.md §8).
 *
 * `useCompanyChart`는 `range`를 쿼리 키에 넣는다(`qk.companyChart`). 그래서 `3M`을 봤다가
 * `1Y`로 갔다 돌아오면 캐시가 살아 있고, **`3M` 캐시가 `1Y` 탭에 그려지는 일이 없다**.
 * 이 규칙은 `__tests__/ChartSection.test.tsx`가 잠근다.
 */
export function ChartSection({ companyId }: { companyId: number }) {
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);
  const { data, isPending, error, refetch } = useCompanyChart(companyId, range);

  /*
   * 봉이 0개인 응답 — 거래 정지·신규 상장이면 계약상 가능하다(`bars: []`).
   * 두 차트가 각자 `null`을 돌려주므로 **`거래량` 라벨만 남아 아무것도 없는 제목이 된다.**
   *
   * ⚠️ `AreaState`의 `empty`를 쓰지 않았다. `screens.md §7`이 정한 빈 상태 문구는 토픽 0건·
   * 관련 뉴스 0건·재무 없음뿐이고 **차트 데이터 없음 문구는 없다.** 없는 문구를 002가
   * 만들면 헌법 I 위반이라(스크리너 T010에서 같은 판단을 했다) 라벨만 감추고 격자를 남긴다 —
   * 축이 서 있으면 "고장"이 아니라 "그릴 것이 없음"으로 읽힌다. §7에 문구 추가를 요청했다.
   */
  const hasBars = (data?.bars.length ?? 0) > 0;

  return (
    <section aria-label="차트" className="glass mt-6 rounded-3xl p-6">
      <div className="flex items-center justify-end">
        <RangeTabs value={range} onChange={setRange} />
      </div>

      <div className="mt-2">
        <AreaState
          isPending={isPending}
          error={error}
          hasData={data !== undefined}
          onRetry={() => refetch()}
          skeleton={<ChartSkeleton />}
        >
          {data && (
            <>
              {hasBars ? (
                <PriceChart bars={data.bars} />
              ) : (
                <ChartGridOnly
                  lines={PRICE_GRID_LINES}
                  height={PRICE_H}
                  pad={PRICE_PAD}
                  className="h-64 w-full"
                />
              )}

              {/* 거래량 제목 — 무엇을 보는 막대인지 말해 준다(`screens.md S5`) */}
              {hasBars && <p className="mt-4 text-xs text-ink-faint">거래량</p>}

              {hasBars ? (
                <VolumeChart bars={data.bars} />
              ) : (
                <ChartGridOnly
                  lines={VOLUME_GRID_LINES}
                  height={VOLUME_H}
                  className="mt-4 h-24 w-full"
                />
              )}
            </>
          )}
        </AreaState>
      </div>
    </section>
  );
}

/**
 * 격자를 **먼저** 그린다 — `screens.md §7`이 *"차트는 그리드라인 먼저, 라인은 페이드인"*으로
 * 정해 놨다(FR-028). 데이터 없이도 축이 서 있으면 화면이 비어 보이지 않고, 선이 도착할 때
 * 높이가 변하지 않는다.
 *
 * ### 실물과 높이를 맞춘다
 *
 * 실물은 `가격 svg(h-64) + 범례(mt-2 h-4) + 거래량 라벨(mt-4 h-4) + 거래량 svg(h-24) +
 * 범례(mt-2 h-4)`다. 예전 스켈레톤에는 **범례 두 줄이 빠져 있어 실물이 약 48px 더 높았고**,
 * 도착하는 순간 아래 뉴스·지표 행이 밀렸다 — 스켈레톤을 둔 목적이 바로 그걸 막는 것이다.
 * 그래서 범례 자리까지 같은 높이로 잡아 둔다.
 *
 * 격자는 `ChartGridOnly`가 그린다 — 실물과 **같은 `viewBox`·같은 `ChartGrid`**를 지나므로
 * 줄 위치가 픽셀까지 같다. `animate-pulse`를 걸지 않는다(축은 계속 남는 것이다).
 */
function ChartSkeleton() {
  return (
    <div>
      <span className="sr-only">불러오는 중</span>
      <ChartGridOnly
        lines={PRICE_GRID_LINES}
        height={PRICE_H}
        pad={PRICE_PAD}
        className="h-64 w-full"
      />
      {/* 가격 범례 자리 — MA20이 있는 흔한 경우에 맞춘다 */}
      <Skeleton className="mt-2 h-4 w-24" />
      {/* 거래량 라벨 자리 */}
      <Skeleton className="mt-4 h-4 w-12" />
      <ChartGridOnly lines={VOLUME_GRID_LINES} height={VOLUME_H} className="h-24 w-full" />
      {/* 거래량 범례 자리 */}
      <Skeleton className="mt-2 h-4 w-40" />
    </div>
  );
}
