/** 국기 — 국가색만으로 구분하지 않기 위해 항상 병기한다(AGENTS.md §6). */
const FLAG: Record<string, string> = {
  kr: "🇰🇷",
  us: "🇺🇸",
  cn: "🇨🇳",
  jp: "🇯🇵",
  de: "🇩🇪",
};

/**
 * 국가 호버 툴팁 (T029 · FR-004).
 *
 * **`0`과 `null`을 다르게 그린다.**
 * - `0` → `뉴스 0건` — 오늘 그 나라 뉴스가 없다
 * - `null` → `뉴스 —` — 조회에 실패해서 **모른다**
 *
 * 모르는 값에 숫자를 쓰면 사용자가 "없다"로 읽는다(`screens.md §2-2`).
 */
export function CountryTooltip({
  code,
  name,
  topicCount,
  clientX,
  clientY,
}: {
  code: string;
  name: string;
  topicCount: number | null;
  /**
   * 커서 위치(**뷰포트 기준**).
   *
   * 예전에는 620px 무대 상자 기준의 좌표를 받아 `absolute`로 붙었다. 지구본이 뷰포트를
   * 채우게 되면서(005 FR-028) 기준 상자가 사라졌으므로 `fixed`로 붙고 좌표도 뷰포트 기준이다.
   */
  clientX: number;
  clientY: number;
}) {
  return (
    <div
      role="tooltip"
      // 툴팁은 커서를 따라다니지만 **포인터를 가로채지 않는다** — 가로채면 그 아래
      // 지구본의 호버가 끊겨 툴팁이 깜빡인다.
      className="glass pointer-events-none fixed z-40 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs whitespace-nowrap"
      style={{ left: clientX + 14, top: clientY + 14 }}
    >
      <span aria-hidden>{FLAG[code] ?? "🏳"}</span>
      <span className="font-bold text-ink">{name}</span>
      <span className="text-ink-faint">·</span>
      <span className="num text-ink-dim">
        뉴스 {topicCount === null ? "—" : `${topicCount}건`}
      </span>
    </div>
  );
}
