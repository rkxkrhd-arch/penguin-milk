import Link from "next/link";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { formatHhmm, formatKrw, formatSignedKrw, formatSignedPct } from "@/lib/format";
import type { Wallet } from "@/lib/session";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

/**
 * 지갑 요약 카드 (001 FR-011 · US2).
 *
 * <p><b>화면에서 가장 큰 숫자는 여전히 지구본이 아니라 지구본이다.</b> 이 카드의 금액은
 * `text-2xl`로, 지갑 화면(S10)의 `text-3xl`보다 한 단계 작다. 진입 화면의 1급은 지구본이고
 * 이 카드는 그 옆에 서는 보조 표면이다(005 FR-027).
 *
 * <p><b>숫자를 만들지 않는다.</b> 전부 `GET /api/wallet` 하나에서 온다 — 지갑 화면과 같은
 * 응답이라 두 곳이 다른 값을 보일 수 없다(001 FR-023 · NF-01). 화면이 더하거나 나누는 순간
 * 그 보장이 사라진다(헌법 III).
 *
 * <p><b>금액에 `aria-label`을 걸지 않는다.</b> 링크 이름이 통째로 덮여 스크린리더에서 금액이
 * 사라진다. `sr-only`로 "총 평가자산"을 앞에 두고 금액은 본문 텍스트로 남긴다(AGENTS.md §6).
 */

/** 손익 색 — 이익 emerald · 손실 pink · 본전은 중립(`WalletCard`·`SideNav`와 같은 규칙). */
function tone(krw: number): string {
  if (krw === 0) return "text-ink-dim";
  return krw < 0 ? "text-neon-pink" : "text-neon-emerald";
}

export function WalletSummaryCard({ wallet }: { wallet: Wallet }) {
  const stockRatioPct = 100 - wallet.cashRatioPct;

  return (
    <InsightCard>
      {/* 힌트는 "언제 것"인지 한 토막이다 — 다른 카드의 `오늘`·`최근 7일`과 같은 자리다. */}
      <InsightCardHeader title="내 지갑" hint={formatHhmm(wallet.asOf)} />

      <Link
        href="/wallet"
        className="flex flex-col gap-0.5 rounded-lg px-1 py-1 transition-colors hover:bg-void-2"
      >
        {/* 라벨이 눈에 보이는 텍스트라 링크 이름에 그대로 들어간다 — 따로 `sr-only`를 두지 않는다. */}
        <span className="text-xs text-ink-faint">총 평가자산</span>
        <span className="num font-display text-2xl font-bold text-ink">
          {formatKrw(wallet.totalAssetKrw)}
        </span>
        <span className={`num text-sm font-semibold ${tone(wallet.pnlKrw)}`}>
          {formatSignedPct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
        </span>
        <span className="num text-xs text-ink-faint">
          └ 환율 효과{" "}
          <span className={tone(wallet.fxEffectKrw)}>{formatSignedKrw(wallet.fxEffectKrw)}</span>
        </span>
      </Link>

      {/*
        비율 바. **카드 안에 카드를 두지 않는다**(005 FR-027 · 005 FR-027) —
        지갑 화면처럼 `bg-void-2` 상자로 감싸지 않고 선만 긋는다.
      */}
      <div className="flex flex-col gap-1.5 px-1">
        <div className="flex items-baseline justify-between text-xs">
          <span className="text-ink-dim">현금</span>
          <span className="num text-ink">{wallet.cashRatioPct.toFixed(0)}%</span>
        </div>
        <div
          role="img"
          aria-label={`현금 ${wallet.cashRatioPct.toFixed(0)}% · 주식 ${stockRatioPct.toFixed(0)}%`}
          className="h-1.5 overflow-hidden rounded-full bg-line-faint/25"
        >
          <div
            className="h-full rounded-full bg-neon-blue"
            style={{ width: `${Math.max(0, Math.min(100, wallet.cashRatioPct))}%` }}
          />
        </div>
        <div className="flex items-baseline justify-between text-xs">
          <span className="text-ink-dim">주식</span>
          <span className="num text-ink">{stockRatioPct.toFixed(0)}%</span>
        </div>
      </div>

      {/* 환율 지연은 색이 아니라 아이콘과 문구로 알린다. 매매도 화면도 막지 않는다(AGENTS.md §3). */}
      {wallet.fx?.stale && <StaleFxBadge />}
    </InsightCard>
  );
}
