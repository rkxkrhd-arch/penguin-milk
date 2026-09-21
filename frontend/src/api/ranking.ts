import { api } from "./client";
import type { paths } from "./schema";

/**
 * 004 소유 경로의 타입 바인딩 (`specs/004-ranking/contracts/README.md §1`).
 *
 * **여기는 HTTP 계층이다** — 화면은 이 함수를 직접 부르지 않고 `@/lib/ranking`의 훅을 지난다
 * (AGENTS.md §4·§10).
 *
 * ⚠️ **`/api/fx/usdkrw`를 여기에 넣지 않는다**(헌법 III). 랭킹 헤더의 기준환율은 001
 * `FxRateLabel`이 `useFx()`로 읽는다. 응답의 `Ranking.fx`는 서버가 조회 시점에 본 게이트 값이고
 * 화면 입력이 아니다 — 그 필드로 같은 줄을 다시 그리면 표시 경로가 둘이 된다.
 */

export type Ranking =
  paths["/api/ranking"]["get"]["responses"]["200"]["content"]["application/json"];

/** `all | rivals` — 계약 enum 그대로. */
export type RankingTab = NonNullable<
  NonNullable<paths["/api/ranking"]["get"]["parameters"]["query"]>["tab"]
>;

/**
 * 행 타입은 응답에서 좁혀 쓴다. `items`가 비어 있을 수 있으니 인덱스 접근이 아니라
 * `[number]`로 뽑는다 — 별칭을 손으로 쓰면 계약이 바뀌어도 조용히 통과한다.
 */
export type RankingRow = Ranking["items"][number];

/**
 * `GET /api/ranking/search` 200 — 닉네임 부분 일치 (FR-010·011).
 *
 * `items`가 `RankingRow[]`인 것이 요점이다 — 검색 결과는 랭킹 표의 한 줄과 <b>같은 것</b>이라
 * 같은 컴포넌트로 그리고 `+ 라이벌` 버튼도 그대로 붙는다.
 */
export type UserSearch =
  paths["/api/ranking/search"]["get"]["responses"]["200"]["content"]["application/json"];

/**
 * `GET /api/ranking/suggest` 200 — 입력 중 닉네임 자동완성 (FR-010·011).
 *
 * 행이 `UserRef`(id·닉네임)뿐인 것이 요점이다 — 타이핑하는 동안 나가는 요청이라 서버가
 * 순위·자산을 계산하지 않는다. 그 값은 사람을 고른 뒤 `UserSearch`가 준다.
 */
export type UserSuggest =
  paths["/api/ranking/suggest"]["get"]["responses"]["200"]["content"]["application/json"];

/** 제안 한 줄. 화면이 목록에 그리는 단위다. */
export type SuggestedUser = UserSuggest["items"][number];

/** `GET /api/users/{userId|me}/portfolio` 200 (FR-014). */
export type Portfolio =
  paths["/api/users/{userId}/portfolio"]["get"]["responses"]["200"]["content"]["application/json"];

/** 보유 한 줄. **수량이 없는 것이 이 타입의 요점이다**(FR-015) — 지갑의 `Position`과 다르다. */
export type Holding = Portfolio["holdings"][number];

/** `GET /api/users/me/orders` 200 (FR-019·020). */
export type MyOrders =
  paths["/api/users/me/orders"]["get"]["responses"]["200"]["content"]["application/json"];

/** 주문 한 줄 — 확인 체크리스트와 T+1 성과가 함께 온다. */
export type MyOrder = MyOrders["items"][number];

/** 본인 성적표. 타인 열람에서는 `null`이라 `NonNullable`로 좁혀 쓴다. */
export type Scorecard = NonNullable<Portfolio["scorecard"]>;

/** `POST /api/rivals` 201 — 등록 후 내 라이벌 수. */
export type RivalCount =
  paths["/api/rivals"]["post"]["responses"]["201"]["content"]["application/json"];

export const rankingApi = {
  /**
   * 순위 한 페이지 + 내 행 (FR-002 개정 2026-09-21). **비로그인도 부를 수 있다**(FR-005 개정) —
   * 그때 `me`는 `null`이고 모든 행의 `isMe`·`isRival`이 거짓이다. 401이 나지 않으므로 로그인
   * 다이얼로그도 뜨지 않는다. 아래 두 경로(`search`·`suggest`)는 그대로 로그인 전용이다.
   *
   * <b>커서를 만들지 않는다.</b> 앞 페이지 응답의 `nextCursor`를 <b>그대로</b> 돌려보낼 뿐이다 —
   * 그 안에 무엇이 들었는지 화면이 알기 시작하면 서버가 형식을 못 바꾼다(계약 description).
   *
   * @param cursor 앞 페이지의 `nextCursor`. 없으면 1위부터
   * @param limit  한 페이지 행 수. 생략하면 서버 기본값(30)
   */
  board: (tab: RankingTab, cursor?: string | null, limit?: number) => {
    const query = new URLSearchParams({ tab });
    // 커서는 서버가 base64url로 만든 값이라 `+`·`=`가 섞일 수 있다 — 그대로 붙이면 쿼리가 어긋난다.
    if (cursor) query.set("cursor", cursor);
    if (limit !== undefined) query.set("limit", String(limit));
    return api.get<Ranking>(`/api/ranking?${query}`);
  },

  /**
   * 닉네임으로 사람 찾기 (FR-010·011). 표 밖에 있는 사람을 라이벌로 등록할 유일한 경로다.
   *
   * **검색어를 인코딩한다.** `tab`처럼 고정 enum이 아니라 사용자가 친 문자열이고 한글이 들어온다 —
   * 그대로 붙이면 `?`·`&`·`#`이 들어왔을 때 쿼리가 통째로 어긋난다.
   */
  searchUsers: (q: string) => api.get<UserSearch>(`/api/ranking/search?q=${encodeURIComponent(q)}`),

  /**
   * 입력 중 닉네임 자동완성 (FR-010·011). `searchUsers`와 **같은 화면의 다른 순간**이다 —
   * 이건 치는 동안, 저건 고른 뒤. 그래서 서버도 다른 자원을 본다(닉네임 인덱스 대 순위표).
   */
  suggestUsers: (q: string) => api.get<UserSuggest>(`/api/ranking/suggest?q=${encodeURIComponent(q)}`),

  /**
   * 라이벌 등록 (FR-010). **멱등이다** — 이미 등록된 상대여도 201에 같은 수가 온다.
   * 관계의 소유자는 세션의 사용자이므로 내 id를 보내지 않는다.
   */
  addRival: (userId: number) => api.post<RivalCount>("/api/rivals", { userId }),

  /** 라이벌 해제 (FR-011). 204라 본문이 없다. */
  removeRival: (userId: number) => api.delete<void>(`/api/rivals/${userId}`),

  /**
   * 포트폴리오 열람 (FR-014). `me`도 숫자 id도 같은 경로다 — 서버가 별칭을 푼다.
   * 타인 응답에는 수량·평단·손익 분해가 애초에 없다(FR-015).
   */
  portfolio: (userIdOrMe: number | "me") =>
    api.get<Portfolio>(`/api/users/${userIdOrMe}/portfolio`),

  /** 내 주문 목록 (FR-019·020). 경로에 `me`가 박혀 있어 남을 가리킬 수 없다. */
  myOrders: (page: number) => api.get<MyOrders>(`/api/users/me/orders?page=${page}`),
};
