"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiError } from "@/api/client";
import {
  rankingApi,
  type MyOrders,
  type Portfolio,
  type Ranking,
  type RankingTab,
} from "@/api/ranking";
import { qk } from "./queryKeys";
import { useAuth } from "./session";

/**
 * 랭킹(004)의 데이터 계층 — 화면은 `api.get`을 직접 부르지 않고 이 훅을 지난다(AGENTS.md §4).
 * 쿼리 키는 `qk`에서만 가져온다. `qk.ranking(tab)`은 001이 이미 만들어 뒀고
 * `invalidateAfterTrade`가 체결 후 `["ranking"]`을 통째로 무효화한다.
 */

/**
 * 랭킹 조회 (FR-001~004·012).
 *
 * <p>`refetchInterval`이 30초인 이유는 SC-003이다 — 현재가·환율 갱신이 30초 안에 순위에
 * 반영되어야 하고, 서버는 그것을 007 스트림(5초 마이크로배치)으로 하므로 화면은 30초마다
 * 다시 읽으면 목표 안에 든다. 더 짧게 두면 사용자 수백 × 초당 요청이 되고 얻는 것이 없다.
 *
 * <p>라이벌 등록·해제의 1초 반영(SC-006)은 이 주기가 아니라 mutation 후 즉시 무효화로 만든다.
 *
 * @param enabled 닉네임까지 확정된 사용자일 때만 켠다. 비로그인·닉네임 미확정으로 부르면
 *                401·403이 나고 `client.ts`가 로그인 다이얼로그를 띄운다 —
 *                아무것도 누르지 않은 사용자에게 그게 뜨면 FR-007 위반이다(AGENTS.md §4).
 */
export function useRanking(tab: RankingTab, enabled: boolean) {
  const query = useQuery<Ranking>({
    queryKey: qk.ranking(tab),
    queryFn: () => rankingApi.board(tab),
    enabled,
    refetchInterval: 30_000,
  });

  // enabled=false면 TanStack은 isLoading이 아니라 isPending을 세운다. 호출조차 없는 상태를
  // "불러오는 중"으로 보고하면 화면이 영원히 스켈레톤에 머문다(001 useWallet과 같은 처리).
  return { ...query, isPending: enabled && query.isPending };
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
