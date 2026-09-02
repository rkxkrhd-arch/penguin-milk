"use client";

import { useQuery } from "@tanstack/react-query";
import { rankingApi, type Ranking, type RankingTab } from "@/api/ranking";
import { qk } from "./queryKeys";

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
