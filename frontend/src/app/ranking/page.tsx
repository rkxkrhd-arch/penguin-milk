"use client";

import { useState } from "react";
import type { RankingTab } from "@/api/ranking";
import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { RankingHeader } from "@/features/ranking/RankingHeader";
import { RankingTable } from "@/features/ranking/RankingTable";
import { RivalButton } from "@/features/ranking/RivalButton";
import { UserSearchBox } from "@/features/ranking/UserSearchBox";
import { UserSearchResults } from "@/features/ranking/UserSearchResults";
import { MIN_USER_QUERY, useRanking } from "@/lib/ranking";
import { useAuth } from "@/lib/session";

/**
 * S8 랭킹 (FR-001~005·012).
 *
 * <p><b>탭은 `useState`다.</b> `useSearchParams()`를 쓰면 Suspense 경계가 필요해지고 이 트리가
 * 통째로 클라이언트 렌더로 내려간다(AGENTS.md §8). 탭은 새로고침에 살아남아야 할 상태가 아니다.
 *
 * <p><b>검색은 표를 대체한다.</b> 순위표에는 상위 10명과 내 주변 ±3만 있어(FR-002) 그 밖의
 * 사람을 라이벌로 등록할 길이 없었다 — `UserSearchBox`가 그 사람을 찾아 오고, 결과는 순위표와
 * 같은 행으로 그려져 `+ 라이벌`이 그대로 붙는다(FR-010·011).
 *
 * <p><b>검색은 확정될 때만 나간다.</b> 입력칸은 초안(`draft`)을 들고, 엔터나 제안 선택으로
 * 확정된 값만 `query`가 된다 — 치는 동안의 자동완성은 검색창이 따로 맡는다(`UserSearchBox`).
 * 확정된 값을 화면이 갖는 이유는 <b>무엇을 그릴지가 그 값에서 갈리기 때문</b>이다.
 *
 * <p><b>가드는 `RequireAuth`가 한다</b>(001 T067). 랭킹은 로그인 전용이라(FR-005) 비로그인
 * 방문자는 뉴스 화면으로 보내고 그 위에 로그인 다이얼로그를 띄운다 — 예전에는 이 파일이
 * 손으로 같은 일을 했는데, `/wallet`·`/portfolio`와 판정이 조금씩 달라 셋을 하나로 모았다.
 */
export default function RankingPage() {
  return (
    <RequireAuth>
      <RankingBoard />
    </RequireAuth>
  );
}

function RankingBoard() {
  const [tab, setTab] = useState<RankingTab>("all");
  // 입력칸의 초안. 검색창이 아니라 여기가 들고 있어야 탭·`검색 지우기`로 비울 때 함께 비워진다
  // (안에 두면 화면에는 지워진 검색어가 남는다 — UserSearchBox 주석).
  const [draft, setDraft] = useState("");
  // 확정된 검색어. 엔터·제안 선택으로만 바뀐다 — 치는 동안에는 순위표가 그대로 있다.
  const [query, setQuery] = useState("");
  // 2자 미만은 검색이 아니라 "아직 시작하지 않은 상태"다(검색창이 한 번 더 막지만, 무엇을
  // 그릴지는 이 파일이 정하므로 판정도 여기 둔다).
  const searching = query.length >= MIN_USER_QUERY;
  const { nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { data, isPending, error, refetch } = useRanking(tab, nicknameConfirmed);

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
        updatedAt={data?.updatedAt ?? null}
        rivalCount={data?.rivalCount ?? 0}
        /*
          유저 검색 (FR-010·011) — 표에 보이는 것은 상위 10명과 내 주변 ±3뿐이라(FR-002)
          그 밖의 사람은 라이벌로 등록할 방법이 없었다. 탭 박스 맞은편에 앉는다.
        */
        searchSlot={
          <UserSearchBox
            value={draft}
            onChange={setDraft}
            onSubmit={setQuery}
            enabled={nicknameConfirmed}
          />
        }
      />

      {searching ? (
        /*
          검색 중에는 결과가 순위표 자리를 차지한다. 둘을 함께 두면 같은 사람이 두 표에 나올 수
          있고, 그때 라이벌 버튼도 두 개가 되어 어느 쪽을 눌렀는지 알 수 없다.
          순위표 조회는 뒤에서 계속 돈다(`useRanking`) — 검색을 지우면 기다림 없이 돌아온다.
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
            tab === "rivals" && data?.rivalCount === 0
              ? { when: true, message: "라이벌을 추가하면 그 사람들과만 겨루는 순위를 볼 수 있어요" }
              : undefined
          }
        >
          {data && (
            <RankingTable board={data} rivalSlot={(row) => <RivalButton row={row} />} />
          )}
        </AreaState>
      )}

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
