"use client";

import type { components } from "@/api/schema";
import { RetryCard } from "@/components/shell/RetryCard";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { AssetRatio } from "@/components/ui/Meter";
import { DataRow } from "@/components/ui/Row";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { formatKrw, formatSignedKrw, formatSignedPct, formatUsd } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { useAuth, useWallet } from "@/lib/session";
import { signTone } from "@/lib/tone";

type Position = components["schemas"]["Position"];

/**
 * 지갑 화면(T057, FR-012·013, `screens.md S10`).
 *
 * <p>숫자는 전부 `GET /api/wallet` 하나에서 온다 — 헤더 총 평가자산과 같은 응답이라
 * 두 곳이 다른 값을 보일 수 없다(001 `useWallet`, R-05). 프론트는 더하지도 나누지도 않는다(헌법 III).
 *
 * <p><b>환율 효과를 별도 행으로 노출한다</b>(S10) — "얼마 벌었나"와 "그중 환율이 얼마인가"는
 * 다른 질문이고, 미국 종목을 든 사용자에게는 후자가 더 자주 답이다.
 * 총 손익 = 주가 효과 + 환율 효과는 서버가 맞춰 준다(003 FR-013, 잔차 규칙).
 */
export function WalletCard() {
  const { authenticated, isLoading: authLoading } = useAuth();
  const { wallet, error, isLoading, refresh } = useWallet(authenticated);

  if (!authLoading && !authenticated) {
    return (
      <Surface as="section" radius="lg" pad="xl" className="mx-auto max-w-2xl">
        <EmptyState message="로그인하면 내 지갑을 볼 수 있어요." />
      </Surface>
    );
  }

  if (error) {
    return <RetryCard className="mx-auto max-w-2xl" onRetry={() => void refresh()} />;
  }

  // 스켈레톤은 `animate-pulse` + `bg-line-faint/30`(AGENTS.md §3). 그럴듯한 값을 먼저 그리지 않는다 —
  // 도착 전 가짜 금액은 진짜 데이터로 소리 없이 갈아끼워진다.
  if (isLoading || authLoading || !wallet) {
    return (
      <Surface as="section" aria-busy="true" radius="lg" pad="xl" className="mx-auto flex max-w-2xl flex-col gap-4">
        <span className="sr-only">지갑을 불러오는 중</span>
        <Skeleton className="h-7 w-24" />
        <Skeleton radius="lg" className="h-28" />
        <Skeleton radius="lg" className="h-20" />
      </Surface>
    );
  }

  return (
    <Surface as="section" radius="lg" pad="xl" className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="font-display text-2xl font-bold">내 지갑</h1>

      <div className="grid gap-4 sm:grid-cols-2">
        {/* 총 평가자산 — 화면에서 가장 큰 숫자(헌법 II) */}
        <div className="flex flex-col gap-1 rounded-2xl bg-void-2 p-5">
          <p className="text-xs text-ink-faint">총 평가자산</p>
          <p className="num font-display text-3xl font-bold text-ink">
            {formatKrw(wallet.totalAssetKrw)}
          </p>
          <p className={`num text-sm font-semibold ${signTone(wallet.pnlKrw)}`}>
            {formatSignedPct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
          </p>
          <p className="num text-xs text-ink-faint">
            └ 환율 효과 <span className={signTone(wallet.fxEffectKrw)}>
              {formatSignedKrw(wallet.fxEffectKrw)}
            </span>
          </p>
          {wallet.fx?.stale && <StaleFxBadge />}
        </div>

        {/* 자산 비율 — 현금/주식. 비율도 서버 값이다 */}
        <div className="flex flex-col gap-2 rounded-2xl bg-void-2 p-5">
          <p className="text-xs text-ink-faint">자산 비율</p>
          <AssetRatio cashRatioPct={wallet.cashRatioPct} size="md" textClass="text-sm" />
          <p className="num mt-1 text-xs text-ink-faint">
            현금 {formatKrw(wallet.cashKrw)} · 주식 {formatKrw(wallet.stockKrw)}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-ink-dim">보유 종목</h2>
        {wallet.positions.length === 0 ? (
          <EmptyState
            message="아직 보유한 종목이 없습니다."
            className="rounded-2xl bg-void-2 p-5"
          />
        ) : (
          <ul className="flex flex-col">
            {wallet.positions.map((position) => (
              <PositionRow key={position.company.id} position={position} />
            ))}
          </ul>
        )}
      </div>
    </Surface>
  );
}

/**
 * 미국 종목만 달러를 덧붙인다 — 국내는 원화 한 줄이다(`screens.md` S10).
 *
 * <p>여기서는 `DualCurrency`(AGENTS.md §5)를 쓰지 않는다. 그 컴포넌트는 **같은 금액**을 두 통화로
 * 적는 자리(주문 패널 예상 금액)의 것이고, 이 행의 `$412.30`은 평가액이 아니라 **현재가**다.
 * 두 숫자가 같은 것의 두 표기인 양 붙으면 사용자는 `₩1,608,588 = $412.30`으로 읽는다.
 * 그래서 화면에도 `현재가` 라벨을 붙인다(스크린리더에는 항상, 눈으로는 값 앞에).
 */
function PositionRow({ position }: { position: Position }) {
  const us = position.company.currency === "USD";
  return (
    <DataRow>
      <span className="font-semibold text-ink">{position.company.name}</span>
      <Badge tone="outline" shape="rounded">
        {industryLabel(position.company.industry)}
      </Badge>
      <span className="num text-sm text-ink-dim">{position.qty}주</span>
      <span className="num ml-auto text-sm text-ink">{formatKrw(position.valueKrw)}</span>
      <span className={`num w-20 text-right text-sm ${signTone(position.pnlKrw)}`}>
        {formatSignedPct(position.pnlPct)}
      </span>
      {us && (
        <span className="num w-full text-right text-xs text-ink-faint">
          현재가 {formatUsd(position.priceLocal)}
        </span>
      )}
    </DataRow>
  );
}
