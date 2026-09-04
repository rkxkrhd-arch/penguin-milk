"use client";

import type { ChartRange } from "@/api/stocks";
import { useCompanyChart, useCompanyTopics } from "@/lib/stocks";
import { Surface } from "@/components/ui/Surface";
import { AreaState } from "@/components/shell/AreaState";
import { ChartGridOnly, PRICE_GRID_LINES, VOLUME_GRID_LINES } from "./ChartGrid";
import { PRICE_H, PRICE_PAD, VOLUME_H } from "./chartScale";
import { PriceChart } from "./PriceChart";
import { RangeTabs } from "./RangeTabs";
import { Skeleton } from "@/components/ui/Skeleton";
import { groupTopicsByBar, TopicPinLane } from "./TopicPin";
import { VolumeChart } from "./VolumeChart";

/**
 * 차트 영역 — 기간 탭 + 가격(+토픽 핀) + 거래량 (T027·T037 · 002 FR-009·FR-014·FR-028).
 *
 * ### 기간 상태는 위가 갖는다 (T037, US2에서 바뀐 것)
 *
 * US1에서는 이 컴포넌트가 `range`를 직접 들고 있었다. **US2가 그걸 위로 올렸다** —
 * FR-015가 *"기간 탭에 연동된다"*를 관련 뉴스에도 요구하는데 그 목록은 이 섹션 밖(아래 행)에
 * 있기 때문이다. 이제 `StockDetailBody`가 소유하고 여기는 받아 쓴다.
 *
 * ### 핀은 차트와 같은 조회를 보지 않는다
 *
 * 봉은 `/chart`, 토픽은 `/topics`에서 온다. **일부러 나눠 둔 것**이다(FR-028) — 토픽 조회가
 * 실패해도 가격 라인은 그대로 있어야 한다. 핀만 사라진다.
 *
 * 반대로 핀과 아래 관련 뉴스 목록은 **같은 키**(`qk.companyTopics(id, range)`)를 쓴다.
 * TanStack Query가 요청을 한 번만 보내므로 둘이 다른 집합을 볼 수 없다(FR-015: *"핀과 같은
 * 토픽 집합"*).
 */
export function ChartSection({
  companyId,
  range,
  onRangeChange,
}: {
  companyId: number;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
}) {
  const { data, isPending, error, refetch } = useCompanyChart(companyId, range);
  const { data: topics } = useCompanyTopics(companyId, range);

  /*
   * 봉이 0개인 응답 — 거래 정지·신규 상장이면 계약상 가능하다(`bars: []`).
   * 두 차트가 각자 `null`을 돌려주므로 **`거래량` 라벨만 남아 아무것도 없는 제목이 된다.**
   *
   * ⚠️ `AreaState`의 `empty`를 쓰지 않았다. `screens.md §7`이 정한 빈 상태 문구는 토픽 0건·
   * 관련 뉴스 0건·재무 없음뿐이고 **차트 데이터 없음 문구는 없다.** 없는 문구를 002가
   * 만들면 헌법 I 위반이라(스크리너 T010에서 같은 판단을 했다) 라벨만 감추고 격자를 남긴다 —
   * 축이 서 있으면 "고장"이 아니라 "그릴 것이 없음"으로 읽힌다. §7에 문구 추가를 요청했다.
   */
  const bars = data?.bars ?? [];
  const hasBars = bars.length > 0;
  const pinGroups = groupTopicsByBar(topics?.items ?? [], bars);

  /*
   * 위쪽 여백을 갖지 않는다 — 이 섹션은 **본문 열의 첫 요소**이고, 그 위 간격은
   * `StockDetailShell`의 2열 행이 `mt-6`으로 만든다. 여기에 `mt-6`을 다시 두면
   * 차트 상단만 24px 내려가 **우측 주문 패널의 상단과 어긋난다**(2026-09-04).
   */
  return (
    <Surface as="section" aria-label="차트" radius="lg" pad="lg">
      <div className="flex items-center justify-end">
        <RangeTabs value={range} onChange={onRangeChange} />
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
                /*
                 * 핀 레인이 가격 차트 위에 겹친다 — 그래서 `relative`가 필요하다.
                 * 레인 자체는 `pointer-events-none`이고 핀만 클릭을 받는다(AGENTS.md §7).
                 */
                <div className="relative">
                  <PriceChart bars={bars} />
                  <TopicPinLane groups={pinGroups} />
                </div>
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
                <VolumeChart bars={bars} />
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
    </Surface>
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
