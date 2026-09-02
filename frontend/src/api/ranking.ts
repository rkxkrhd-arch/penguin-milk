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
 * 행 타입은 응답에서 좁혀 쓴다. `top`이 비어 있을 수 있으니 인덱스 접근이 아니라
 * `[number]`로 뽑는다 — 별칭을 손으로 쓰면 계약이 바뀌어도 조용히 통과한다.
 */
export type RankingRow = Ranking["top"][number];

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
  /** 상위 N + 내 주변 ±3. 로그인 전용이라 비로그인은 401이 온다(FR-005). */
  board: (tab: RankingTab) => api.get<Ranking>(`/api/ranking?tab=${tab}`),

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
