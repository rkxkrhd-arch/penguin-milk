"use client";

import { useState } from "react";
import type { RankingTab } from "@/api/ranking";
import { AreaState } from "@/components/stock/AreaState";
import { Skeleton } from "@/components/stock/Skeleton";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { RankingHeader } from "@/features/ranking/RankingHeader";
import { RankingTable } from "@/features/ranking/RankingTable";
import { RivalButton } from "@/features/ranking/RivalButton";
import { useRanking } from "@/lib/ranking";
import { useAuth } from "@/lib/session";

/**
 * S8 랭킹 (FR-001~005·012).
 *
 * <p><b>탭은 `useState`다.</b> `useSearchParams()`를 쓰면 Suspense 경계가 필요해지고 이 트리가
 * 통째로 클라이언트 렌더로 내려간다(AGENTS.md §8). 탭은 새로고침에 살아남아야 할 상태가 아니다.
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
  const { nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { data, isPending, error, refetch } = useRanking(tab, nicknameConfirmed);

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <RankingHeader
        tab={tab}
        onTabChange={setTab}
        updatedAt={data?.updatedAt ?? null}
        rivalCount={data?.rivalCount ?? 0}
      />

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
