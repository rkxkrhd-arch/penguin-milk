"use client";

import type { components } from "@/api/schema";
import { RetryCard } from "@/components/shell/RetryCard";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { formatKrw, formatSignedKrw } from "@/lib/format";
import { useAuth, useWallet } from "@/lib/session";
import { pct, usd } from "@/features/trade/format";

type Position = components["schemas"]["Position"];
type Industry = components["schemas"]["Industry"];

/**
 * 업종 한글 표기. 002가 스크리너에서 같은 표를 쓰게 되면 그때 `lib`으로 올린다 —
 * 지금 올리면 쓰는 곳이 하나뿐인 공용 모듈이 된다.
 */
const INDUSTRY_LABEL: Record<Industry, string> = {
  semiconductor: "반도체",
  auto: "자동차",
  oil: "석유",
  finance: "금융",
  telecom: "통신",
  renewable: "재생에너지",
};

/** 손익 색 — 이익 emerald · 손실 pink · 본전은 중립(헤더 `assetTone`과 같은 규칙). */
function tone(krw: number): string {
  if (krw === 0) return "text-ink-dim";
  return krw < 0 ? "text-neon-pink" : "text-neon-emerald";
}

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
      <section className="glass mx-auto max-w-2xl rounded-3xl p-8 text-center text-sm text-ink-dim">
        로그인하면 내 지갑을 볼 수 있어요.
      </section>
    );
  }

  if (error) {
    return <RetryCard className="mx-auto max-w-2xl" onRetry={() => void refresh()} />;
  }

  // 스켈레톤은 `animate-pulse` + `bg-line-faint/30`(AGENTS.md §3). 그럴듯한 값을 먼저 그리지 않는다 —
  // 도착 전 가짜 금액은 진짜 데이터로 소리 없이 갈아끼워진다.
  if (isLoading || authLoading || !wallet) {
    return (
      <section aria-busy="true" className="glass mx-auto flex max-w-2xl flex-col gap-4 rounded-3xl p-8">
        <div className="h-7 w-24 animate-pulse rounded bg-line-faint/30" />
        <div className="h-28 animate-pulse rounded-2xl bg-line-faint/30" />
        <div className="h-20 animate-pulse rounded-2xl bg-line-faint/30" />
      </section>
    );
  }

  const stockRatioPct = 100 - wallet.cashRatioPct;

  return (
    <section className="glass mx-auto flex max-w-2xl flex-col gap-6 rounded-3xl p-8">
      <h1 className="font-display text-2xl font-bold">내 지갑</h1>

      <div className="grid gap-4 sm:grid-cols-2">
        {/* 총 평가자산 — 화면에서 가장 큰 숫자(헌법 II) */}
        <div className="flex flex-col gap-1 rounded-2xl bg-void-2 p-5">
          <p className="text-xs text-ink-faint">총 평가자산</p>
          <p className="num font-display text-3xl font-bold text-ink">
            {formatKrw(wallet.totalAssetKrw)}
          </p>
          <p className={`num text-sm font-semibold ${tone(wallet.pnlKrw)}`}>
            {pct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
          </p>
          <p className="num text-xs text-ink-faint">
            └ 환율 효과 <span className={tone(wallet.fxEffectKrw)}>
              {formatSignedKrw(wallet.fxEffectKrw)}
            </span>
          </p>
          {wallet.fx?.stale && <StaleFxBadge />}
        </div>

        {/* 자산 비율 — 현금/주식. 비율도 서버 값이다 */}
        <div className="flex flex-col gap-2 rounded-2xl bg-void-2 p-5">
          <p className="text-xs text-ink-faint">자산 비율</p>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-dim">현금</span>
            <span className="num text-ink">{wallet.cashRatioPct.toFixed(0)}%</span>
          </div>
          <div
            role="img"
            aria-label={`현금 ${wallet.cashRatioPct.toFixed(0)}% · 주식 ${stockRatioPct.toFixed(0)}%`}
            className="h-2 overflow-hidden rounded-full bg-line-faint/30"
          >
            <div
              className="h-full rounded-full bg-neon-blue"
              style={{ width: `${Math.max(0, Math.min(100, wallet.cashRatioPct))}%` }}
            />
          </div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-dim">주식</span>
            <span className="num text-ink">{stockRatioPct.toFixed(0)}%</span>
          </div>
          <p className="num mt-1 text-xs text-ink-faint">
            현금 {formatKrw(wallet.cashKrw)} · 주식 {formatKrw(wallet.stockKrw)}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-ink-dim">보유 종목</h2>
        {wallet.positions.length === 0 ? (
          <p className="rounded-2xl bg-void-2 p-5 text-sm text-ink-faint">
            아직 보유한 종목이 없습니다.
          </p>
        ) : (
          <ul className="flex flex-col">
            {wallet.positions.map((position) => (
              <PositionRow key={position.company.id} position={position} />
            ))}
          </ul>
        )}
      </div>
    </section>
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
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-faint/30 py-3 last:border-0">
      <span className="font-semibold text-ink">{position.company.name}</span>
      <span className="rounded-lg border border-glass-border px-2 py-0.5 text-xs text-ink-faint">
        {INDUSTRY_LABEL[position.company.industry]}
      </span>
      <span className="num text-sm text-ink-dim">{position.qty}주</span>
      <span className="num ml-auto text-sm text-ink">{formatKrw(position.valueKrw)}</span>
      <span className={`num w-20 text-right text-sm ${tone(position.pnlKrw)}`}>
        {pct(position.pnlPct)}
      </span>
      {us && (
        <span className="num w-full text-right text-xs text-ink-faint">
          현재가 {usd(position.priceLocal)}
        </span>
      )}
    </li>
  );
}
