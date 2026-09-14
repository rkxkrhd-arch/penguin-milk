"use client";

import { useParams } from "next/navigation";
import { ApiError } from "@/api/client";
import { AreaState } from "@/components/shell/AreaState";
import { HoldingsSection } from "@/components/shell/HoldingsSection";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { AssetMix } from "@/components/ui/Meter";
import { Skeleton } from "@/components/ui/Skeleton";
import { Stat } from "@/components/ui/Stat";
import { Surface } from "@/components/ui/Surface";
import { RankingDisclaimer } from "@/components/shell/RankingDisclaimer";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { MyOrdersList } from "@/features/ranking/MyOrdersList";
import { RivalButton } from "@/features/ranking/RivalButton";
import { SawTopicsSection } from "@/features/ranking/SawTopicsSection";
import { Scorecard } from "@/features/ranking/Scorecard";
import { CutInLayer } from "@/features/trade/CutInLayer";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { pctTone } from "@/lib/tone";
import { useMyOrders, usePortfolio } from "@/lib/ranking";
import { useAuth } from "@/lib/session";

/**
 * S9 포트폴리오 (FR-014~016).
 *
 * <p><b>랭킹에서 닉네임을 눌러 오는 화면이다.</b> 그래서 첫 줄이 `← 랭킹으로`다 — 브라우저
 * 뒤로가기에 맡기면 URL로 직접 들어온 사람에게는 나갈 길이 없다. 그 판단은 이제
 * {@link BackLink}가 들고 있고 S10 지갑도 같은 것을 쓴다 — 나가는 길의 모양이 화면마다
 * 갈리지 않게.
 *
 * <p>`userId`는 숫자이거나 `me`다. 별칭은 서버가 풀고(계약 `UserIdOrMe`) 훅이 캐시 키만
 * 내 id로 통일한다 — 같은 사람을 두 키로 캐시하면 한쪽이 낡는다.
 *
 * <p><b>본인 섹션은 서버가 보내 줄 때만 그린다.</b> 성적표와 주문 목록은 타인 열람에서 응답에
 * 아예 없다(`scorecard: null`) — 화면에서 숨기는 것이 아니라 그릴 것이 없다.
 *
 * <p>컷인은 `CutInLayer`가 받는다. 조건 판정은 서버가 하고 "하루 1회"는 그 안의
 * `useCutInOnce`가 `localStorage`로 기억한다(R-10) — 003 체결 다이얼로그와 같은 층이다.
 *
 * <p>가드는 `RequireAuth`가 한다(001 T067) — `/ranking`과 같은 규칙이다.
 */
export default function PortfolioPage() {
  return (
    <RequireAuth>
      <Portfolio />
    </RequireAuth>
  );
}

function Portfolio() {
  const params = useParams<{ userId: string }>();
  const userId = params.userId;
  const { nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { data, isPending, error, refetch } = usePortfolio(userId, nicknameConfirmed);
  // 주문 목록은 본인 열람에서만 부른다 — 타인 화면에서 부르면 내 주문이 남의 화면에 붙는다.
  const myOrders = useMyOrders(nicknameConfirmed && data?.isMe === true);

  // 없는 사용자에게 `다시 시도`를 내밀지 않는다 — 몇 번 눌러도 없다(`retryable: false`).
  if (notFound(error)) {
    return (
      <section className="mx-auto flex max-w-2xl flex-col gap-4">
        <BackLink href="/ranking">랭킹으로</BackLink>
        <Surface radius="lg" pad="xl">
          <EmptyState message="찾을 수 없는 사용자입니다" />
        </Surface>
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <BackLink href="/ranking">랭킹으로</BackLink>

      <AreaState
        isPending={authLoading || isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => void refetch()}
        skeleton={<PageSkeleton />}
      >
        {data && (
          <>
            {/*
              **카드 한 장이다** — 사용자 정보 · 자산 구성 · 보유 종목이 한 표면에 있다
              (2026-09-08 사용자 결정). 셋은 "이 사람은 지금 어떤 상태인가"라는 한 질문의
              세 단계라 표면을 나눌 이유가 없었고, 카드 경계가 셋이면 그 사이 여백이 화면
              높이를 먹는다. 구획은 표면이 아니라 **구분선**이 나눈다(005 FR-027 — 카드 안에
              카드를 두지 않는다). S10 지갑과 같은 구성이다.

              본인 열람에서만 붙는 성적표·내 주문은 아래 별개 카드로 남는다 — 누적 기록이라
              "지금 상태"와 다른 질문이고, 주문 목록은 `더 보기`로 자라기까지 한다.

              `as="section"`이다: 목록까지 품었으므로 더는 머리말이 아니다.
            */}
            <Surface as="section" radius="lg" pad="md" className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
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
                <Stat label="총 평가자산" layout="inline">
                  <span className="num text-ink">{formatKrw(data.totalAssetKrw)}</span>
                </Stat>
                <Stat label="수익률" layout="inline">
                  <span className={`num ${pctTone(data.returnPct)}`}>
                    {formatSignedPct(data.returnPct)}
                  </span>
                </Stat>
                {/* 주문 0건은 0%가 아니다 — 확인 없이 산 사람과 구분해야 한다 */}
                <Stat label="확인율" layout="inline">
                  <span className="num text-ink-dim">
                    {data.checkRatePct === null ? "—" : formatPct(data.checkRatePct)}
                  </span>
                </Stat>
              </dl>

              {/*
                자산 구성 — S10 지갑과 **같은 컴포넌트·같은 자리**다. 금액 줄은 여기 없다:
                계약이 남의 현금 **금액**을 주지 않고(FR-015) 비율만 준다.
              */}
              <div className="mt-3 w-full">
                <AssetMix cashRatioPct={data.cashRatioPct} holdings={data.holdings} />
              </div>

              {/* 요약과 목록 사이의 경계 — 선 하나다. 표면을 하나 더 얹지 않는다. */}
              <div className="mt-4 w-full border-t border-line-faint/30 pt-4">
                {/*
                  **수량과 현재가를 넘기지 않는다** — 남의 포트폴리오에서 수량과 평가액이 함께
                  보이면 평단이 역산된다(헌법 VII · FR-015). 서버가 애초에 안 보내므로 계약
                  타입에 필드가 없고, 그래서 실수로 넘길 수도 없다.
                */}
                <HoldingsSection
                  rows={data.holdings.map((holding) => ({
                    companyId: holding.company.id,
                    name: holding.company.name,
                    industry: holding.company.industry,
                    weightPct: holding.weightPct,
                    valueKrw: holding.valueKrw,
                    returnPct: holding.returnPct,
                  }))}
                />
              </div>
              {/*
                주문 전에 연 뉴스 — **타인 열람에도 있다**(FR-027). 확인율 퍼센트가 "몇 개"까지만
                말하므로, 이것이 없으면 남의 포트폴리오에서 그 수의 근거를 볼 방법이 없다.

                본인에게도 숨기지 않는다 — 남들에게 내가 어떻게 보이는지가 같은 자리에 있어야
                한다. 아래 주문 목록(FR-024)과 겹쳐 보이지만 답하는 것이 다르다: 여기는 `무엇을
                읽는 사람인가`, 주문 목록의 펼침은 `이 주문은 무엇을 보고 했나`다.

                **표면을 하나 더 얹지 않는다.** 타인 열람은 카드 한 장이고(2026-09-08 사용자
                결정) 구획은 구분선이 나눈다 — 보유 종목 위의 경계와 같은 방식이다.
              */}
              <div className="mt-4 w-full border-t border-line-faint/30 pt-4">
                <SawTopicsSection topics={data.sawTopics} />
              </div>
            </Surface>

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

/** 화면 모양을 닮은 스켈레톤 — 그럴듯한 값을 먼저 그리지 않는다(AGENTS.md §3). */
function PageSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">포트폴리오를 불러오는 중</span>
      <Skeleton className="h-96 w-full rounded-3xl" />
    </div>
  );
}
