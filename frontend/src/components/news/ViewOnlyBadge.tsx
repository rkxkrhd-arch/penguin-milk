/**
 * `열람 전용` 배지 (T030 · FR-005 · SC-007).
 *
 * **`cn`·`jp`·`de` 셋뿐이다.** 거래 가능 시장은 `kr`·`us`이고 나머지는 뉴스만 본다
 * (`plan.md §14`). 판단은 서버가 준 `viewOnly`를 그대로 쓴다 — 화면이 국가 코드를
 * 다시 나열하면 국가가 늘 때 두 곳이 갈린다.
 *
 * 지구본 툴팁(US1)과 브리핑 패널 헤더(US2)가 **같은 컴포넌트**를 쓴다.
 */
export function ViewOnlyBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-glass-border bg-void-2 px-2 py-0.5 text-[11px] leading-none text-ink-faint">
      열람 전용
    </span>
  );
}
