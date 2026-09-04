/**
 * 화면 밖으로 나가는 목적지 — **한 곳에서만 만든다.**
 *
 * <p>원래 002 `components/stock/topicLink.ts`와 005 `components/news/routes.ts`가
 * <b>같은 `/topics/{id}`를 각자</b> 만들고 있었다. 둘 다 주석에 "여기 한 줄만 고치면 된다"고
 * 적혀 있었는데 그 "한 곳"이 두 곳이었다 — 라우트를 바꾸면 한쪽만 고쳐진다.
 *
 * <p>`lib/`에 둔 이유는 소비처가 002·004·005·006 전부여서다(`AGENTS.md §10` —
 * 한 화면에서만 쓰는 것만 그 화면 옆에 둔다).
 */

/** 토픽 레포트(S3). 002 차트 핀·관련 뉴스·겹침 캡션, 005 토픽 카드, 006 검색 결과가 쓴다. */
export function topicHref(topicId: number): string {
  return `/topics/${topicId}`;
}

/** 종목 상세(S5). */
export function companyHref(companyId: number): string {
  return `/stocks/${companyId}`;
}

/** 스크리너(S6)를 그 업종으로 연 상태. */
export function screenerHref(industry: string): string {
  return `/stocks?industry=${industry}`;
}

/** 남의 포트폴리오(S9). `me`도 그대로 실린다(계약 `UserIdOrMe`). */
export function portfolioHref(userId: number | string): string {
  return `/portfolio/${userId}`;
}

/** 키워드 검색(S4) — 005 키워드 칩이 만든다(FR-009). */
export function searchByKeyword(term: string): string {
  return `/search?q=${encodeURIComponent(term)}`;
}
