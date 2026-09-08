import { lookup } from "./lookup";

/**
 * 토픽의 **방향·영향** 라벨과 색 — 단일 출처.
 *
 * <p>세 곳이 각자 갖고 있었다: 005 `news/badges.tsx`(배지), 002 `stock/TopicRow`(글자),
 * 006 `search/SearchResults`(배지). 라벨은 같았지만 <b>색이 갈렸다</b> — tint 농도가
 * `/10`과 `/15`로 달랐고, `screens.md §2-8`이 정한 라이트 값은 <b>10%</b>다.
 *
 * <p><b>표현은 세 곳이 다를 수 있다</b>(배지냐 글자냐는 그 화면의 위계 문제다). 갈리면 안 되는
 * 것은 <b>같은 코드가 같은 말·같은 색</b>이라는 사실이라 그것만 여기 둔다.
 */

/** 방향 — **의미색이다**. `mixed`(혼조)에는 의미색을 쓰지 않는다(오른 것도 내린 것도 아니다). */
const DIRECTION_LABEL: Record<string, string> = { up: "호재", down: "악재", mixed: "혼조" };

/** 영향 — **분류다.** 직접/간접은 좋고 나쁨이 아니므로 색을 주지 않는다. */
const IMPACT_LABEL: Record<string, string> = { direct: "직접", indirect: "간접" };

/** 모르는 코드는 코드를 그대로 보여준다 — 빈 배지보다 낫다(`lib/lookup.ts`). */
export function directionLabel(direction: string): string {
  return lookup(DIRECTION_LABEL, direction, direction);
}

export function impactLabel(impact: string): string {
  return lookup(IMPACT_LABEL, impact, impact);
}

/** `Badge`의 `tone` 키와 같은 이름이라 그대로 넘길 수 있다. */
export function directionTone(direction: string): "up" | "down" | "mixed" {
  if (direction === "up") return "up";
  if (direction === "down") return "down";
  return "mixed";
}

/** 배지가 아니라 **글자**로 방향을 쓰는 자리(002 관련 뉴스 행). */
const DIRECTION_TEXT: Record<string, string> = {
  up: "text-neon-emerald",
  down: "text-neon-pink",
  mixed: "text-ink-dim",
};

export function directionTextTone(direction: string): string {
  return lookup(DIRECTION_TEXT, direction, "text-ink-dim");
}
