/**
 * 005가 나가는 목적지 (T043).
 *
 * ⚠️ **006 검색 라우트가 아직 확정되지 않았다.** 목적지를 컴포넌트마다 흩뿌리면 006이
 * 경로를 정할 때 여러 곳을 찾아 고쳐야 한다 — 여기 한 줄만 고치면 되게 모아 둔다.
 */

/** 키워드 칩 → 006 키워드 검색 (FR-009). */
export function searchByKeyword(term: string): string {
  return `/search?q=${encodeURIComponent(term)}`;
}

/** 토픽 카드 → 토픽 레포트 (US3). */
export function topicReport(topicId: number): string {
  return `/topics/${topicId}`;
}
