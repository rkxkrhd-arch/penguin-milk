"use client";

import { RetryCard } from "@/components/shell/RetryCard";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { BackLink } from "@/components/ui/BackLink";
import { HoldingsSection } from "@/components/shell/HoldingsSection";
import { EmptyState } from "@/components/ui/EmptyState";
import { AssetMix } from "@/components/ui/Meter";
import { Skeleton } from "@/components/ui/Skeleton";
import { Stat } from "@/components/ui/Stat";
import { Surface } from "@/components/ui/Surface";
import { formatHhmm, formatKrw, formatSignedKrw, formatSignedPct } from "@/lib/format";
import { useAuth, useWallet } from "@/lib/session";
import { signTone } from "@/lib/tone";

/**
 * 지갑 화면(T057, FR-012·013, `screens.md S10`).
 *
 * <p>숫자는 전부 `GET /api/wallet` 하나에서 온다 — 헤더 총 평가자산과 같은 응답이라
 * 두 곳이 다른 값을 보일 수 없다(001 `useWallet`, R-05). 프론트는 더하지도 나누지도 않는다(헌법 III).
 *
 * <p><b>환율 효과를 별도 행으로 노출한다</b>(S10) — "얼마 벌었나"와 "그중 환율이 얼마인가"는
 * 다른 질문이고, 미국 종목을 든 사용자에게는 후자가 더 자주 답이다.
 * 총 손익 = 주가 효과 + 환율 효과는 서버가 맞춰 준다(003 FR-013, 잔차 규칙).
 *
 * <h2>⚠️ 화면 골격은 S9 포트폴리오의 것이다 — `screens.md S10`과 어긋난다</h2>
 * S10은 <b>`glass max-w-2xl rounded-3xl p-8` 센터 카드 하나</b>에 총 평가자산·자산 비율 두 상자를
 * 나란히 넣고 그 아래 보유 종목을 두라고 적혀 있다. 여기서는 그 대신 S9와 같은
 * <b>헤더 `Surface` + 지표 `<dl>` + `SectionCard` 섹션들</b>로 짰다.
 *
 * <p>근거는 <b>같은 것이 두 화면에서 다르게 보였다</b>는 것이다. 랭킹에서 남의 포트폴리오로
 * 들어가면 S9 골격이고, 프로필 메뉴에서 내 지갑으로 들어오면 S10 골격이라, <b>같은 사람의 같은
 * 보유 목록</b>이 이동 경로에 따라 다른 화면으로 나왔다. `HoldingsList`의 주석이 *"같은 사람의
 * 같은 보유가 두 화면에서 다른 모양이면 어느 쪽이 맞는지 사용자가 판단해야 한다"*고 적어 둔
 * 것과 같은 문제이고, 그 주석은 행 하나만 맞춰 두었을 뿐 화면 골격은 갈린 채였다.
 *
 * <p>S10이 요구한 <b>내용</b>은 하나도 빼지 않았다 — 총 평가자산 · 손익 · 환율 효과 별도 행 ·
 * 자산 비율 · 보유 종목(수량·현재가)이 그대로 있고, 지갑에만 있는 것(수량·달러 현재가·현금
 * 금액)도 그대로다. 바뀐 것은 그것을 담는 상자다.
 *
 * <p><b>스펙을 고쳐야 한다</b>(AGENTS.md — 조용히 다르게 짜지 않는다). `screens.md S10`의
 * 첫 줄(`glass max-w-2xl rounded-3xl p-8` 센터 카드)과 두 상자 ASCII를 S9와 같은 골격으로
 * 옮기거나, 두 화면을 굳이 다르게 두는 근거를 그 자리에 적어야 한다. 고치기 전까지는 이
 * 주석이 그 어긋남의 유일한 기록이다.
 */
export function WalletCard() {
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      {/*
        나가는 길은 **조회 결과 밖**에 있다 — S9와 같은 자리다. 안쪽에 두면 조회 중·실패·
        비로그인 화면에서 링크가 사라지는데, 나갈 길이 가장 필요한 것이 그 세 경우다.

        **여기는 `history`다** — 지갑은 계정 메뉴로 어느 화면에서나 열린다. 랭킹을 보다 열었으면
        랭킹으로, 종목 상세에서 열었으면 그 종목으로 돌아가야 한다. 앞 기록이 없을 때(주소로 직접
        열었거나 새 탭)만 `/news`로 간다 — 지갑 요약 카드가 있는 화면이고 `RequireAuth`가
        되돌리는 곳도 거기다. **`/`가 아니다**(010 FR-013) — 그 자리는 이제 서비스 소개 화면이고,
        앱 안에서 지갑을 열었던 사람을 소개 화면으로 보내면 하던 일에서 튕겨 나간다.
      */}
      <BackLink href="/news" history>
        뒤로
      </BackLink>
      <WalletBody />
    </section>
  );
}

function WalletBody() {
  const { authenticated, isLoading: authLoading } = useAuth();
  const { wallet, error, isLoading, refresh } = useWallet(authenticated);

  if (!authLoading && !authenticated) {
    return (
      <Surface as="section" radius="lg" pad="xl">
        <EmptyState message="로그인하면 내 지갑을 볼 수 있어요." />
      </Surface>
    );
  }

  if (error) {
    return <RetryCard onRetry={() => void refresh()} />;
  }

  // 스켈레톤은 `animate-pulse` + `bg-line-faint/30`(AGENTS.md §3). 그럴듯한 값을 먼저 그리지 않는다 —
  // 도착 전 가짜 금액은 진짜 데이터로 소리 없이 갈아끼워진다. 모양은 S9의 `PageSkeleton`과 같다.
  if (isLoading || authLoading || !wallet) {
    return (
      <div aria-busy="true" className="flex flex-col gap-5">
        <span className="sr-only">지갑을 불러오는 중</span>
        <Skeleton className="h-96 w-full rounded-3xl" />
      </div>
    );
  }

  return (
    <>
      {/*
        **카드 한 장이다** — 사용자 정보 · 자산 구성 · 보유 종목이 한 표면에 있다
        (2026-09-08 사용자 결정). 셋은 "지금 내 지갑이 어떤가"라는 한 질문의 세 단계라 표면을
        나눌 이유가 없었고, 카드 경계가 셋이면 그 사이 여백이 화면 높이를 먹는다. 구획은
        표면이 아니라 **구분선**이 나눈다(005 FR-027 — 카드 안에 카드를 두지 않는다).
        S9 포트폴리오와 같은 구성이다.
      */}
      <Surface
        as="section"
        radius="lg"
        pad="md"
        className="flex flex-wrap items-baseline gap-x-3 gap-y-2"
      >
        <h1 className="text-lg font-semibold text-ink">내 지갑</h1>
        {/* 서버가 준 평가 시각을 그대로 쓴다 — 지금 시각을 쓰면 스트림이 멈춰도 방금 갱신된 것처럼 보인다. */}
        <span className="num text-sm text-ink-dim">갱신 {formatHhmm(wallet.asOf)}</span>
        {wallet.fx?.stale && (
          <span className="ml-auto">
            <StaleFxBadge />
          </span>
        )}

        <dl className="mt-2 flex w-full flex-wrap gap-x-6 gap-y-1 text-sm">
          <Stat label="총 평가자산" layout="inline">
            <span className="num text-ink">{formatKrw(wallet.totalAssetKrw)}</span>
          </Stat>
          <Stat label="손익" layout="inline">
            <span className={`num ${signTone(wallet.pnlKrw)}`}>
              {formatSignedPct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
            </span>
          </Stat>
          {/*
            라벨이 `손익 중`으로 시작하는 것이 이 줄의 전부다. S1 요약 카드는 손익 아래에
            `└ 환율 효과`로 매달아 종속을 그림으로 말하는데, 지표가 한 줄에 나란히 서는 이
            헤더에서 그 갈고리는 왼쪽 끝의 총 평가자산을 가리키게 된다. 말로 적으면 자리가
            바뀌어도 뜻이 흐트러지지 않는다 — 환율 효과는 손익에 <b>더해지는 것이 아니라
            그 안에 든 것</b>이다.
          */}
          <Stat label="손익 중 환율 효과" layout="inline">
            <span className={`num ${signTone(wallet.fxEffectKrw)}`}>
              {formatSignedKrw(wallet.fxEffectKrw)}
            </span>
          </Stat>
        </dl>

        {/*
          자산 구성 — S9 포트폴리오와 **같은 컴포넌트**다. 금액 한 줄만 여기 더 붙는다:
          내 지갑이라 현금 금액을 보여 줘도 되고(FR-015는 타인 열람에 한한 규칙이다), 비율만으로는
          "그래서 얼마인가"에 답하지 못한다.
        */}
        <div className="mt-3 w-full">
          <AssetMix
            cashRatioPct={wallet.cashRatioPct}
            cashKrw={wallet.cashKrw}
            holdings={wallet.positions}
          />
          <p className="num mt-2 text-xs text-ink-faint">
            현금 {formatKrw(wallet.cashKrw)} · 주식 {formatKrw(wallet.stockKrw)}
          </p>
        </div>

        {/* 요약과 목록 사이의 경계 — 선 하나다. 표면을 하나 더 얹지 않는다. */}
        <div className="mt-4 w-full border-t border-line-faint/30 pt-4">
          {/*
            **수량과 달러 현재가는 지갑에만 있다** — 본인 지갑이라 감출 이유가 없다.
            004 FR-015가 수량을 빼는 것은 타인 열람에 한한 규칙이다(헌법 VII).
          */}
          <HoldingsSection
            rows={wallet.positions.map((position) => ({
              companyId: position.company.id,
              name: position.company.name,
              industry: position.company.industry,
              weightPct: position.weightPct,
              valueKrw: position.valueKrw,
              returnPct: position.pnlPct,
              qty: position.qty,
              priceUsd: position.company.currency === "USD" ? position.priceLocal : undefined,
            }))}
          />
        </div>
      </Surface>
    </>
  );
}
