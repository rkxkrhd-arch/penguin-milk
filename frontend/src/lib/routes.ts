import { industryLabel } from "./industry";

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

/**
 * 스크리너(S6)를 그 업종으로 연 상태 — `screens.md S6` 진입점.
 *
 * <p>S1 업종별 토픽 행과 업종 뱃지(토픽 카드 · 토픽 레포트 · S5 헤더)가 업종만 싣는다.
 * <b>정렬은 스크리너 자신이 싣는다</b> — 필터를 바꿀 때마다 주소를 이 함수로 다시 만들어
 * 주소창에 반영하므로, 그 주소를 복사해 주면 받은 사람도 같은 조건의 목록을 본다.
 *
 * <p>업종을 생략할 수 없게 둔 것은 요약 줄이 `업종 · N종목 · 업종 평균`이라 <b>전체를 쓸
 * 자리가 없기</b> 때문이다(`app/stocks/page.tsx`). 정렬만 있는 주소는 만들지 않는다.
 */
export function screenerHref(industry: string, sort?: string): string {
  const params = new URLSearchParams({ industry });
  if (sort) params.set("sort", sort);
  return `/stocks?${params}`;
}

/** 남의 포트폴리오(S9). `me`도 그대로 실린다(계약 `UserIdOrMe`). */
export function portfolioHref(userId: number | string): string {
  return `/portfolio/${userId}`;
}

/** 키워드 검색(S4) — 005 키워드 칩이 만든다(FR-009). */
export function searchByKeyword(term: string): string {
  return `/search?q=${encodeURIComponent(term)}`;
}

/**
 * 그 업종의 뉴스 목록 — **자리는 S4 검색 화면이다.** 002 관련 뉴스 카드의 `더 보기`가 만든다.
 *
 * <p>전용 라우트를 새로 만들지 않는다. 토픽을 페이지 단위로 나열하는 화면은 S4 하나뿐이고
 * (`/api/search`가 20건 페이지네이션과 업종 필터를 이미 갖고 있다), 같은 목록을 그리는 화면을
 * 하나 더 만들면 정렬·빈 상태·페이지네이션이 두 벌이 된다.
 *
 * <p>`q`를 싣는 것은 계약이 필수로 요구해서다(`minLength: 2`). 업종명을 넣으면 006 FR-002 ③
 * (<b>업종명 완전 일치</b>)이 발동해 백엔드가 그 업종의 토픽 전체를 매칭한다
 * (`SearchService` — `Industries.codeOf`).
 *
 * <p><b>`industry=`를 함께 싣는 이유</b>: `q`만으로는 업종명과 같은 <b>키워드</b>가 붙은 다른
 * 업종 토픽까지 들어온다(`SearchService` 주석 — *"업종명이면서 키워드면 합집합이다"*).
 * 필터가 그 합집합을 이 업종으로 다시 좁혀야 목록이 카드의 `더 보기`가 약속한 것과 같아진다.
 * 화면은 업종 칩이 켜진 상태로 열리고 사용자가 해제할 수 있다.
 */
export function industryNewsHref(industry: string): string {
  return `/search?${new URLSearchParams({ q: industryLabel(industry), industry })}`;
}

// ── 009 과거 뉴스 열람 · 과거 모의투자 ──────────────────────────────

/**
 * 뉴스 화면 — 날짜를 주면 그 날로 연다(009 FR-017 · S7). **날짜의 소유자는 URL 하나다.**
 *
 * <p>`null`·오늘이면 `date`를 싣지 않는다 — 기본값이 오늘이고 아무것도 조작하지 않으면 1차와 똑같아야
 * 하며(FR-009), 그때 주소에 오늘 날짜가 남으면 내일 그 링크가 어제를 연다.
 */
export function newsHref(date: string | null = null): string {
  return date ? `/news?${new URLSearchParams({ date })}` : "/news";
}

/** 과거 모의투자 — 시나리오 선택(FR-018·FR-019). 계정 메뉴가 만든다(S8). */
export function replayHref(): string {
  return "/replay";
}

/** 진행 중인 회차의 주차 화면(FR-031). 주소에 주차 번호가 없다 — 커서는 서버가 소유한다(FR-042). */
export function replaySessionHref(sessionId: number): string {
  return `/replay/${sessionId}`;
}

/** 회차 채점표(FR-043~049-A). 회차가 결과의 단위라 키가 `runId`다. */
export function replayScorecardHref(runId: string): string {
  return `/replay/runs/${encodeURIComponent(runId)}`;
}
