import { Badge } from "@/components/ui/Badge";
import { industryLabel } from "@/lib/industry";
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

/** 업종 — 분류다. 무채색. */
export function IndustryBadge({ industry }: { industry: string }) {
  return <Badge>{industryLabel(industry)}</Badge>;
}

/** 방향 — **의미색**. 호재 emerald · 악재 pink · 혼조는 판단 불가라 중립. */
export function DirectionBadge({ direction }: { direction: string }) {
  return <Badge tone={directionTone(direction)}>{directionLabel(direction)}</Badge>;
}

/** 영향 — 분류다. 무채색. 직접/간접은 좋고 나쁨이 아니다. */
export function ImpactBadge({ impact }: { impact: string }) {
  return <Badge tone="outline">{impactLabel(impact)}</Badge>;
}
