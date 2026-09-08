"use client";

import type { components } from "@/api/schema";
import { ChartGrid, VOLUME_GRID_LINES } from "./ChartGrid";
import {
  VIEW_W,
  VOLUME_H,
  barX,
  makeYScale,
  polylineSegments,
  volumeMax,
  xPct,
} from "./chartScale";
import { ChartCursor, ChartReadout, type ReadoutRow } from "./ChartCursor";
import { formatCount, formatMultiple, formatYmd } from "@/lib/format";
import { TermTooltip } from "./TermTooltip";

type Bar = components["schemas"]["Bar"];

/** 급증 표시 캡의 높이와 막대와의 간격. 논리 단위(전체 높이 96 중). */
const CAP_H = 3;
const CAP_GAP = 3;

/**
 * 거래량 차트 — 막대 + 20일 평균선 + **급증일 강조** (T026 · 002 FR-011 · §2-4).
 *
 * > **거래량을 크게 다루는 이유** (`screens.md S5`): 초보자가 설명 없이 이해할 수 있는 유일한
 * > 보조 지표다 — "평소보다 많이 사고팔았다". 그리고 뉴스와 겹칠 때 의미가 폭발한다.
 *
 * ### 급증 판정을 화면이 하지 않는다
 *
 * `spike`는 서버가 보내 준다(`VolumeRatio`, 002 T007 — 자기 제외 20거래일 평균의 2배 이상).
 * 여기서 `volume > volumeAvg20 * 2`를 다시 쓰면 경계값(정확히 2배)과 20일 미만 구간에서
 * 백엔드와 갈라지고, **US2 겹침 캡션이 판정한 급증일과 차트가 강조하는 날이 달라진다**(SC-005).
 *
 * | 대상 | §2-4 |
 * | --- | --- |
 * | 평시 막대 | `line-faint` @55% |
 * | **급증 막대** | `neon-blue` 솔리드 **+ 위에 캡 + 범례** |
 * | 20일 평균선 | `line-faint` @70%, 1px dash |
 *
 * ### 색이 유일한 채널이면 안 된다
 *
 * §2-4는 급증 막대에 **그림자**를 요구하는데 넣을 수 없다 — 가로를 늘리는
 * `preserveAspectRatio="none"` 아래에서 SVG 필터는 함께 늘어나 한쪽으로 번진다(선은
 * `vectorEffect`가 막지만 필터에는 그런 장치가 없다).
 *
 * 그림자를 빼면 **색만 남는다.** AGENTS.md §6이 *"색만으로 의미를 전달하지 않는다"*를 금지하고,
 * 이 막대들은 US2 겹침 캡션이 가리키는 바로 그 날들이라(SC-005) 못 찾으면 데모가 무너진다.
 * 그래서 두 채널을 더한다 — ① 막대 위 **캡**(모양) ② **범례**(글자).
 * 캡은 막대와 같은 폭의 `rect`라 가로 왜곡을 막대와 똑같이 받는다(원·필터와 달리 어긋나지 않는다).
 *
 * §2-4 정정(그림자 → 캡+범례) 요청은 002 문서에 기록했다.
 */
export function VolumeChart({ bars }: { bars: readonly Bar[] }) {
  const avg20 = bars.map((b) => b.volumeAvg20);

  /*
   * 위 끝은 막대와 20일 평균선 중 큰 쪽이다 — 계산은 `chartScale.volumeMax`가 갖는다.
   * 세로축 눈금이 같은 함수를 지나야 눈금과 막대 높이가 어긋나지 않는다.
   */
  const max = volumeMax(bars);
  if (max === null || bars.length === 0) return null;

  /*
   * 거래량 축은 **0에서 시작한다.** 최솟값에서 시작하면 막대 길이의 비율이 거짓이 된다 —
   * 100만 주와 110만 주가 1:10으로 보인다. 가격 차트와 다른 점이다(가격은 절대값이 아니라
   * 움직임을 읽는 것이라 최솟값 기준이 맞다).
   */
  const toY = makeYScale(0, max, VOLUME_H);

  const barWidth = bars.length > 1 ? (VIEW_W / bars.length) * 0.7 : VIEW_W * 0.1;
  const avgPoints = polylineSegments(avg20, toY);
  const spikeCount = bars.filter((b) => b.spike).length;

  /* 커서 초점은 **막대 꼭대기**다 — 그 봉이 얼마인지를 가리키는 자리가 거기다. */
  const cursorPoints = bars.map((bar, i) => ({
    xPct: xPct(i, bars.length),
    yPct: (toY(bar.volume) / VOLUME_H) * 100,
  }));

  return (
    <div data-saw="volume">
      {/* 커서 오버레이가 여기를 덮는다 — 범례까지 덮지 않게 SVG만 감싼다. */}
      <div className="relative">
        <svg
          role="img"
          /* 이름이 **최대 거래량**까지 말한다 — 세로축 눈금은 `aria-hidden`이다(`ChartAxis` 참고). */
          aria-label={
            spikeCount > 0
              ? `거래량 차트 · 최대 ${formatCount(max)}주 · 20일 평균의 2배 이상인 날 ${spikeCount}일`
              : `거래량 차트 · 최대 ${formatCount(max)}주 · 20일 평균의 2배 이상인 날 없음`
          }
          viewBox={`0 0 ${VIEW_W} ${VOLUME_H}`}
          preserveAspectRatio="none"
          className="h-24 w-full"
        >
          {/* 격자가 도착할 때 사라지지 않게 스켈레톤과 같은 컴포넌트로 그린다 */}
          <ChartGrid lines={VOLUME_GRID_LINES} height={VOLUME_H} />

          {bars.map((bar, i) => {
            const top = toY(bar.volume);
            const x = barX(i, bars.length, barWidth);
            return (
              <g key={bar.date}>
                <rect
                  x={x}
                  y={top}
                  width={barWidth}
                  /* 거래량 0인 날(거래 정지)도 높이 0으로 두면 사라진다. 최소 1px은 남긴다 */
                  height={Math.max(VOLUME_H - top, 1)}
                  className={bar.spike ? "fill-neon-blue" : "fill-line-faint"}
                  fillOpacity={bar.spike ? 1 : 0.55}
                />
                {/* 급증 캡 — 색이 아닌 두 번째 채널(AGENTS.md §6). 위로 밀려 잘리지 않게 clamp */}
                {bar.spike && (
                  <rect
                    x={x}
                    y={Math.max(top - CAP_GAP - CAP_H, 0)}
                    width={barWidth}
                    height={CAP_H}
                    className="fill-neon-blue"
                  />
                )}
              </g>
            );
          })}

          {/* 평균선이 막대 위에 온다 — 기준선이 막대에 가리면 비교할 수가 없다 */}
          {avgPoints.map((points, i) => (
            <polyline
              key={`avg-${i}`}
              points={points}
              fill="none"
              className="stroke-line-faint"
              strokeOpacity={0.7}
              strokeWidth={1}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>

        <ChartCursor
          label="거래량"
          points={cursorPoints}
          readout={(i) => <ChartReadout date={bars[i].date} rows={volumeRows(bars[i])} />}
          valueText={(i) =>
            `${formatYmd(bars[i].date)} ${volumeRows(bars[i])
              .map((r) => `${r.label} ${r.value}`)
              .join(" · ")}`
          }
        />
      </div>

      <VolumeLegend hasSpike={spikeCount > 0} hasAvg={avgPoints.length > 0} />
    </div>
  );
}

/**
 * 커서 읽음창의 줄들.
 *
 * <p>**정확한 주식 수를 쓴다**(`formatCount`) — 축 눈금은 `4,281만`으로 줄이지만
 * (`formatCompactCount`) 읽음창은 "정확히 얼마인가"에 답하는 자리다.
 *
 * <p>배수는 `formatMultiple`이다 — **버림**이라 `1.9987`이 `2.0×`로 올라가 급증 표시와
 * 어긋나는 일이 없다. 배수와 `급증`을 한 줄에 두는 것은 둘이 같은 판정에서 나왔기 때문이다:
 * 따로 두면 `2.0×`인데 급증이 아닌 줄과 급증인 줄이 나란히 서서 사용자가 규칙을 되짚게 된다.
 *
 * <p>선행 20거래일이 모자라면 평균도 배수도 `null`이다 — **그 줄을 쓰지 않는다.**
 * `-`나 `0`으로 채우지 않는 것은 `screens.md §7`의 규칙이다.
 */
function volumeRows(bar: Bar): ReadoutRow[] {
  const rows: ReadoutRow[] = [{ label: "거래량", value: `${formatCount(bar.volume)}주` }];
  if (bar.volumeAvg20 !== null) {
    rows.push({ label: "20일 평균", value: `${formatCount(bar.volumeAvg20)}주` });
  }
  if (bar.volumeRatio !== null) {
    rows.push({
      label: "평소 대비",
      value: bar.spike ? `${formatMultiple(bar.volumeRatio)} 급증` : formatMultiple(bar.volumeRatio),
      // 급증은 §2-4가 정한 강조색이다. 의미색(호재·악재)이 아니라 **활성·강조**다(§2-2).
      tone: bar.spike ? "text-neon-blue" : undefined,
    });
  }
  return rows;
}

/**
 * **없는 것은 범례에도 없다** — 급증일이 0건인 종목에 `급증` 범례를 남기면 사용자는
 * 찾을 수 없는 막대를 찾는다. 선행 20거래일이 모자라 평균선이 아예 없는 구간도 같다.
 */
function VolumeLegend({ hasSpike, hasAvg }: { hasSpike: boolean; hasAvg: boolean }) {
  if (!hasSpike && !hasAvg) return null;

  return (
    <div className="mt-2 flex h-4 items-center gap-4 text-xs text-ink-faint">
      {hasAvg && (
        <div className="inline-flex items-center gap-1.5">
          <svg aria-hidden viewBox="0 0 16 2" className="h-0.5 w-4">
            <line
              x1={0}
              x2={16}
              y1={1}
              y2={1}
              className="stroke-line-faint"
              strokeOpacity={0.7}
              strokeWidth={2}
              strokeDasharray="4 3"
            />
          </svg>
          <span className="num">20일 평균</span>
          <TermTooltip term="volumeAvg20" />
        </div>
      )}
      {hasSpike && (
        <div className="inline-flex items-center gap-1.5">
          <svg aria-hidden viewBox="0 0 6 12" className="h-3 w-1.5">
            <rect x={0} y={0} width={6} height={3} className="fill-neon-blue" />
            <rect x={0} y={5} width={6} height={7} className="fill-neon-blue" />
          </svg>
          <span className="num">급증 · 20일 평균 2배 이상</span>
          <TermTooltip term="volumeSpike" />
        </div>
      )}
    </div>
  );
}
