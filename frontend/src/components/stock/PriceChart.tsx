"use client";

import type { components } from "@/api/schema";
import { ChartGrid, PRICE_GRID_LINES } from "./ChartGrid";
import {
  PRICE_H,
  PRICE_PAD,
  VIEW_W,
  makeYScale,
  polylineSegments,
  priceExtent,
  xPct,
  yPct,
} from "./chartScale";
import { ChartCursor, ChartReadout, type ReadoutRow } from "./ChartCursor";
import { formatLocalPrice, formatYmd } from "@/lib/format";
import { TermTooltip } from "./TermTooltip";

type Bar = components["schemas"]["Bar"];
type Currency = components["schemas"]["Currency"];

/**
 * 가격 차트 — **커스텀 SVG** (T025 · 002 FR-009·FR-010 · `research.md R-01`).
 *
 * 라이브러리를 쓰지 않는 이유는 R-01에 있다: 디자인 토큰 변수·CSS 애니메이션·DOM 위에 얹는
 * 오버레이가 캔버스에서는 안 되고, 최대 구간 `1Y`가 250봉이라 규모가 라이브러리를 정당화하지
 * 않는다. (R-01이 첫 근거로 든 **토픽 핀**은 2026-09-21에 걷혔다 — 나머지 근거는 그대로다.)
 *
 * ### 그리는 것 (§2-4 차트 토큰)
 *
 * | 계열 | 스펙 |
 * | --- | --- |
 * | 가격 라인 | 상승 `neon-emerald` / 하락 `neon-pink` / **보합 `ink-dim`** |
 * | MA20 | `neon-blue` @85%, 1.5px 실선 |
 * | MA60 | `line-faint`, 1.5px, dash `4 3` |
 *
 * 격자는 `ChartGrid`가 그린다 — 스켈레톤과 같은 컴포넌트라 도착할 때 줄이 움직이지 않는다.
 * **세로축 눈금은 `ChartSection`이 이 옆에 붙인다**({@link ./ChartAxis.ValueAxis}) — 눈금이 SVG
 * 안에 있으면 `preserveAspectRatio="none"`에 글자가 함께 늘어난다.
 *
 * 겹침 캡션(T036)은 **US2**가 이 아래에 놓는다. 002 Phase 4다. 같은 자리에 있던 토픽
 * 핀(T034)은 2026-09-21에 걷혔다 — **차트 위에 얹히는 것은 커서 오버레이 하나다.**
 */
export function PriceChart({
  bars,
  currency,
}: {
  bars: readonly Bar[];
  /** 봉의 통화. 아직 모르면 커서가 기호 없이 숫자만 쓴다(`formatLocalPrice`). */
  currency?: Currency;
}) {
  const closes = bars.map((b) => b.close);
  const ma20 = bars.map((b) => b.ma20);
  const ma60 = bars.map((b) => b.ma60);

  /*
   * 세 계열이 한 축을 쓴다. **범위 계산은 `chartScale.priceExtent`가 갖는다** — 세로축 눈금이
   * 같은 함수를 지나야 눈금이 가리키는 값과 선의 높이가 어긋나지 않는다.
   */
  const bounds = priceExtent(bars);
  if (!bounds || bars.length === 0) return null;

  const toY = makeYScale(bounds.min, bounds.max, PRICE_H - PRICE_PAD * 2);
  const y = (v: number) => toY(v) + PRICE_PAD;

  /*
   * 방향은 **표시 구간 전체**다 — 첫 종가 대비 마지막 종가. 헤더의 등락률(전일 대비)과 다른
   * 축이라 값이 반대일 수 있다: 오늘은 내렸지만 3개월로는 오른 종목이 그렇다. 차트 색이
   * 차트가 보여주는 구간을 말하는 것이 맞다.
   *
   * **보합을 상승에 묶지 않는다.** `>=`로 두면 거래 정지 종목이나 첫·끝 종가가 같은 구간이
   * 초록으로 칠해지고 `구간 상승`으로 읽힌다 — 움직이지 않은 것을 올랐다고 말하는 거짓이다.
   * 같은 헤더의 `ChangePct`가 0을 `ink-dim`으로 두므로 여기도 같아야 한다.
   *
   * ⚠️ §2-4는 가격 라인 색을 **상승/하락 둘만** 정의한다. 보합 색은 스펙에 없다 —
   * "모르는 값·중립에는 의미색을 쓰지 않는다"(§2-2 · AGENTS.md §1)를 따라 `ink-dim`으로 뒀고,
   * `screens.md §2-4`에 보합 항목 추가를 요청했으나 2026-09-17에 닫혔다(002 `research.md` ⓑ).
   */
  const first = closes[0];
  const last = closes[closes.length - 1];
  const direction = last > first ? "up" : last < first ? "down" : "flat";
  const priceClass =
    direction === "up"
      ? "stroke-neon-emerald"
      : direction === "down"
        ? "stroke-neon-pink"
        : "stroke-ink-dim";
  const directionLabel =
    direction === "up" ? "구간 상승" : direction === "down" ? "구간 하락" : "구간 보합";

  const pricePoints = polylineSegments(closes, y);
  const ma20Points = polylineSegments(ma20, y);
  const ma60Points = polylineSegments(ma60, y);

  /*
   * 커서의 초점 — 봉마다 **종가** 자리다. 세 계열 중 종가가 1급이라 거기에 점을 찍는다.
   * 계산이 여기 있는 이유는 커서가 자기 상태만 다시 그리게 하기 위해서다(`ChartCursor` 참고).
   */
  const cursorPoints = bars.map((bar, i) => ({
    xPct: xPct(i, bars.length),
    yPct: yPct(bar.close, bounds.min, bounds.max, PRICE_H, PRICE_PAD),
  }));

  const readoutRows = (bar: Bar): ReadoutRow[] => {
    const rows: ReadoutRow[] = [{ label: "종가", value: formatLocalPrice(bar.close, currency) }];
    // 그리지 않은 선은 읽음창에도 없다 — 범례와 같은 규칙이다(아래 `Legend` 참고).
    if (bar.ma20 !== null) rows.push({ label: "MA20", value: formatLocalPrice(bar.ma20, currency) });
    if (bar.ma60 !== null) rows.push({ label: "MA60", value: formatLocalPrice(bar.ma60, currency) });
    return rows;
  };

  return (
    <div>
      {/* 커서 오버레이가 여기를 덮는다 — 범례까지 덮지 않게 SVG만 감싼다. */}
      <div className="relative">
        <svg
          role="img"
          /*
           * 이름이 **구간의 최저~최고**까지 말한다. 세로축 눈금은 `aria-hidden`이라(숫자 다섯 개가
           * 맥락 없이 읽히면 소음이다) 범위를 말하는 자리가 여기여야 한다. 봉 하나하나의 값은
           * 커서(`role="slider"`)가 준다.
           */
          aria-label={`가격 차트 · ${bars.length}거래일 · ${directionLabel} · ${formatLocalPrice(bounds.min, currency)}~${formatLocalPrice(bounds.max, currency)}`}
          viewBox={`0 0 ${VIEW_W} ${PRICE_H}`}
          preserveAspectRatio="none"
          className="h-64 w-full"
        >
          <ChartGrid lines={PRICE_GRID_LINES} height={PRICE_H} pad={PRICE_PAD} />

          {/* MA60을 먼저 — 가장 흐린 선이 맨 뒤에 깔린다 */}
          {ma60Points.map((points, i) => (
            <polyline
              key={`ma60-${i}`}
              points={points}
              fill="none"
              className="stroke-line-faint"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {ma20Points.map((points, i) => (
            <polyline
              key={`ma20-${i}`}
              points={points}
              fill="none"
              className="stroke-neon-blue"
              strokeOpacity={0.85}
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {/* 가격이 맨 위 — 1급 계열이다 */}
          {pricePoints.map((points, i) => (
            <polyline
              key={`price-${i}`}
              points={points}
              fill="none"
              className={priceClass}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>

        <ChartCursor
          label="가격"
          points={cursorPoints}
          readout={(i) => <ChartReadout date={bars[i].date} rows={readoutRows(bars[i])} />}
          valueText={(i) =>
            `${formatYmd(bars[i].date)} ${readoutRows(bars[i])
              .map((r) => `${r.label} ${r.value}`)
              .join(" · ")}`
          }
        />
      </div>

      <Legend hasMa20={ma20Points.length > 0} hasMa60={ma60Points.length > 0} />
    </div>
  );
}

/**
 * 범례는 **작게** (`screens.md S5`). 색만으로 무엇이 MA20인지 알 수 없으므로 글자를 붙인다
 * (AGENTS.md §6).
 *
 * **그리지 않은 선은 범례에도 없다** — 상장 60거래일 미만이면 MA60이 전 구간 null이라
 * 선이 없는데, 범례만 남으면 사용자는 있어야 할 선을 찾는다.
 *
 * ⚠️ 그래서 범례 줄이 **없을 수도 있다.** `ChartSection`의 스켈레톤은 있는 쪽(MA20이 있는
 * 흔한 경우)에 맞춰 자리를 잡아 둔다 — 20봉 미만 종목에서는 도착할 때 그만큼 줄어든다.
 */
function Legend({ hasMa20, hasMa60 }: { hasMa20: boolean; hasMa60: boolean }) {
  if (!hasMa20 && !hasMa60) return null;

  return (
    <div className="mt-2 flex h-4 items-center gap-4 text-xs text-ink-faint">
      {hasMa20 && <LegendItem label="MA20" swatch="ma20" />}
      {hasMa60 && <LegendItem label="MA60" swatch="ma60" />}
    </div>
  );
}

/**
 * 스와치 + 이름 + **ⓘ**.
 *
 * <p>ⓘ가 붙은 이유: `MA20`은 이 화면에서 <b>설명 없이 이해할 수 없는 유일한 계열</b>이다.
 * 색과 글자는 어느 선인지만 말하고 그 선이 무엇인지는 말하지 않는다 — 참고 지표에 ⓘ를 둔
 * 근거(헌법 II의 학습 경로)가 여기에도 그대로 적용된다.
 *
 * <p>`<span>`이 아니라 `<div>`인 것은 `ui/Tooltip`이 트리거를 <b>`<div>`로 감싸기</b> 때문이다 —
 * `<span>` 안에 두면 문법상 phrasing content 규칙을 어긴다.
 */
function LegendItem({ label, swatch }: { label: string; swatch: "ma20" | "ma60" }) {
  return (
    <div className="inline-flex items-center gap-1.5">
      <svg aria-hidden viewBox="0 0 16 2" className="h-0.5 w-4">
        <line
          x1={0}
          x2={16}
          y1={1}
          y2={1}
          className={swatch === "ma20" ? "stroke-neon-blue" : "stroke-line-faint"}
          strokeOpacity={swatch === "ma20" ? 0.85 : 1}
          strokeWidth={2}
          strokeDasharray={swatch === "ma60" ? "4 3" : undefined}
        />
      </svg>
      <span className="num">{label}</span>
      <TermTooltip term={swatch} />
    </div>
  );
}
