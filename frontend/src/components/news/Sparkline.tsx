/**
 * 스파크라인 (T042 · `screens.md §6` 공통 컴포넌트).
 *
 * **뉴스 전용으로 좁히지 않는다** — 006 키워드 급증 그래프가 같은 구조를 쓴다.
 * 축·눈금·툴팁이 없는 것이 의도다. 이건 값을 읽는 그래프가 아니라 **모양을 보는 장식**이고,
 * 정확한 숫자는 옆의 `changePct`가 말한다.
 */
export function Sparkline({
  values,
  className = "",
}: {
  /** `null`이면 아무것도 그리지 않는다 — 표본이 0인 상태를 0으로 채우지 않는다. */
  values: number[] | null | undefined;
  className?: string;
}) {
  // 점 하나로는 선이 안 그려진다. 없는 것과 같으므로 렌더하지 않는다.
  if (!values || values.length < 2) return null;

  const w = 56;
  const h = 16;
  const min = Math.min(...values);
  const max = Math.max(...values);
  // 전부 같은 값이면 분모가 0이 된다 — 가운데 수평선으로 그린다.
  const span = max - min || 1;

  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / span) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  // 마지막 값의 부호가 선 색을 정한다 — 의미색 규칙(AGENTS.md §1).
  const last = values[values.length - 1];
  const tone = last < 0 ? "text-neon-pink" : "text-neon-emerald";

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      // 장식이므로 접근성 트리에서 뺀다. 값은 changePct가 텍스트로 읽어 준다.
      aria-hidden
      className={`${tone} ${className}`}
      preserveAspectRatio="none"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
