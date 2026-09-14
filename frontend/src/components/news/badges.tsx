import { Badge, BadgeLink } from "@/components/ui/Badge";
import { industryLabel } from "@/lib/industry";
import { screenerHref } from "@/lib/routes";
import { directionLabel, directionTone, impactLabel } from "@/lib/topicMeta";

/**
 * 토픽 배지 3종 (T044 · FR-009 · SC-003).
 *
 * ⚠️ **의미색과 국가색은 다른 축이고 섞지 않는다**(`AGENTS.md §1` · `screens.md §2-3`).
 * 방향(호재/악재)은 의미색, 국가는 국가색이다. 미국 토픽이 호재여도 국가 배지는 orange,
 * 방향 배지는 emerald다.
 *
 * 업종·영향 배지는 **무채색**이다 — 분류일 뿐 좋고 나쁨이 아니다. 색을 주면 사용자가
 * 의미를 찾는다.
 *
 * <p><b>모양은 `ui/Badge`가, 말과 색은 `lib/industry`·`lib/topicMeta`가 소유한다.</b>
 * 이 파일이 라벨 맵을 들고 있던 동안 업종은 `lib/industry.ts`와, 방향·영향은 002 `TopicRow`·
 * 006 `SearchResults`와 각각 두 벌이었다.
 */

/**
 * 업종 — 분류다. 무채색. **누르면 그 업종의 스크리너(S6)로 간다**(2026-09-08).
 *
 * <p>방향·영향과 달리 업종만 목적지를 갖는다. 셋 중 <b>업종만 다른 화면의 조건</b>으로
 * 그대로 쓰이기 때문이다 — S6은 업종으로 종목을 좁히지만 호재·악재로 좁히는 화면은 없다.
 * 그래서 셋을 한 줄에 두고도 하나만 링크인 것이 어긋나 보이지 않는다.
 *
 * <p>주소를 만드는 것은 `lib/routes`의 `screenerHref` 하나다(AGENTS.md §10 — 목적지는 한
 * 곳에서만 만든다). S1 업종별 토픽 행이 쓰던 것과 같은 함수다.
 *
 * <p><b>줄 전체가 링크인 자리에서는 `link={false}`다</b>(`TodayHeadlineCard` · 2026-09-11).
 * `ui/Row`의 `LinkRow` 안에 링크를 또 두면 앵커 중첩이라 HTML 파서가 갈라 놓아 서버 렌더와
 * 클라이언트 렌더의 트리가 어긋난다(`AGENTS.md §8`). 모양·색·말은 같고 `<Link>`가 `<span>`이
 * 될 뿐이라, 업종 배지가 두 벌이 되지 않게 여기서 가른다.
 */
export function IndustryBadge({ industry, link = true }: { industry: string; link?: boolean }) {
  const label = industryLabel(industry);
  if (!link) return <Badge>{label}</Badge>;

  // `pointer-events-auto` — 토픽 카드의 배지 줄이 클릭을 통과시키므로(`TopicCard`, -211) 링크인
  // 이 배지만 다시 받는다. 다른 자리(레포트 헤더)에서는 부모가 통과시키지 않아 아무 효과가 없다.
  return (
    <BadgeLink href={screenerHref(industry)} className="pointer-events-auto">
      {label}
    </BadgeLink>
  );
}

/** 방향 — **의미색**. 호재 emerald · 악재 pink · 혼조는 판단 불가라 중립. */
export function DirectionBadge({ direction }: { direction: string }) {
  return <Badge tone={directionTone(direction)}>{directionLabel(direction)}</Badge>;
}

/** 영향 — 분류다. 무채색. 직접/간접은 좋고 나쁨이 아니다. */
export function ImpactBadge({ impact }: { impact: string }) {
  return <Badge tone="outline">{impactLabel(impact)}</Badge>;
}
