import type { components } from "@/api/schema";
import { ChartGrid, PRICE_GRID_LINES } from "./ChartGrid";
import { PRICE_H, PRICE_PAD, VIEW_W, extent, makeYScale, polylineSegments } from "./chartScale";

type Bar = components["schemas"]["Bar"];

/**
 * 가격 차트 — **커스텀 SVG** (T025 · 002 FR-009·FR-010 · `research.md R-01`).
 *
 * 라이브러리를 쓰지 않는 이유는 R-01에 있다: 토픽 핀의 `pulse-ring`(CSS 애니메이션)·디자인
 * 토큰 변수·핀 클릭 이동이 캔버스에서는 안 되고, 최대 구간 `1Y`가 250봉이라 규모가
 * 라이브러리를 정당화하지 않는다.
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
 *
 * 토픽 핀(T034)과 겹침 캡션(T036)은 **US2**가 이 위에 얹는다. 002 Phase 4다.
 */
export function PriceChart({ bars }: { bars: readonly Bar[] }) {
  const closes = bars.map((b) => b.close);
  const ma20 = bars.map((b) => b.ma20);
  const ma60 = bars.map((b) => b.ma60);

  // 세 계열이 한 축을 쓴다. 종가만으로 잡으면 이동평균이 위아래로 삐져나간다.
  const bounds = extent([...closes, ...ma20, ...ma60]);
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
   * `screens.md §2-4`에 보합 항목 추가를 요청한다(002 문서에 기록).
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

  return (
    <div>
      <svg
        role="img"
        aria-label={`가격 차트 · ${bars.length}거래일 · ${directionLabel}`}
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

function LegendItem({ label, swatch }: { label: string; swatch: "ma20" | "ma60" }) {
  return (
    <span className="inline-flex items-center gap-1.5">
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
    </span>
  );
}
