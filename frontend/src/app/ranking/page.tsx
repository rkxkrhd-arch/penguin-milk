"use client";

import { useState } from "react";
import type { RankingTab } from "@/api/ranking";
import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
import { MyRankBar } from "@/features/ranking/MyRankBar";
import { RankingHeader } from "@/features/ranking/RankingHeader";
import { RankingSignInNote } from "@/features/ranking/RankingSignInNote";
import { RankingTable } from "@/features/ranking/RankingTable";
import { RivalButton } from "@/features/ranking/RivalButton";
import { UserSearchBox } from "@/features/ranking/UserSearchBox";
import { UserSearchResults } from "@/features/ranking/UserSearchResults";
import { MIN_USER_QUERY, useRankingBoard } from "@/lib/ranking";
import { useAuth } from "@/lib/session";

/**
 * S8 랭킹 (FR-001~005·012).
 *
 * <p><b>가드가 없다</b>(FR-005 개정 2026-09-08). 순위표는 로그인 없이도 본다 — 남의 순위를
 * 보는 것은 뉴스·주식 열람과 같은 성질이라(AU-06) 서비스가 무엇인지 보여 주는 화면을 로그인
 * 뒤에 둘 이유가 없다. 예전에는 `RequireAuth`가 비로그인 방문자를 뉴스로 보내고 그 위에
 * 로그인 다이얼로그를 띄웠는데, 그건 아무것도 누르지 않은 사람에게 로그인을 요구하는 일이었다
 * (001 FR-007 "필요할 때"). `/wallet`·`/portfolio`는 그대로 `RequireAuth`를 쓴다.
 *
 * <p><b>로그인이 가르는 것은 참여다.</b> 목록은 누구에게나 같지만 <b>자기 행</b>(`me`)과
 * 라이벌은 세션에 딸린 것이라, 비로그인 방문자에게는 세 가지가 함께 사라진다 — `라이벌` 탭,
 * 유저 검색창, 행마다의 `+ 라이벌` 버튼. 셋 다 서버가 401로 답할 조작이고, <b>누를 수 없는 것을
 * 보여 주고 나서 막지 않는다.</b> 무엇이 빠졌는지는 {@link RankingSignInNote}가 한 줄로 말한다.
 *
 * <p><b>탭은 `useState`다.</b> `useSearchParams()`를 쓰면 Suspense 경계가 필요해지고 이 트리가
 * 통째로 클라이언트 렌더로 내려간다(AGENTS.md §8). 탭은 새로고침에 살아남아야 할 상태가 아니다.
 *
 * <p><b>순위표는 한 페이지씩 이어 내려간다</b>(FR-002 개정 2026-09-21). 예전의 `상위 10 + ··· +
 * 내 주변 ±3`을 대신하는 것이 둘이다 — 목록은 {@link RankingTable}이 이어 붙이고, 자기 행은
 * {@link MyRankBar}가 목록 밖에 고정해 그린다. 그래서 100등도 스크롤 어디에서나 자기 줄을 본다.
 *
 * <p><b>검색은 표를 대체한다.</b> 목록은 끝까지 닿지만 등록하려는 상대가 몇 등인지 모르면 훑는
 * 수밖에 없다 — `UserSearchBox`가 이름으로 그 사람을 찾아 오고, 결과는 순위표와 같은 행으로
 * 그려져 `+ 라이벌`이 그대로 붙는다(FR-010·011).
 *
 * <p><b>검색은 확정될 때만 나간다.</b> 입력칸은 초안(`draft`)을 들고, 엔터나 제안 선택으로
 * 확정된 값만 `query`가 된다 — 치는 동안의 자동완성은 검색창이 따로 맡는다(`UserSearchBox`).
 * 확정된 값을 화면이 갖는 이유는 <b>무엇을 그릴지가 그 값에서 갈리기 때문</b>이다.
 */
export default function RankingPage() {
  const [tab, setTab] = useState<RankingTab>("all");
  // 입력칸의 초안. 검색창이 아니라 여기가 들고 있어야 탭·`검색 지우기`로 비울 때 함께 비워진다
  // (안에 두면 화면에는 지워진 검색어가 남는다 — UserSearchBox 주석).
  const [draft, setDraft] = useState("");
  // 확정된 검색어. 엔터·제안 선택으로만 바뀐다 — 치는 동안에는 순위표가 그대로 있다.
  const [query, setQuery] = useState("");
  // 2자 미만은 검색이 아니라 "아직 시작하지 않은 상태"다(검색창이 한 번 더 막지만, 무엇을
  // 그릴지는 이 파일이 정하므로 판정도 여기 둔다).
  const searching = query.length >= MIN_USER_QUERY;
  const { authenticated, nicknameConfirmed, isLoading: authLoading } = useAuth();
  /*
   * 순위표는 늘 읽는다 — 이 경로는 이제 로그인을 요구하지 않으므로 `enabled`가 401을 피하는
   * 가드가 아니다(`lib/ranking.ts` 주석). 인증 확인을 기다리지 않는 것도 의도다: 응답은 서버가
   * 쿠키를 보고 만들므로 `auth/me` → `ranking` 워터폴을 만들 이유가 없다.
   */
  const {
    rows,
    me,
    total,
    rivalCount,
    updatedAt,
    isPending,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    data,
  } = useRankingBoard(tab, true);

  function clearSearch() {
    setDraft("");
    setQuery("");
  }

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <RankingHeader
        tab={tab}
        // 탭을 누르면 검색을 끝낸다. 검색 결과가 순위표 자리를 차지하고 있으므로, 지우지 않으면
        // 탭을 눌러도 화면이 그대로여서 탭이 고장 난 것처럼 보인다.
        onTabChange={(next) => {
          setTab(next);
          clearSearch();
        }}
        updatedAt={updatedAt}
        rivalCount={rivalCount}
        // 라이벌 탭은 등록할 수 있는 사람에게만 있다 — 없는 관계를 담은 빈 표를 보여 주지 않는다.
        showTabs={nicknameConfirmed}
        /*
          유저 검색 (FR-010·011) — 목록은 끝까지 이어지지만(FR-002) 몇 등인지 모르는 사람은
          훑어서만 닿는다. 이름으로 곧장 가는 길이고, 탭 박스 맞은편에 앉는다.

          검색창 자체를 넘기지 않는 것이 요점이다. `enabled={false}`로 두면 칸은 보이는데
          엔터에 아무 일도 일어나지 않아, 고장 난 검색창이 된다.
        */
        searchSlot={
          nicknameConfirmed ? (
            <UserSearchBox
              value={draft}
              onChange={setDraft}
              onSubmit={setQuery}
              enabled={nicknameConfirmed}
            />
          ) : undefined
        }
      />

      {/*
        인증 상태를 알기 전에는 그리지 않는다 — 먼저 그리면 로그인 사용자에게 로그인 안내가
        깜빡였다 사라진다(AGENTS.md §3). 아래 표도 같은 이유로 함께 기다린다.
      */}
      {!authLoading && !authenticated && <RankingSignInNote />}

      {searching ? (
        /*
          검색 중에는 결과가 순위표 자리를 차지한다. 둘을 함께 두면 같은 사람이 두 표에 나올 수
          있고, 그때 라이벌 버튼도 두 개가 되어 어느 쪽을 눌렀는지 알 수 없다.
          순위표 조회는 뒤에서 계속 돈다(`useRankingBoard`) — 검색을 지우면 기다림 없이 돌아온다.
        */
        <UserSearchResults query={query} enabled={nicknameConfirmed} onClear={clearSearch} />
      ) : (
        <AreaState
          isPending={authLoading || isPending}
          error={error}
          hasData={data !== undefined}
          onRetry={() => void refetch()}
          skeleton={<TableSkeleton />}
          empty={
            // 라이벌 0명일 때만 쓰는 문구다(S8 표). 전체 탭에는 빈 상태가 없다 —
            // 사용자가 하나도 없을 수는 없고(나는 항상 포함된다) 없는 문구를 만들지 않는다.
            tab === "rivals" && rivalCount === 0
              ? { when: true, message: "라이벌을 추가하면 그 사람들과만 겨루는 순위를 볼 수 있어요" }
              : undefined
          }
        >
          {data && (
            <RankingTable
              rows={rows}
              total={total}
              hasMore={hasNextPage}
              onMore={() => void fetchNextPage()}
              isLoadingMore={isFetchingNextPage}
              // 등록할 수 없는 사람에게는 버튼 자체를 주지 않는다 — 슬롯이 없으면 그 칸은 빈다.
              rivalSlot={nicknameConfirmed ? (row) => <RivalButton row={row} /> : undefined}
            />
          )}
        </AreaState>
      )}

      {/*
        내 순위 고정 줄 (SC-001). **검색 중에는 그리지 않는다** — 그 화면의 주어는 내가 아니라
        찾고 있는 사람이고, 결과 위에 내 순위가 붙어 있으면 무엇에 대한 순위인지 흐려진다.
        비로그인·닉네임 미확정은 `me`가 애초에 null이라 조건이 하나 더 필요하지 않다.
      */}
      {!searching && me && <MyRankBar row={me} />}

      <RankingDisclaimer />
    </section>
  );
}

/** 표 모양을 닮은 스켈레톤 — 그럴듯한 값을 먼저 그리지 않는다(AGENTS.md §3). */
function TableSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">순위를 불러오는 중</span>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}
