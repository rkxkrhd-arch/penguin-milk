/**
 * FR-016 — 미국 시세는 15분 지연이라는 것을 값 옆에서 바로 알려야 한다.
 * 국내(`delayedMinutes === 0`)는 아무것도 그리지 않는다 — 안 뜨는 것이 "실시간"이라는 신호다.
 *
 * 지연 분을 하드코딩하지 않고 응답의 값을 쓴다. 2차에서 지연이 바뀌면 배지가 따라간다.
 */
export function DelayedBadge({ delayedMinutes }: { delayedMinutes: number }) {
  if (!delayedMinutes || delayedMinutes <= 0) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-glass-border bg-void-2 px-2 py-0.5 font-mono text-[11px] leading-none text-ink-faint">
      {delayedMinutes}분 지연
    </span>
  );
}
