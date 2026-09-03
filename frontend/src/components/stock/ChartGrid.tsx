import { VIEW_W } from "./chartScale";

/**
 * 차트 격자 — **가격·거래량·스켈레톤 셋이 이 하나를 쓴다**.
 *
 * ### 왜 한 곳으로 모았나
 *
 * 처음에는 `PriceChart`가 `[0,1,2,3,4]`와 `strokeOpacity={0.3}`을, `ChartSection`의 스켈레톤이
 * `lines={5}`와 `bg-line-faint/30`을 각자 갖고 있었다. **두 파일에 "같아야 한다"는 주석만 있고
 * 강제하는 게 없었다** — 한쪽 줄 수나 불투명도를 바꾸면 데이터가 도착할 때 격자가 튄다.
 * 그리고 실제로 거래량 쪽은 스켈레톤만 3줄을 그리고 `VolumeChart`는 격자가 없어서,
 * **도착하는 순간 아래 축이 사라졌다.**
 *
 * 스켈레톤도 div가 아니라 같은 SVG를 쓴다 — 같은 `viewBox`·같은 여백 계산을 지나므로
 * 줄 위치가 픽셀까지 같다. div `justify-between`과 SVG 좌표는 여백 처리가 달라 미묘하게 어긋났다.
 *
 * ### 계속 남는 축이다
 *
 * `animate-pulse`를 걸지 않는다(`screens.md §7`). 축은 로딩이 끝나도 남는 것이라 깜빡이면
 * 안 끝난 것처럼 보인다. 스켈레톤에서도 마찬가지다.
 */

/** 가격 영역 격자 줄 수. */
export const PRICE_GRID_LINES = 5;

/** 거래량 영역 격자 줄 수. */
export const VOLUME_GRID_LINES = 3;

/** §2-1 — `line-faint`는 비텍스트 전용이고, 격자는 그중 가장 뒤에 깔린다. */
const GRID_OPACITY = 0.3;

export function ChartGrid({
  lines,
  height,
  pad = 0,
}: {
  lines: number;
  /** 논리 높이 — `PRICE_H` 또는 `VOLUME_H`. */
  height: number;
  /** 위아래 여백. 가격 영역만 쓴다(`PRICE_PAD`). */
  pad?: number;
}) {
  const usable = height - pad * 2;

  return (
    <>
      {Array.from({ length: lines }, (_, i) => {
        // `lines - 1`로 나눈다 — `lines`로 나누면 마지막 줄이 상자 밖에 앉는다.
        const y = pad + (usable / (lines - 1)) * i;
        return (
          <line
            key={i}
            x1={0}
            x2={VIEW_W}
            y1={y}
            y2={y}
            className="stroke-line-faint"
            strokeOpacity={GRID_OPACITY}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </>
  );
}

/**
 * 격자만 있는 SVG. 스켈레톤이 쓴다 — 실제 차트와 같은 `viewBox`·같은 `ChartGrid`를 지나므로
 * 데이터가 도착할 때 격자가 **한 픽셀도 움직이지 않는다**.
 */
export function ChartGridOnly({
  lines,
  height,
  pad = 0,
  className,
}: {
  lines: number;
  height: number;
  pad?: number;
  className: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${VIEW_W} ${height}`}
      preserveAspectRatio="none"
      className={className}
    >
      <ChartGrid lines={lines} height={height} pad={pad} />
    </svg>
  );
}
