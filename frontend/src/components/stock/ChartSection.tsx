"use client";

import type { components } from "@/api/schema";
import type { ChartRange } from "@/api/stocks";
import { useCompanyChart, useCompanyDetail, useCompanyTopics } from "@/lib/stocks";
import { AreaState } from "@/components/shell/AreaState";
import { ChartAxisRow, DateAxis, ValueAxis } from "./ChartAxis";
import { ChartGridOnly, PRICE_GRID_LINES, VOLUME_GRID_LINES } from "./ChartGrid";
import { PRICE_H, PRICE_PAD, VOLUME_H, axisTicks, priceExtent, volumeMax } from "./chartScale";
import { formatCompactCount, formatLocalPrice } from "@/lib/format";
import { PriceChart } from "./PriceChart";
import { RangeTabs } from "./RangeTabs";
import { Skeleton } from "@/components/ui/Skeleton";
import { TermTooltip } from "./TermTooltip";
import { groupTopicsByBar, TopicPinLane } from "./TopicPin";
import { VolumeChart } from "./VolumeChart";

type Bar = components["schemas"]["Bar"];
type Currency = components["schemas"]["Currency"];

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
   * **통화는 `/chart`가 주지 않는다.** 봉의 `close`는 종목 통화의 값인데(백엔드 `getCloseLocal`)
   * 어느 통화인지는 `/companies/{id}`에만 있다. 그래서 헤더가 이미 쓰고 있는 훅을 여기서도 쓴다 —
   * **같은 쿼리 키라 요청은 한 번만 나간다**(핀과 관련 뉴스가 `/topics`를 나눠 쓰는 것과 같다).
   *
   * 실패하거나 아직 안 왔으면 `undefined`다. 그때 눈금은 **기호를 추측하지 않고** 숫자만 쓴다
   * (`lib/format.formatLocalPrice`) — `$`를 붙였다가 `₩`로 바꾸는 것이 조용한 거짓말이다.
   */
  const currency = useCompanyDetail(companyId).data?.company.currency;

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
   * **표면을 갖지 않는다** (2026-09-16). 예전에는 이 섹션이 자기 `glass` 카드였고 종목
   * 정보(`PriceHeader`)는 그 위 배경에 맨몸으로 놓여 있었다 — 같은 종목을 말하는 두 덩어리가
   * 서로 다른 층에 있어 **경계가 하나 더 생겼다.** 이제 둘을 한 카드에 담고, 그 카드는
   * `StockDetailBody`가 만든다.
   *
   * 위쪽 여백도 갖지 않는다. 헤더와의 간격은 카드 안에서 그쪽이 정한다.
   */
  return (
    /*
      `data-saw="chart"`가 이 섹션에 있는 이유 (003 FR-007 · `lib/useSawWatch.ts`).

      스펙이 차트 확인으로 인정하는 신호가 셋이다 — **기간 탭 변경**·마커 클릭·차트 호버.
      그 셋이 이 섹션 안에 흩어져 있고, 기간 탭은 플롯 밖(위 줄)에 있다. 플롯에만 표시를
      붙이면 탭을 눌러 3M·1Y를 오간 사람이 차트를 안 본 것이 된다.

      **거래량은 이 안에 있지만 따로 센다.** 판정이 `closest`로 가장 가까운 표시를 집으므로
      `VolumeChart`의 `data-saw="volume"`이 먼저 걸린다 — 거래량을 만져도 차트는 켜지지 않는다.
    */
    <section data-saw="chart" aria-label="차트">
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
                 * 축 눈금 칸 + 플롯. **핀 레인은 플롯 열 안에** 있다(`ChartAxisRow`가 그 열을
                 * `relative`로 준다) — 눈금 칸까지 덮으면 핀의 `left: %`가 봉보다 왼쪽으로 밀린다.
                 * 레인 자체는 `pointer-events-none`이고 핀만 클릭을 받는다(AGENTS.md §7).
                 */
                <ChartAxisRow axis={<PriceAxis bars={bars} currency={currency} />}>
                  <PriceChart bars={bars} currency={currency} />
                  <TopicPinLane groups={pinGroups} />
                </ChartAxisRow>
              ) : (
                <ChartAxisRow>
                  <ChartGridOnly
                    lines={PRICE_GRID_LINES}
                    height={PRICE_H}
                    pad={PRICE_PAD}
                    className="h-64 w-full"
                  />
                </ChartAxisRow>
              )}

              {/*
                거래량 제목 — 무엇을 보는 막대인지 말해 준다(`screens.md S5`).
                ⓘ를 붙인 이유는 거래량을 크게 다룬 근거와 짝이다: *"설명 없이 이해할 수 있는
                유일한 보조 지표"*라도 **무엇을 세는 숫자인지**와 **방향을 말하지 않는다는 것**은
                따로 말해 줘야 한다.
              */}
              {hasBars && (
                /*
                 * ⚠️ `<p>`가 아니라 `<div>`다. `ui/Tooltip`이 트리거를 `<div>`로 감싸는데
                 * `<p>` 안에 `<div>`가 오면 **HTML 파서가 `<p>`를 먼저 닫아 버려** 서버 렌더와
                 * 클라이언트 렌더의 트리가 갈린다(하이드레이션 불일치).
                 */
                <div className="mt-4 flex h-4 items-center gap-1 text-xs text-ink-faint">
                  거래량
                  <TermTooltip term="volume" />
                </div>
              )}

              <div className={hasBars ? "" : "mt-4"}>
                {hasBars ? (
                  <ChartAxisRow axis={<VolumeAxis bars={bars} />}>
                    <VolumeChart bars={bars} />
                  </ChartAxisRow>
                ) : (
                  <ChartAxisRow>
                    <ChartGridOnly
                      lines={VOLUME_GRID_LINES}
                      height={VOLUME_H}
                      className="h-12 w-full"
                    />
                  </ChartAxisRow>
                )}
              </div>

              {/*
                가로축은 **맨 아래 하나**다. 두 차트가 같은 봉을 같은 순서로 그리므로 x축도 하나면
                된다 — 위아래로 두 벌을 두면 같은 날짜가 두 번 적히고 세로 공간만 먹는다.
              */}
              {hasBars && (
                <div className="mt-1">
                  <ChartAxisRow>
                    <DateAxis dates={bars.map((b) => b.date)} />
                  </ChartAxisRow>
                </div>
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
 * 실물은 `가격 svg(h-64) + 범례(mt-2 h-4) + 거래량 라벨(mt-4 h-4) + 거래량 svg(h-12) +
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
      {/*
        눈금 칸은 **비워 둔다.** 도착 전에 그럴듯한 숫자를 그리지 않는다(`AGENTS.md §3`) —
        진짜 값으로 소리 없이 갈아끼워지는 것이 그 규칙이 막으려는 일이다. 칸의 폭은
        `ChartAxisRow`가 잡으므로 값이 도착해도 플롯의 왼쪽 끝이 움직이지 않는다.
      */}
      <ChartAxisRow>
        <ChartGridOnly
          lines={PRICE_GRID_LINES}
          height={PRICE_H}
          pad={PRICE_PAD}
          className="h-64 w-full"
        />
      </ChartAxisRow>
      {/* 가격 범례 자리 — MA20이 있는 흔한 경우에 맞춘다 */}
      <Skeleton className="mt-2 h-4 w-24" />
      {/* 거래량 라벨 자리 */}
      <Skeleton className="mt-4 h-4 w-12" />
      <ChartAxisRow>
        <ChartGridOnly lines={VOLUME_GRID_LINES} height={VOLUME_H} className="h-12 w-full" />
      </ChartAxisRow>
      {/* 거래량 범례 자리 */}
      <Skeleton className="mt-2 h-4 w-40" />
      {/* 가로축(날짜) 자리 — 없으면 도착할 때 겹침 캡션과 아래 행이 20px 밀린다 */}
      <Skeleton className="mt-1 h-4 w-full" />
    </div>
  );
}

/**
 * 가격 세로축 — 격자 5줄에 값 다섯.
 *
 * 범위는 `priceExtent`, 줄 자리는 `gridY`다. **`PriceChart`와 같은 함수를 지난다** —
 * 각자 계산하면 눈금이 가리키는 값과 선의 높이가 조용히 어긋난다.
 */
function PriceAxis({ bars, currency }: { bars: readonly Bar[]; currency?: Currency }) {
  const bounds = priceExtent(bars);
  return (
    <ValueAxis
      className="h-64"
      lines={PRICE_GRID_LINES}
      height={PRICE_H}
      pad={PRICE_PAD}
      values={
        bounds
          ? axisTicks(bounds.min, bounds.max, PRICE_GRID_LINES).map((v) =>
              formatLocalPrice(v, currency),
            )
          : []
      }
    />
  );
}

/**
 * 거래량 세로축 — 격자 3줄에 `최대 / 절반 / 0`.
 *
 * **축약해서 쓴다**(`formatCompactCount`) — `42,812,000`은 56px 칸에 들어가지 않고 세 줄이
 * 붙어 읽히지 않는다. 정확한 값은 커서 읽음창이 준다.
 */
function VolumeAxis({ bars }: { bars: readonly Bar[] }) {
  const max = volumeMax(bars);
  return (
    <ValueAxis
      className="h-12"
      lines={VOLUME_GRID_LINES}
      height={VOLUME_H}
      /* 아래 끝은 언제나 0이다 — 막대 길이의 비율이 거짓이 되지 않게(`VolumeChart` 참고). */
      values={max === null ? [] : axisTicks(0, max, VOLUME_GRID_LINES).map(formatCompactCount)}
    />
  );
}
