/**
 * 쿼리 키 — **URL이 아니라 "무효화 단위"로 짠다.**
 *
 * `/api/quotes/{id}`는 URL상 종목과 별개 경로지만 키는 `company(id)` 아래 둔다.
 * 매매 후 `qk.company(42)` 하나를 무효화하면 시세·주문패널·지표가 전부 따라오게 하기 위해서다.
 * 키가 URL을 그대로 베끼면 이 계층이 사라지고 다시 손으로 나열해야 한다.
 */
export const qk = {
  auth: ["auth", "me"] as const,
  fx: ["fx", "usdkrw"] as const,
  wallet: ["wallet"] as const,

  nicknameAvailable: (candidate: string) => ["nickname", candidate] as const,

  companies: (filters?: Record<string, unknown>) =>
    (filters ? ["companies", filters] : ["companies"]) as readonly unknown[],

  /**
   * 종목 하위 6개(상세·차트·토픽·지표·주문패널·시세)의 부모.
   * **여기에 응답을 직접 담지 않는다** — 담으면 `getQueryData(qk.company(42))`가
   * 이름공간이 아니라 상세 응답을 돌려주고, 체결 후 낙관적 `setQueryData`가 그걸 덮어쓴다.
   */
  company: (id: number) => ["company", id] as const,
  companyDetail: (id: number) => ["company", id, "detail"] as const,
  companyChart: (id: number, period: string) => ["company", id, "chart", period] as const,
  /**
   * 기간이 키에 들어간다 — 차트와 **같은 기간 파라미터**를 쓰기 때문이다(002 FR-015).
   * 빼면 `3M`으로 채워진 캐시가 `1Y` 탭에도 그대로 나와 뉴스·캡션이 차트와 어긋난다.
   */
  companyTopics: (id: number, period: string) => ["company", id, "topics", period] as const,
  companyMetrics: (id: number) => ["company", id, "metrics"] as const,
  companyOrderPanel: (id: number) => ["company", id, "orderPanel"] as const,
  /**
   * ⚠️ **지금은 쓰이지 않는다.** 실시간 현재가의 소유자는 쿼리 캐시가 아니라 Zustand
   * 스토어다(`lib/quotes/quoteStore.ts` · AGENTS.md §4 — 푸시로 오는 것은 Zustand).
   * 그래서 `invalidateAfterTrade`의 `qk.company(id)`도 현재가에는 닿지 않는데, **닿을 필요가
   * 없다** — 체결은 시장가를 바꾸지 않는다. 바뀌는 것은 잔고·보유수량이고 그건 주문 패널
   * 응답이 들고 온다. 키를 지우지 않고 남겨 두는 이유는 이 이름공간이 무효화 단위의
   * 뼈대이기 때문이다(위 `company` 주석).
   */
  companyQuote: (id: number) => ["company", id, "quote"] as const,
  /**
   * 확인 다이얼로그가 열려 있는 동안의 견적(003 FR-008).
   *
   * **방향과 수량이 키에 들어간다** — 빼면 `3주 매도`와 `1주 매수`가 캐시 한 칸을 공유해서,
   * 수량을 바꿔 다시 연 창에 이전 금액이 한 프레임 먼저 뜬다. 확인 창에서 그 한 프레임은
   * "본 것과 다른 값"이다(`newsTopics`·`search`와 같은 함정).
   *
   * **`attempt`는 버튼을 누른 횟수다.** 이것까지 키에 넣는 이유: 방향·수량이 같으면 키가 같아,
   * 견적이 한 번 실패한 뒤 같은 버튼을 다시 눌러도 쿼리가 다시 돌지 않는다 — 두 번째 클릭이
   * 아무 일도 하지 않는 것처럼 보인다. 누를 때마다 키를 새로 만들어 항상 새 견적을 받는다.
   *
   * `company(id)` 아래라 체결 직후 `invalidateAfterTrade`가 함께 쓸어 간다 —
   * 체결이 끝난 견적은 그 순간 낡은 값이다.
   */
  companyOrderPreview: (id: number, side: string, qty: number, attempt: number) =>
    ["company", id, "preview", side, qty, attempt] as const,

  orders: ["orders", "me"] as const,
  ranking: (scope: "all" | "rivals" = "all") => ["ranking", scope] as const,

  /**
   * 순위표 화면의 이어 읽기(FR-002 개정 2026-09-21). `ranking(scope)`와 **일부러 다른 키**다 —
   * `useInfiniteQuery`가 들고 있는 것은 페이지 배열이라 한 장짜리 `useQuery` 캐시와 모양이 다르고,
   * 같은 키를 나눠 쓰면 뉴스 첫 화면의 미리보기 카드가 서른 행짜리 페이지 사슬을 물려받는다.
   * 둘 다 `["ranking"]` 아래라 체결·라이벌 무효화는 그대로 한 번에 걸린다.
   */
  rankingBoard: (scope: "all" | "rivals" = "all") => ["ranking", scope, "infinite"] as const,
  /**
   * 닉네임 검색. **`["ranking"]` 아래 둔다.** 라이벌 등록·해제와 체결 후 무효화가
   * `["ranking"]`을 통째로 지우므로 검색 결과의 `isRival`·자산도 함께 따라온다(SC-006).
   *
   * 별도 이름공간에 두면 `+ 라이벌`을 눌러도 검색 결과의 버튼이 그대로 남아,
   * 같은 사람이 표에서는 라이벌이고 검색에서는 아닌 화면이 된다.
   */
  rankingSearch: (q: string) => ["ranking", "search", q] as const,
  /**
   * 입력 중 자동완성. 검색과 **다른 키**다 — 응답 모양이 다르고(이름만) 무효화 이유도 다르다.
   * 닉네임은 체결로 바뀌지 않지만 `["ranking"]` 아래 두어 정리 단위를 하나로 유지한다.
   */
  rankingSuggest: (q: string) => ["ranking", "suggest", q] as const,
  portfolio: (userId: number) => ["portfolio", userId] as const,

  /**
   * 지구본 (005 FR-003). **날짜가 키에 들어간다**(009 S26) — 인자는 `lib/news.ts`의 `newsQuery()`가
   * 만든 쿼리 문자열이고 **요청 URL과 같은 값**이라 키와 URL이 갈릴 수 없다(`search`와 같은 형태).
   * 빠뜨리면 어제 캐시가 오늘 탭에 나온다 — `◀`를 눌러 3월 12일을 본 뒤 `오늘로`를 눌렀는데
   * 지구본 건수는 3월 12일 것이 그대로 남는다. 오늘은 빈 문자열이다(`date`를 싣지 않으므로).
   */
  newsGlobe: (query: string) => ["news", "globe", query] as const,
  /** 그 날의 겹침 (005 FR-024). 날짜 축은 `newsGlobe`와 같은 이유·같은 값이다. `["news"]` 무효화로 함께 갱신된다. */
  newsOverlaps: (query: string) => ["news", "overlaps", query] as const,
  /**
   * 그 날의 헤드라인 (005 FR-022). **`limit`이 키에 들어간다** — 빼면 3건짜리와 10건짜리가
   * 캐시 한 칸을 공유해서, 먼저 도착한 쪽의 길이가 그대로 남는다(`trendingKeywords`와 같은 함정).
   * 009부터 날짜까지 함께 든 쿼리 문자열(`limit=3&date=…`)을 받는다 — 빠뜨리면 어제 캐시가 오늘 탭에 나온다.
   */
  newsHeadlines: (query: string) => ["news", "headlines", query] as const,
  /** 급증 키워드 (005 FR-025 · 006 소유 데이터). 뉴스가 아니라 키워드 아래 둔다. 날짜를 받지 않는다 — 최근 7일은 오늘 기준이다. */
  trendingKeywords: (limit: number) => ["keywords", "trending", limit] as const,
  /**
   * 국가별 그 날의 토픽. **국가가 키에 들어가야 한다** — 상수로 두면 5개국이 캐시 한 칸을
   * 공유해서, 독일을 열어 둔 채 미국을 누르면 미국 응답이 오기 전까지 독일 카드가 그대로 보인다.
   * 009부터 **날짜도 함께** 든 쿼리 문자열(`country=us&date=…`)이다 — 빠뜨리면 어제 캐시가 오늘 탭에 나온다.
   * `["news"]`를 무효화하면 지구본 건수와 5개국 패널이 함께 갱신된다.
   */
  newsTopics: (query: string) => ["news", "topics", query] as const,
  topic: (id: number) => ["topic", id] as const,
  /**
   * 검색. **필터가 키에 들어가야 한다** — 검색어만 넣으면 기간·국가·업종을 바꿔도 캐시 한 칸을
   * 공유해서 화면이 그대로 있고, 사용자는 필터가 고장 났다고 읽는다(위 `newsTopics`와 같은 함정).
   *
   * <p>`lib/search.ts`의 `searchParams()`가 만든 쿼리 문자열을 그대로 받는다 — <b>요청 URL과
   * 같은 값</b>이라 키와 URL이 갈릴 수 없다.
   */
  search: (query: string) => ["search", query] as const,

  // ── 009 과거 모의투자 ─────────────────────────────────────────
  /** 열람 가능한 날짜(009 FR-008). 날짜 선택기와 시나리오 목록이 이것 하나만 읽는다. `["news"]` 아래다. */
  newsCoverage: ["news", "coverage"] as const,
  replayPresets: ["replay", "presets"] as const,
  /** 진행 중인 내 세션. 서버가 소유하고 화면은 이 캐시만 본다 — Zustand에 사본을 두지 않는다(S43). */
  replaySession: ["replay", "session", "current"] as const,
  /**
   * 주차 화면. **주차가 키에 들어간다** — 전진하면 다른 캐시 칸이다. 빼면 전진 직후 한 프레임 동안
   * 지난 주 화면이 그대로 보이고, 그 한 프레임이 "커서 이후 데이터"로 읽힌다(SC-001·SC-002).
   */
  replayWeek: (sessionId: number, weekNo: number) => ["replay", "session", sessionId, "week", weekNo] as const,
  replayOrderPanel: (sessionId: number, weekNo: number, companyId: number) =>
    ["replay", "session", sessionId, "week", weekNo, "orderPanel", companyId] as const,
  /*
   * ⚠️ **세션 주문 견적 키는 없다**(2026-09-17). 확인 다이얼로그를 걷으면서 세션 견적이 쿼리가
   * 아니라 **확정과 한 뮤테이션 안에서 이어지는 한 번의 호출**이 되었다(`useExecuteReplayOrder`).
   * 캐시에 담을 것이 없으므로 키도 없다 — 1차 주문의 `companyOrderPreview`는 폴링하는 쿼리라
   * 그대로 남는다.
   */
  replayRuns: ["replay", "runs"] as const,
  replayScorecard: (runId: string) => ["replay", "scorecard", runId] as const,
} as const;

/**
 * 세션 체결 후 낡는 것들 (009 FR-030·FR-033 ④). 실시간 `invalidateAfterTrade`와 **갈라 둔 것이 의도다** —
 * 플레이 체결은 live 지갑·랭킹·내 주문 목록에 닿지 않아야 하고(FR-024), 그 키를 무효화하면 화면이
 * 그것들을 다시 읽어 "닿은 것처럼" 보인다. 세션 이름공간 하나만 쓸어 간다.
 */
export function invalidateAfterReplayTrade(
  queryClient: { invalidateQueries: (f: { queryKey: readonly unknown[] }) => unknown },
  sessionId: number,
) {
  queryClient.invalidateQueries({ queryKey: ["replay", "session", sessionId] });
}

/**
 * 체결 후 낡는 것들 (003 매매 · FR-026 · NF-01).
 *
 * **여기 목록이 곧 규칙이다.** 매매 코드에서 키를 손으로 나열하지 말고 이걸 부른다 —
 * 한 줄 빼먹으면 헤더에 옛날 잔고가 남고, 그건 "내 돈이 틀리게 보이는" 버그다.
 * 새 화면이 체결에 영향받는 값을 읽기 시작하면 그 키를 **여기에** 추가한다.
 */
export function invalidateAfterTrade(
  queryClient: { invalidateQueries: (f: { queryKey: readonly unknown[] }) => unknown },
  companyId: number,
  userId?: number,
) {
  queryClient.invalidateQueries({ queryKey: qk.wallet });
  queryClient.invalidateQueries({ queryKey: qk.company(companyId) }); // 주문패널·시세까지
  queryClient.invalidateQueries({ queryKey: qk.orders });
  queryClient.invalidateQueries({ queryKey: ["ranking"] }); // 전체·라이벌 둘 다
  if (userId !== undefined) queryClient.invalidateQueries({ queryKey: qk.portfolio(userId) });
}
