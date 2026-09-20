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
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { MyOrdersList } from "@/features/ranking/MyOrdersList";
import { RivalButton } from "@/features/ranking/RivalButton";
import { SawTopicsSection } from "@/features/ranking/SawTopicsSection";
import { Scorecard } from "@/features/ranking/Scorecard";
import { CutInLayer } from "@/features/trade/CutInLayer";
import { formatKrw, formatPct, formatSignedKrw, formatSignedPct } from "@/lib/format";
import { pctTone, signTone } from "@/lib/tone";
import { useMyOrders, usePortfolio } from "@/lib/ranking";
import { useAuth, useWallet } from "@/lib/session";

/**
 * S9 포트폴리오 (FR-014~016·028).
 *
 * <h2>지갑이 여기로 들어왔다 (S15P21E103-237)</h2>
 *
 * <p>내 지갑(S10)과 이 화면이 총 평가자산·자산 구성·보유 종목을 각각 보여 주고 있었다.
 * `HoldingsSection`과 `AssetMix`를 이미 함께 쓰고 있어서 실질적인 차이는 세 줄뿐이었다:
 * 수량·평단, 환율 효과, 그리고 남이 볼 수 있는가. 사용자는 "내 돈"을 보려고 어디로 가야
 * 하는지 알 수 없었다.
 *
 * <p><b>그래서 화면은 합치고 계약은 나눠 두었다.</b> 본인 열람일 때만 {@code /api/wallet}을
 * 따로 불러 수량·평단·환율 효과·현금 금액을 덧붙인다. {@code Portfolio} 응답에 수량을 넣지
 * 않은 것이 남에게 평단이 새지 않는 근거다 — 계약에 필드가 없으면 실수로도 못 보낸다.
 * 필드를 더하고 "본인일 때만 채운다"로 바꾸면 그 방어가 조건문 하나에 걸리게 된다.
 *
 * <p><b>랭킹에서 닉네임을 눌러 오는 화면이다.</b> 그래서 타인 열람의 첫 줄이 `← 랭킹으로`다 —
 * 브라우저 뒤로가기에 맡기면 URL로 직접 들어온 사람에게는 나갈 길이 없다. 본인 화면은 계정
 * 메뉴로 어디서나 열리므로 하던 자리로 돌아간다(종전 지갑이 쓰던 `history`).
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
  const { user, nicknameConfirmed, isLoading: authLoading } = useAuth();
  /*
   * **본인 여부를 응답 전에 안다**(FR-028). 서버도 `data.isMe`로 답해 주지만 그것은 조회가
   * 끝나야 오고, 그때까지 기다리면 지갑 조회가 포트폴리오 뒤에 줄을 서서 `auth/me → portfolio
   * → wallet` 3단이 된다. `SideNav`가 레일에서 지갑을 안 부르는 이유로 적어 둔 그 워터폴이다.
   *
   * 주소는 `me`이거나 숫자이고 내 id는 `auth/me`가 이미 줬으므로, 둘을 견주면 렌더 전에 답이
   * 나온다. 나가는 길(`뒤로`/`랭킹으로`)도 그래서 조회 결과 밖에서 정할 수 있다.
   *
   * <b>권한 판정은 여전히 서버가 한다.</b> 이 값은 화면 배치에만 쓰고, 무엇을 보여 줄지는
   * 서버가 보낸 것(`scorecard`·`holdings`)이 정한다.
   */
  const isMine = userId === "me" || (user != null && Number(userId) === user.id);
  const { data, isPending, error, refetch } = usePortfolio(userId, nicknameConfirmed);
  /*
   * 지갑은 **본인일 때만, 그리고 포트폴리오와 나란히** 부른다(FR-028). 수량·평단·환율 효과·현금
   * 금액은 이 응답에만 있고 타인 계약에는 필드 자체가 없다 — 두 계약을 합치지 않은 것이
   * 남에게 평단이 새지 않는 근거다.
   *
   * `nicknameConfirmed`로 켠다. 지갑은 닉네임 확정 순간에 생기므로 `authenticated`만으로는
   * 부족하고, 그 상태로 부르면 403이 하드 내비게이션을 일으킨다(001 FR-007).
   */
  const { wallet, isLoading: walletLoading } = useWallet(nicknameConfirmed && isMine);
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
      {/*
        나가는 길이 본인과 타인에서 다르다. 타인 포트폴리오는 랭킹에서 눌러 오는 화면이라
        `랭킹으로`가 맞지만, 내 화면은 계정 메뉴로 어디서나 열리므로 하던 자리로 돌아가야 한다
        (종전 S10 지갑이 `history`를 쓰던 이유다). `isMine`을 조회 전에 알기 때문에 이 판단을
        **조회 결과 밖**에서 할 수 있다 — 로딩·실패 때 나갈 길이 가장 필요하다.
      */}
      {isMine ? (
        <BackLink href="/news" history>
          뒤로
        </BackLink>
      ) : (
        <BackLink href="/ranking">랭킹으로</BackLink>
      )}

      <AreaState
        // 본인 화면은 지갑까지 와야 수량과 손익이 채워진다. 둘을 나란히 부르므로 기다림이
        // 길어지지 않고, 먼저 온 쪽만 그리면 수량이 뒤늦게 끼어들어 목록이 흔들린다.
        isPending={authLoading || isPending || (isMine && walletLoading)}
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
              {/*
                환율이 낡았다는 경고는 본인 화면에 남긴다(종전 S10 지갑). 편의가 아니라 지금
                보이는 금액이 무엇을 기준으로 했는지의 문제라, 합치면서 떨어뜨리면 안 된다.
              */}
              {wallet?.fx?.stale && <StaleFxBadge />}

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

                {/*
                  손익과 환율 효과는 **본인에게만** 붙는다(종전 S10 지갑의 두 줄). 타인 계약에는
                  이 값이 없다 — 숨기는 것이 아니라 서버가 보내지 않는다.

                  라벨이 `손익 중`으로 시작하는 것이 환율 효과 줄의 전부다. 지표가 한 줄에 나란히
                  서는 이 헤더에서 `└` 갈고리는 왼쪽 끝의 총 평가자산을 가리키게 되므로, 말로
                  적어야 자리가 바뀌어도 뜻이 흐트러지지 않는다. 환율 효과는 손익에 더해지는
                  것이 아니라 **그 안에 든 것**이다.
                */}
                {wallet && (
                  <>
                    <Stat label="손익" layout="inline">
                      <span className={`num ${signTone(wallet.pnlKrw)}`}>
                        {formatSignedPct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
                      </span>
                    </Stat>
                    <Stat label="손익 중 환율 효과" layout="inline">
                      <span className={`num ${signTone(wallet.fxEffectKrw)}`}>
                        {formatSignedKrw(wallet.fxEffectKrw)}
                      </span>
                    </Stat>
                  </>
                )}
              </dl>

              {/*
                자산 구성. **현금 금액 줄은 본인에게만 붙는다** — 계약이 남의 현금 금액을 주지
                않고(FR-015) 비율만 준다. 내 화면에서는 비율만으로 "그래서 얼마인가"에 답하지
                못하므로 종전 S10 지갑이 달아 두었던 줄을 그대로 가져왔다.
              */}
              <div className="mt-3 w-full">
                <AssetMix
                  cashRatioPct={data.cashRatioPct}
                  cashKrw={wallet?.cashKrw}
                  holdings={data.holdings}
                />
                {wallet && (
                  <p className="num mt-2 text-xs text-ink-faint">
                    현금 {formatKrw(wallet.cashKrw)} · 주식 {formatKrw(wallet.stockKrw)}
                  </p>
                )}
              </div>

              {/* 요약과 목록 사이의 경계 — 선 하나다. 표면을 하나 더 얹지 않는다. */}
              <div className="mt-4 w-full border-t border-line-faint/30 pt-4">
                {/*
                  ⚠️ **두 소스를 한 배열에 섞지 않는다.** 본인이면 지갑 응답(수량·달러 현재가
                  있음), 타인이면 포트폴리오 응답(없음)으로 **각각** 만든다.

                  `HoldingsSection`이 `qty`·`priceUsd`를 선택 필드로 받기 때문에, 한 함수에서
                  두 소스를 합치면 남의 행에 수량을 실어도 타입이 통과한다. 지금은 타인 계약에
                  그 필드가 아예 없어서 넘길 수단이 없고, 이 갈래가 그 성질을 지킨다
                  (헌법 VII · FR-015 — 수량과 평가액이 함께 보이면 평단이 역산된다).
                */}
                {wallet ? (
                  <HoldingsSection
                    rows={wallet.positions.map((position) => ({
                      companyId: position.company.id,
                      name: position.company.name,
                      industry: position.company.industry,
                      weightPct: position.weightPct,
                      valueKrw: position.valueKrw,
                      returnPct: position.pnlPct,
                      qty: position.qty,
                      priceUsd:
                        position.company.currency === "USD" ? position.priceLocal : undefined,
                    }))}
                  />
                ) : (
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
                )}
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
