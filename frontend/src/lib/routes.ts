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

/**
 * 주식 화면(S5·S6)의 주소를 만드는 **유일한 자리.**
 *
 * <p>업종·정렬·선택된 종목이 <b>한 주소에 함께 실린다</b>(2026-09-16). 예전에는 목록이
 * `/stocks?industry=&sort=`, 상세가 `/stocks/{id}`로 갈려 있었는데 둘을 한 화면으로 합치면서
 * 경로도 하나가 됐다 — 종목을 고르는 것이 <b>화면을 옮기는 일이 아니라 이 화면의 조건 하나를
 * 바꾸는 일</b>이 되었기 때문이다(`app/stocks/page.tsx`).
 *
 * <p><b>적히는 순서가 고정이다.</b> `URLSearchParams`에 넣는 차례가 곧 주소에 적히는 차례이고,
 * 그 순서가 흔들리면 같은 화면을 가리키는 주소가 여러 벌이 되어 캐시·공유 링크·테스트가
 * 갈린다. 업종 → 정렬 → 종목이다.
 *
 * <p>값이 없는 축은 <b>아예 적지 않는다</b> — `?industry=undefined`가 서버에 가면 400이다.
 */
export const COMPANY_PARAM = "company";

function stocksHref(filters: { industry?: string; sort?: string; company?: number }): string {
  const params = new URLSearchParams();
  if (filters.industry) params.set("industry", filters.industry);
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.company !== undefined) params.set(COMPANY_PARAM, String(filters.company));

  const query = params.toString();
  return query === "" ? "/stocks" : `/stocks?${query}`;
}

/**
 * 그 종목을 연 주식 화면 — `/stocks?company=42` (S5).
 *
 * <p><b>`filters`는 넓은 화면의 종목 레일만 싣는다</b>(`ScreenerRail`). 레일에서 옆 종목을
 * 누를 때 지금 걸린 업종·정렬을 함께 지고 가야 도착한 화면의 레일이 <b>같은 목록</b>을 그린다 —
 * 빼면 누르는 순간 목록이 그 종목의 업종으로 되돌아가 훑던 자리를 잃는다.
 *
 * <p>레일 밖의 여섯 호출부(S6 카드 · S3 영향 종목 칩 · S1 보유·겹침 카드 · S9 보유 줄 ·
 * S4 종목 바로가기)는 목록의 맥락 없이 들어오는 자리라 실을 것이 없고, 실으면 그쪽에서 온
 * 사용자가 엉뚱한 업종의 레일을 본다.
 */
export function companyHref(
  companyId: number,
  filters?: { industry?: string; sort?: string },
): string {
  return stocksHref({ ...filters, company: companyId });
}

/**
 * 스크리너(S6)를 그 업종으로 연 상태 — `screens.md S6` 진입점.
 *
 * <p>S1 업종별 토픽 행과 업종 뱃지(토픽 카드 · 토픽 레포트 · S5 헤더)가 업종만 싣는다.
 * <b>정렬은 스크리너 자신이 싣는다</b> — 필터를 바꿀 때마다 주소를 이 함수로 다시 만들어
 * 주소창에 반영하므로, 그 주소를 복사해 주면 받은 사람도 같은 조건의 목록을 본다.
 *
 * <p><b>종목을 싣지 않는 것이 이 함수의 뜻이다</b> — 같은 화면이 종목을 지운 채, 즉 목록으로
 * 열린다. `companyHref`와 짝이다.
 *
 * <p>업종을 생략할 수 없게 둔 것은 요약 줄이 `업종 · N종목 · 업종 평균`이라 <b>전체를 쓸
 * 자리가 없기</b> 때문이다(`app/stocks/page.tsx`). 정렬만 있는 주소는 만들지 않는다.
 */
export function screenerHref(industry: string, sort?: string): string {
  return stocksHref({ industry, sort });
}

/**
 * 계약의 `CompanyId`는 양의 정수이고, <b>그 표기는 정규화된 10진수 하나로 제한한다.</b>
 *
 * <p>`Number()`로 검사하면 부족하다 — `1e3`·`0x10`·`012`·`+5`·`5.0`·` 5`가 모두
 * `Number.isInteger`를 통과해 같은 종목을 가리키는 주소가 여섯 개가 되고, 각각 별개의 쿼리
 * 캐시와 크롤 대상이 된다. 자릿수가 많으면 정규식은 통과하지만 `Number`가 정밀도를 잃어
 * `/api/companies/100000000000000000000`가 나가므로 안전 정수까지 본다.
 *
 * <p><b>006 `lib/search.ts`의 `companyIdOrNull`과 다른 함수다.</b> 그쪽은 검색 스코프라
 * 느슨해도 되고 틀리면 스코프 없이 열면 그만이다. 여기는 <b>주소가 곧 그 종목</b>이다.
 */
const CANONICAL_COMPANY_ID = /^[1-9][0-9]*$/;

export function canonicalCompanyId(raw: string | null): number | null {
  if (raw === null || !CANONICAL_COMPANY_ID.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * 주소가 지목한 종목 — 없거나 알아볼 수 없으면 `null`(목록을 연다).
 *
 * <p><b>세 곳이 같은 질문을 여기 하나로 한다.</b> 화면은 목록을 그릴지 상세를 그릴지
 * (`app/stocks/page.tsx`), 하단 탭 바는 주문 바에 자리를 넘길지(`shell/navItems`),
 * 둘러보기는 지금이 종목 구역인지(`lib/tutorial/steps`)를 판정한다. 셋이 각자
 * `params.get("company")`를 읽으면 파라미터 이름을 바꾸는 날 한 곳만 고쳐진다.
 *
 * <p><b>모르는 값은 목록으로 떨어뜨린다</b>(`AGENTS.md §8`). 낡은 링크가 실어 온 `?company=007`을
 * 그대로 조회에 실으면 400이 나고, 링크 하나 때문에 화면이 통째로 죽는다.
 */
export function selectedCompanyId(params: URLSearchParams): number | null {
  return canonicalCompanyId(params.get(COMPANY_PARAM));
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

/** 과거 모의투자 — 시나리오 선택(FR-018·FR-019). 전역 내비의 항목이 만든다(S8 · `navItems.ts`). */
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

// ── 세션 안에서 여는 링크 (009 FR-051~053 · S15P21E103-282) ──────────

/**
 * 지금 어느 세션의 어느 시점을 보고 있는가.
 *
 * <p><b>이 값이 있으면 칩의 목적지가 달라진다.</b> 세션에서 연 토픽의 칩이 현 시점 화면으로
 * 나가면 `3주차 · 2020-06-20 기준` 배지를 보다가 2026년 시세를 보게 된다. as-of 배지가 없는
 * 화면이라 SC-002를 문자 그대로 어기지는 않지만, <b>그 조항이 막으려는 것이 그대로 일어난다.</b>
 *
 * <p>두 값 다 <b>서버가 준 것</b>이다(`ReplaySession`의 `id`·`weekEndOn`). 화면이 주차에서
 * 날짜를 역산하지 않는다 — `AsOfBadge`가 적어 둔 경계와 같은 것이다.
 *
 * @property sessionId 진행 중인 회차
 * @property asOf 그 주차의 종료일. 커서이자 as-of 게이트의 유일한 기준이다(FR-035)
 */
export type ReplayLinkContext = { sessionId: number; asOf: string };

/**
 * 세션에서 연 토픽 상세(FR-050·FR-051~053).
 *
 * <p><b>세션 전용 경로를 만들지 않는다.</b> `/replay/{id}/topics/{id}`로 나누면 158줄짜리
 * 화면이 두 벌이 되고, 그 페이지는 *"이 화면에서만 쓰는 레이아웃이라 컴포넌트로 뺄 이유가
 * 없다"*고 판단해 직접 조립한 것이다. 두 벌이 되면 한쪽만 고치는 날이 온다.
 *
 * <p>쿼리가 없으면 지금과 똑같이 동작하므로 <b>1차 화면이 달라지지 않는다</b>(FR-050).
 * 주소만으로 열리는 성질도 그대로다 — 세션에서 온 주소를 복사해 열어도 같은 화면이 나온다.
 *
 * <p>`asOf`를 싣지 않는 이유: 토픽 상세가 세션 번호로 서버에 물어 그 값을 받는다. 주소에
 * 실어 보내면 <b>사람이 고칠 수 있는 값이 as-of의 근거</b>가 된다.
 */
export function replayTopicHref(replay: ReplayLinkContext, topicId: number): string {
  return `${topicHref(topicId)}?${new URLSearchParams({ replay: String(replay.sessionId) })}`;
}

/**
 * 업종 칩이 세션 안에서 가는 곳(FR-051) — 그 주차의 같은 업종 목록이다.
 *
 * <p>갈 자리를 새로 만들지 않았다. 주차 화면의 ①·②가 업종 필터를 이미 갖고 있다
 * (`WeekScreen`의 `useIndustryPage`).
 */
export function replayIndustryHref(replay: ReplayLinkContext, industry: string): string {
  return `${replaySessionHref(replay.sessionId)}?${new URLSearchParams({ industry })}`;
}

/**
 * 영향 종목 칩이 세션 안에서 가는 곳(FR-052) — 그 시점 시세를 보이는 자리다.
 *
 * <p>그 자리도 이미 있다. 주차 응답의 `prices`가 *"보유 종목 + 그 주차 토픽에 연결된 종목"*의
 * 그 시점 시세를 싣고, 영향 종목은 <b>정의상 그 목록 안에 있다</b> — 같은 연결에서 나오기
 * 때문이다.
 *
 * <p><b>`/stocks`에 기준 시점을 실어 보내지 않는다</b>(2026-09-18 오너 결정). 그 화면 하나가
 * 두 시점을 모두 다루면 시세·지표·차트가 전부 as-of를 지켜야 하고, 하나라도 놓치면 미래 값이
 * 새는 곳이 그만큼 는다. 나가는 문을 줄이는 쪽이 지킬 자리가 적다.
 */
export function replayCompanyHref(replay: ReplayLinkContext, companyId: number): string {
  return `${replaySessionHref(replay.sessionId)}?${new URLSearchParams({
    [COMPANY_PARAM]: String(companyId),
  })}`;
}

/**
 * 세션 안에서 쓰는 검색 창(009 FR-053 · 006 FR-017).
 *
 * <p><b>1개월이다.</b> 게임 한 판이 4주로 고정됐으므로(2026-09-18 오너) 마지막 주차에서
 * 거슬러도 판 전체를 덮는다. `3m`은 12주짜리 사건 창을 벗어나 기사가 아예 없는 구간을 보게
 * 되고, 그러면 <b>결과가 비는데 사용자에게는 검색이 고장 난 것으로 보인다.</b>
 *
 * <p>기간 어휘를 그대로 쓰고 기준일만 바꾼다 — 검색 쪽은 `SearchPeriod`가 이미 "어떤 날짜를
 * 받아 거꾸로 센다"는 함수라 계산을 고칠 것이 없었다.
 */
export const REPLAY_SEARCH_PERIOD = "1m";

export function replaySearchHref(replay: ReplayLinkContext, term: string): string {
  return `/search?${new URLSearchParams({
    q: term,
    period: REPLAY_SEARCH_PERIOD,
    asOf: replay.asOf,
  })}`;
}
