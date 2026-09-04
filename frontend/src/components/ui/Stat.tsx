import type { ReactNode } from "react";

/**
 * 라벨 하나 + 값 하나. **`<dl>` 안에 둔다** — 값과 그 이름이 한 쌍이라는 것이 마크업에 남는다.
 * `<div>` 두 개로 두면 스크린리더에서 쌍이 흩어져 독립된 텍스트가 된다.
 *
 * <p>같은 `dt`/`dd` 조립이 다섯 곳에 있었다: `Scorecard.Stat`(세로), 포트폴리오 헤더(가로),
 * `FeeBreakdown.Row`·`OrderPanel.Summary`(양끝), `MetricStrip.MetricCell`(지표 전용이라 남긴다).
 */
const LAYOUT = {
  /** 라벨 위, 값 아래 — 성적표처럼 값이 큰 자리 */
  stack: "flex flex-col gap-0.5",
  /** 라벨 옆에 값 — 헤더의 요약 지표 */
  inline: "flex items-baseline gap-2",
} as const;

export function Stat({
  label,
  layout = "stack",
  className = "",
  children,
}: {
  label: string;
  layout?: keyof typeof LAYOUT;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`${LAYOUT[layout]} ${className}`}>
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className={layout === "stack" ? "text-base" : ""}>{children}</dd>
    </div>
  );
}

/**
 * 왼쪽 라벨 · 오른쪽 금액 — 비용 내역과 주문 요약이 쓰는 줄.
 *
 * <p>003 `FeeBreakdown.Row`와 `OrderPanel.Summary`가 같은 줄을 각자 갖고 있었고, 둘 다
 * `font-mono tabular-nums`를 직접 적고 있었다. **숫자는 `num` 유틸을 쓴다**(`AGENTS.md §2` ·
 * `screens.md §2-7` — `font-mono`는 더 이상 등폭이 아니라 `num`이 그 둘을 묶어 둔 것이다).
 *
 * @param emphasis 총 출금/입금액처럼 그 묶음의 결론인 줄. 위에 구분선을 긋고 굵게 쓴다
 */
export function AmountRow({
  label,
  value,
  emphasis = false,
}: {
  label: ReactNode;
  value: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={
        emphasis
          ? "flex items-baseline justify-between border-t border-glass-border pt-1.5 font-semibold text-ink"
          : "flex items-baseline justify-between"
      }
    >
      <dt className={emphasis ? "" : "text-ink-faint"}>{label}</dt>
      <dd className={emphasis ? "num" : "num text-ink-dim"}>{value}</dd>
    </div>
  );
}
