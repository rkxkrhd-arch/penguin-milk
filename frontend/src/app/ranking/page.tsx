"use client";

import { useEffect, useState } from "react";
import { AUTH_REQUIRED_EVENT } from "@/api/client";
import type { RankingTab } from "@/api/ranking";
import { AreaState } from "@/components/stock/AreaState";
import { Skeleton } from "@/components/stock/Skeleton";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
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
 * <p><b>조회는 닉네임까지 확정된 뒤에만 켠다.</b> 비로그인으로 부르면 401이 나고 `client.ts`가
 * 로그인 다이얼로그를 띄운다 — 아무것도 누르지 않은 사용자에게 그게 뜨면 FR-007 위반이다.
 * 001 US4의 `RequireAuth`가 아직 없어 여기서 직접 가드하고, 머지되면 그것으로 교체한다.
 */
export default function RankingPage() {
  const [tab, setTab] = useState<RankingTab>("all");
  const { authenticated, nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { data, isPending, error, refetch } = useRanking(tab, nicknameConfirmed);

  // 랭킹은 로그인 전용이다(FR-005). URL로 바로 들어온 비로그인 방문자에게 001 LoginDialog를 띄운다.
  useEffect(() => {
    if (!authLoading && !authenticated) {
      window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail: { path: "/api/ranking" } }));
    }
  }, [authLoading, authenticated]);

  if (!authLoading && !authenticated) {
    return (
      <section className="glass mx-auto max-w-2xl rounded-3xl p-8 text-center text-sm text-ink-dim">
        로그인하면 순위와 라이벌을 볼 수 있어요.
      </section>
    );
  }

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
