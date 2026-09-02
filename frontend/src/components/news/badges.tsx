/**
 * 토픽 배지 3종 (T044 · FR-009 · SC-003).
 *
 * ⚠️ **의미색과 국가색은 다른 축이고 섞지 않는다**(`AGENTS.md §1` · `screens.md §2-3`).
 * 방향(호재/악재)은 의미색, 국가는 국가색이다. 미국 토픽이 호재여도 국가 배지는 orange,
 * 방향 배지는 emerald다.
 *
 * 업종·영향 배지는 **무채색**이다 — 분류일 뿐 좋고 나쁨이 아니다. 색을 주면 사용자가
 * 의미를 찾는다.
 */

const INDUSTRY_LABEL: Record<string, string> = {
  semiconductor: "반도체",
  auto: "자동차",
  oil: "석유",
  finance: "금융",
  telecom: "통신",
  renewable: "재생에너지",
};

/** 업종 — 분류다. 무채색. */
export function IndustryBadge({ industry }: { industry: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-void-2 px-2 py-0.5 text-[11px] leading-none text-ink-dim">
      {INDUSTRY_LABEL[industry] ?? industry}
    </span>
  );
}

/** 방향 — **의미색**. 호재 emerald · 악재 pink · 혼조는 판단 불가라 중립. */
export function DirectionBadge({ direction }: { direction: string }) {
  const map: Record<string, { label: string; tone: string }> = {
    up: { label: "호재", tone: "bg-neon-emerald/10 text-neon-emerald" },
    down: { label: "악재", tone: "bg-neon-pink/10 text-neon-pink" },
    mixed: { label: "혼조", tone: "bg-void-2 text-ink-dim" },
  };
  const hit = map[direction] ?? map.mixed;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] leading-none ${hit.tone}`}>
      {hit.label}
    </span>
  );
}

/** 영향 — 분류다. 무채색. 직접/간접은 좋고 나쁨이 아니다. */
export function ImpactBadge({ impact }: { impact: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-glass-border px-2 py-0.5 text-[11px] leading-none text-ink-faint">
      {impact === "direct" ? "직접" : "간접"}
    </span>
  );
}
