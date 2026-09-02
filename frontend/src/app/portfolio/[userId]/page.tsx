"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { ApiError, AUTH_REQUIRED_EVENT } from "@/api/client";
import { AreaState } from "@/components/stock/AreaState";
import { Skeleton } from "@/components/stock/Skeleton";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
import { HoldingsList } from "@/features/ranking/HoldingsList";
import { MyOrdersList } from "@/features/ranking/MyOrdersList";
import { RivalButton } from "@/features/ranking/RivalButton";
import { Scorecard } from "@/features/ranking/Scorecard";
import { CutInLayer } from "@/features/trade/CutInLayer";
import { formatKrw, formatPct, formatSignedPct, roundedPct } from "@/lib/format";
import { useMyOrders, usePortfolio } from "@/lib/ranking";
import { useAuth } from "@/lib/session";

/**
 * S9 포트폴리오 (FR-014~016).
 *
 * <p><b>랭킹에서 닉네임을 눌러 오는 화면이다.</b> 그래서 첫 줄이 `← 랭킹으로`다 — 브라우저
 * 뒤로가기에 맡기면 URL로 직접 들어온 사람에게는 나갈 길이 없다.
 *
 * <p>`userId`는 숫자이거나 `me`다. 별칭은 서버가 풀고(계약 `UserIdOrMe`) 훅이 캐시 키만
 * 내 id로 통일한다 — 같은 사람을 두 키로 캐시하면 한쪽이 낡는다.
 *
 * <p><b>본인 섹션은 서버가 보내 줄 때만 그린다.</b> 성적표와 주문 목록은 타인 열람에서 응답에
 * 아예 없다(`scorecard: null`) — 화면에서 숨기는 것이 아니라 그릴 것이 없다.
 *
 * <p>컷인은 `CutInLayer`가 받는다. 조건 판정은 서버가 하고 "하루 1회"는 그 안의
 * `useCutInOnce`가 `localStorage`로 기억한다(R-10) — 003 체결 다이얼로그와 같은 층이다.
 */
export default function PortfolioPage() {
  const params = useParams<{ userId: string }>();
  const userId = params.userId;
  const { authenticated, nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { data, isPending, error, refetch } = usePortfolio(userId, nicknameConfirmed);
  // 주문 목록은 본인 열람에서만 부른다 — 타인 화면에서 부르면 내 주문이 남의 화면에 붙는다.
  const myOrders = useMyOrders(nicknameConfirmed && data?.isMe === true);

  // 포트폴리오도 로그인 전용이다(FR-005). URL로 바로 들어온 비로그인 방문자에게 다이얼로그를 띄운다.
  useEffect(() => {
    if (!authLoading && !authenticated) {
      window.dispatchEvent(
        new CustomEvent(AUTH_REQUIRED_EVENT, { detail: { path: `/api/users/${userId}/portfolio` } }),
      );
    }
  }, [authLoading, authenticated, userId]);

  if (!authLoading && !authenticated) {
    return (
      <section className="glass mx-auto max-w-2xl rounded-3xl p-8 text-center text-sm text-ink-dim">
        로그인하면 다른 사람의 포트폴리오를 볼 수 있어요.
      </section>
    );
  }

  // 없는 사용자에게 `다시 시도`를 내밀지 않는다 — 몇 번 눌러도 없다(`retryable: false`).
  if (notFound(error)) {
    return (
      <section className="mx-auto flex max-w-2xl flex-col gap-4">
        <Link href="/ranking" className="text-sm text-ink-dim hover:text-neon-blue">
          ← 랭킹으로
        </Link>
        <p className="glass rounded-3xl p-8 text-center text-sm text-ink-dim">
          찾을 수 없는 사용자입니다
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <Link href="/ranking" className="text-sm text-ink-dim hover:text-neon-blue">
        ← 랭킹으로
      </Link>

      <AreaState
        isPending={authLoading || isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => void refetch()}
        skeleton={<PageSkeleton />}
      >
        {data && (
          <>
            <header className="glass flex flex-wrap items-baseline gap-x-3 gap-y-2 rounded-3xl p-5">
              <h1 className="text-lg font-semibold text-ink">{data.nickname}</h1>
              {/* 순위 0은 "아직 순위표에 없다"는 뜻이다 — 1위로 착각시키지 않는다 */}
              <span className="num text-sm text-ink-dim">
                {data.rank > 0 ? `${data.rank}위` : "순위 집계 중"}
              </span>
              <div className="ml-auto">
                <RivalButton
                  row={{ userId: data.userId, isRival: data.isRival, isMe: data.isMe }}
                />
              </div>

              <dl className="mt-2 flex w-full flex-wrap gap-x-6 gap-y-1 text-sm">
                <div className="flex items-baseline gap-2">
                  <dt className="text-ink-faint">총 평가자산</dt>
                  <dd className="num text-ink">{formatKrw(data.totalAssetKrw)}</dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="text-ink-faint">수익률</dt>
                  <dd className={`num ${tone(data.returnPct)}`}>{formatSignedPct(data.returnPct)}</dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="text-ink-faint">확인율</dt>
                  {/* 주문 0건은 0%가 아니다 — 확인 없이 산 사람과 구분해야 한다 */}
                  <dd className="num text-ink-dim">
                    {data.checkRatePct === null ? "—" : formatPct(data.checkRatePct)}
                  </dd>
                </div>
              </dl>
            </header>

            <HoldingsList holdings={data.holdings} cashRatioPct={data.cashRatioPct} />

            {data.scorecard && <Scorecard scorecard={data.scorecard} />}

            {data.isMe && (
              <MyOrdersList
                orders={myOrders.orders}
                hasMore={myOrders.hasNextPage}
                onMore={() => void myOrders.fetchNextPage()}
                isLoadingMore={myOrders.isFetchingNextPage}
              />
            )}

            <CutInLayer cutInKey={data.cutIn?.key ?? null} />
          </>
        )}
      </AreaState>

      <RankingDisclaimer />
    </section>
  );
}

/** 없는 사용자는 재시도 버튼이 아니라 이 문구를 받아야 한다(`retryable: false`). */
function notFound(error: unknown): boolean {
  return error instanceof ApiError && error.code === "NOT_FOUND";
}

function tone(returnPct: number): string {
  const shown = roundedPct(returnPct);
  if (shown === 0) return "text-ink-dim";
  return shown < 0 ? "text-neon-pink" : "text-neon-emerald";
}

/** 화면 모양을 닮은 스켈레톤 — 그럴듯한 값을 먼저 그리지 않는다(AGENTS.md §3). */
function PageSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">포트폴리오를 불러오는 중</span>
      <Skeleton className="h-28 w-full rounded-3xl" />
      <Skeleton className="h-56 w-full rounded-3xl" />
    </div>
  );
}
