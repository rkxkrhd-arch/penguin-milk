"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiError } from "@/api/client";
import {
  rankingApi,
  type MyOrders,
  type Portfolio,
  type Ranking,
  type RankingTab,
  type UserSearch,
  type UserSuggest,
} from "@/api/ranking";
import { qk } from "./queryKeys";
import { useAuth } from "./session";

/**
 * 랭킹(004)의 데이터 계층 — 화면은 `api.get`을 직접 부르지 않고 이 훅을 지난다(AGENTS.md §4).
 * 쿼리 키는 `qk`에서만 가져온다. `qk.ranking(tab)`은 001이 이미 만들어 뒀고
 * `invalidateAfterTrade`가 체결 후 `["ranking"]`을 통째로 무효화한다.
 */

/**
 * 랭킹 <b>첫 페이지 한 장</b> (FR-001~004·012).
 *
 * <p><b>순위표 화면은 이걸 쓰지 않는다</b>({@link useRankingBoard}). 여기 남은 소비자는 뉴스 첫
 * 화면의 미리보기 카드 하나다 — 상위 셋과 내 줄만 보여 주는 자리라 이어 읽을 것이 없고,
 * `useInfiniteQuery`의 페이지 배열을 물려받을 이유도 없다.
 *
 * <p>`refetchInterval`이 30초인 이유는 SC-003이다 — 현재가·환율 갱신이 30초 안에 순위에
 * 반영되어야 하고, 서버는 그것을 007 스트림(5초 마이크로배치)으로 하므로 화면은 30초마다
 * 다시 읽으면 목표 안에 든다. 더 짧게 두면 사용자 수백 × 초당 요청이 되고 얻는 것이 없다.
 *
 * <p>라이벌 등록·해제의 1초 반영(SC-006)은 이 주기가 아니라 mutation 후 즉시 무효화로 만든다.
 *
 * @param enabled 조회를 켜는가. <b>`/api/ranking`은 로그인을 요구하지 않으므로</b>(FR-005 개정)
 *                이 인자는 더 이상 401을 피하는 가드가 아니다 — 화면이 그 순위표를 <b>지금
 *                필요로 하는지</b>를 말한다. 뉴스 첫 화면의 미리보기 카드는 자기 행이 있는
 *                사용자에게만 켠다(`RankingPreviewCard` — 그 카드가 답하는 질문이 "내 돈이 몇
 *                번째인가"다). 인자를 남겨 둔 이유는 그 판단의 주인이 호출부라서다(AGENTS.md §4).
 * @param limit   받아 올 행 수. <b>몇 줄을 그릴지 아는 쪽이 정한다</b> — 셋만 그리는 카드가
 *                서른 행을 받아 올 이유가 없다. 생략하면 서버 기본값(30)
 */
export function useRanking(tab: RankingTab, enabled: boolean, limit?: number) {
  const query = useQuery<Ranking>({
    // `limit`이 키에 들어간다 — 같은 탭이어도 세 줄짜리 응답과 서른 줄짜리 응답은 다른 자원이다.
    queryKey: [...qk.ranking(tab), limit ?? null],
    queryFn: () => rankingApi.board(tab, null, limit),
    enabled,
    refetchInterval: 30_000,
  });

  // enabled=false면 TanStack은 isLoading이 아니라 isPending을 세운다. 호출조차 없는 상태를
  // "불러오는 중"으로 보고하면 화면이 영원히 스켈레톤에 머문다(001 useWallet과 같은 처리).
  return { ...query, isPending: enabled && query.isPending };
}

/**
 * 순위표 이어 읽기 (FR-002 개정 2026-09-21) — S8 화면이 쓰는 훅.
 *
 * <p><b>페이지를 손으로 이어 붙이지 않는다.</b> `useMyOrders`와 같은 이유다 — 커서와 배열을
 * 직접 들면 창 포커스 복귀·체결 후 무효화로 같은 페이지를 다시 읽을 때 같은 행이 두 번 쌓인다.
 *
 * <p><b>커서를 해석하지 않는다.</b> `getNextPageParam`이 하는 일은 응답의 `nextCursor`를 그대로
 * 다음 요청에 넘기는 것뿐이고, `null`이면 `undefined`로 바꿔 "더 없음"을 알린다.
 *
 * <p><b>폴링은 적재한 페이지를 처음부터 순서대로 다시 읽는다.</b> TanStack이 refetch 때 첫
 * 페이지를 먼저 읽고 그 응답으로 다음 커서를 <b>다시 만들어</b> 사슬을 잇기 때문에, 그사이
 * 순위가 움직여도 이어 붙인 목록이 중간에서 갈라지지 않는다(research R-16). 일부만 새로 읽으면
 * 한 표 안에 시각이 다른 두 구간이 생기는데 그게 더 나쁘다.
 *
 * <p>`total`·`rivalCount`·`updatedAt`·`me`는 <b>첫 페이지의 값</b>을 쓴다. 모든 페이지에 같은
 * 값이 실려 오지만 가장 나중에 받은 것이 아니라 <b>사슬의 머리</b>를 봐야 헤더와 목록의 시각이
 * 어긋나지 않는다.
 */
export function useRankingBoard(tab: RankingTab, enabled: boolean) {
  const query = useInfiniteQuery<Ranking>({
    queryKey: qk.rankingBoard(tab),
    queryFn: ({ pageParam }) => rankingApi.board(tab, pageParam as string | null),
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    refetchInterval: 30_000,
  });

  const head = query.data?.pages[0];

  return {
    ...query,
    /** 지금까지 이어 붙인 모든 행. 순위 번호는 서버가 매긴 전체 기준 그대로다. */
    rows: query.data?.pages.flatMap((page) => page.items) ?? [],
    /** 내 행 — 목록 어디까지 내려갔는지와 무관하다. 화면이 고정해 그린다(SC-001). */
    me: head?.me ?? null,
    total: head?.total ?? 0,
    rivalCount: head?.rivalCount ?? 0,
    updatedAt: head?.updatedAt ?? null,
    isPending: enabled && query.isPending,
  };
}

/**
 * 검색어 길이 — 계약 `q`의 `minLength`·`maxLength` 그대로다. 닉네임 자체가 2~16자라
 * (`NICKNAME_PATTERN`) 그 밖의 검색어는 아무도 맞히지 못한다.
 *
 * 화면이 이 값을 직접 적지 않는 이유: 입력의 `maxLength`, 버튼 비활성 조건, 안내 문구가
 * 전부 같은 수를 써야 하는데 세 곳에 적으면 하나만 고쳐진다.
 */
export const MIN_USER_QUERY = 2;
export const MAX_USER_QUERY = 16;

/**
 * 닉네임으로 사람 찾기 (FR-010·011) — 랭킹 표 밖의 사람을 라이벌로 등록할 경로.
 *
 * <p><b>폴링하지 않는다.</b> 순위표는 순위가 움직이는 화면이라 30초마다 다시 읽지만, 검색은
 * "이 사람을 찾아 등록한다"는 한 번의 조작이다. 30초마다 다시 읽으면 누르려던 행이 눈앞에서
 * 순서를 바꾼다. 라이벌 버튼을 누른 뒤의 갱신은 폴링이 아니라 `["ranking"]` 무효화가 한다
 * (`qk.rankingSearch`가 그 아래에 있다).
 *
 * <p><b>2자 미만이면 서버를 부르지 않는다.</b> 서버도 400으로 막지만, 그 400은 화면에
 * 오류 카드로 나타난다 — 아직 다 치지도 않은 검색어에 대한 답으로는 틀렸다. 디바운스가 있어도
 * 이 하한은 필요하다: 기다림은 <b>덜 부르게</b> 할 뿐 한 글자짜리 요청을 막지는 못한다.
 *
 * @param q       확정된 검색어 — 타이핑이 멎은 뒤의 값이다(디바운스는 화면이 건다).
 *                여기서 다시 디바운스하지 않는다: 무엇을 그릴지가 이 값에서 갈려서
 *                (결과 영역 대 순위표) 화면이 같은 값을 알고 있어야 한다
 * @param enabled 닉네임까지 확정된 사용자일 때만 켠다 — `useRanking`과 같은 이유다
 */
export function useUserSearch(q: string, enabled: boolean) {
  const trimmed = q.trim();
  const canSearch = trimmed.length >= MIN_USER_QUERY && trimmed.length <= MAX_USER_QUERY;

  const query = useQuery<UserSearch>({
    queryKey: qk.rankingSearch(trimmed),
    queryFn: () => rankingApi.searchUsers(trimmed),
    enabled: enabled && canSearch,
  });

  // enabled=false를 "불러오는 중"으로 보고하면 화면이 영원히 스켈레톤에 머문다(useRanking과 같다).
  return { ...query, canSearch, isPending: enabled && canSearch && query.isPending };
}

/**
 * 입력 중 닉네임 자동완성 (FR-010·011).
 *
 * <p><b>검색과 나뉜 이유.</b> 검색 한 번은 서버에서 순위표 전량을 읽는다(`RankingService.search`).
 * 그것을 타이핑마다 부를 수는 없어서, 치는 동안에는 이름만 돌려주는 가벼운 경로를 부르고
 * (`/api/ranking/suggest`) <b>진짜 검색은 사용자가 확정할 때</b> 한 번 나간다.
 *
 * <p><b>`staleTime`을 준다.</b> 닉네임은 체결·시세로 바뀌지 않으므로 1분 안에 같은 글자를
 * 다시 치면(지웠다 되돌리기 같은) 캐시로 답한다 — 자동완성에서 그 즉시성이 곧 품질이다.
 *
 * <p><b>이전 결과를 지우지 않는다</b>(`placeholderData`). 한 글자 더 칠 때마다 목록이 비었다가
 * 다시 차면 눈에는 <b>깜빡임</b>으로 보이고, 마우스로 고르려던 항목이 그 사이 사라진다.
 *
 * @param q       디바운스를 지난 입력값. 화면이 건다(`app/ranking/page.tsx`)
 * @param enabled 목록을 열어 둘 때만 켠다 — 닫힌 목록을 위해 요청할 이유가 없다
 */
export function useUserSuggest(q: string, enabled: boolean) {
  const trimmed = q.trim();
  const canSuggest = trimmed.length >= MIN_USER_QUERY && trimmed.length <= MAX_USER_QUERY;

  const query = useQuery<UserSuggest>({
    queryKey: qk.rankingSuggest(trimmed),
    queryFn: () => rankingApi.suggestUsers(trimmed),
    enabled: enabled && canSuggest,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
  });

  return {
    /** 제안 목록. 실패해도 빈 배열이다 — 자동완성이 안 뜨는 것은 오류 카드로 알릴 일이 아니다 */
    suggestions: query.data?.items ?? [],
    /** 서버가 답한 검색어. 화면이 "지금 친 글자에 대한 답인지" 확인하는 데 쓴다 */
    answeredFor: query.data?.q,
    isPending: enabled && canSuggest && query.isPending,
  };
}

/** 등록·해제 한 번의 입력. `isRival`이 방향을 정한다 — 버튼이 보여 주는 상태 그대로다. */
export type RivalToggle = { userId: number; isRival: boolean };

/**
 * 라이벌 등록·해제 (FR-010·011).
 *
 * <p><b>성공 즉시 무효화한다.</b> SC-006의 "1초 안에 반영"은 30초 폴링으로는 못 만든다 —
 * `["ranking"]`을 통째로 지워 전체·라이벌 두 탭이 함께 다시 읽히게 한다.
 * 그 사람 포트폴리오의 `isRival`도 같이 낡으므로 함께 지운다.
 *
 * <p><b>낙관적 업데이트를 하지 않는다.</b> 상한 20(SC-006)과 멱등을 서버가 판정하므로
 * 먼저 눌린 것처럼 그려 두면 21번째에서 되돌려야 하고, 그 되돌림이 사용자에게는 깜빡임이다.
 * 응답이 오면 목록이 다시 읽히고, 그 사이 버튼은 `isPending`으로 잠긴다.
 *
 * <p>실패는 삼키지 않고 `ApiError`로 남긴다 — 버튼이 서버 `message`를 그대로 옆에 쓴다.
 */
export function useRivalMutation() {
  const queryClient = useQueryClient();

  return useMutation<unknown, ApiError, RivalToggle>({
    mutationFn: ({ userId, isRival }) =>
      isRival ? rankingApi.removeRival(userId) : rankingApi.addRival(userId),
    onSuccess: (_result, { userId }) => {
      queryClient.invalidateQueries({ queryKey: ["ranking"] });
      queryClient.invalidateQueries({ queryKey: qk.portfolio(userId) });
    },
  });
}

/**
 * 포트폴리오 열람 (FR-014).
 *
 * <p><b>`me`를 내 숫자 id로 바꿔 키를 통일한다.</b> `qk.portfolio("me")`와 `qk.portfolio(7)`이
 * 따로 캐시되면 랭킹에서 내 행을 눌러 들어간 화면과 `/portfolio/me`가 서로 낡은 값을 보여 주고,
 * 라이벌 mutation이 무효화하는 키도 하나만 맞는다. 서버가 두 경로를 같은 자원으로 보는 만큼
 * 캐시도 하나여야 한다.
 *
 * <p>폴링하지 않는다 — 랭킹표는 순위가 실시간으로 움직이는 화면이지만(30초) 이쪽은 한 사람을
 * 들여다보는 화면이고, 매매·라이벌 변경 때 무효화로 갱신된다(`invalidateAfterTrade`).
 *
 * @param userIdOrMe 경로 그대로. 숫자 문자열도 받는다(Next 동적 세그먼트가 문자열을 준다)
 * @param enabled    닉네임까지 확정된 사용자일 때만 켠다 — 401이 로그인 다이얼로그를 띄운다
 */
export function usePortfolio(userIdOrMe: string, enabled: boolean) {
  const { user } = useAuth();
  const parsed = Number(userIdOrMe);
  const isMeAlias = userIdOrMe === "me";
  // `me`인데 아직 내 id를 모르면 키를 정할 수 없다 — 그 사이에는 조회를 켜지 않는다.
  const resolvedId = isMeAlias ? user?.id : Number.isInteger(parsed) ? parsed : undefined;

  const query = useQuery<Portfolio>({
    queryKey: qk.portfolio(resolvedId ?? -1),
    queryFn: () => rankingApi.portfolio(isMeAlias ? "me" : parsed),
    enabled: enabled && resolvedId !== undefined,
  });

  return { ...query, isPending: enabled && query.isPending };
}

/**
 * 내 주문 목록 (FR-019·020) — `더 보기` 누적.
 *
 * <p><b>페이지를 손으로 이어 붙이지 않는다.</b> `page` 상태와 배열을 직접 들면 같은 페이지를
 * 재조회할 때(창 포커스 복귀·체결 후 무효화) 같은 주문이 두 번 쌓인다. `useInfiniteQuery`가
 * 페이지별로 캐시를 들고 있어 그 버그가 애초에 없다.
 *
 * <p>키가 `[...qk.orders, "infinite"]`라 `invalidateAfterTrade`의 `qk.orders` 무효화가 <b>접두</b>로
 * 걸린다 — 체결 직후 목록 전체가 함께 낡는다. 새 무효화 규칙을 만들지 않은 이유다.
 */
export function useMyOrders(enabled: boolean) {
  const query = useInfiniteQuery<MyOrders>({
    queryKey: [...qk.orders, "infinite"],
    queryFn: ({ pageParam }) => rankingApi.myOrders(pageParam as number),
    initialPageParam: 0,
    // 서버가 `hasMore`만 준다 — 다음 페이지 번호는 방금 받은 페이지 + 1이다.
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    enabled,
  });

  return {
    ...query,
    orders: query.data?.pages.flatMap((page) => page.items) ?? [],
    isPending: enabled && query.isPending,
  };
}
