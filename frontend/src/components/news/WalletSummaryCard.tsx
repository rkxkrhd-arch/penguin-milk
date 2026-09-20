import Link from "next/link";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { formatHhmm, formatKrw, formatSignedKrw, formatSignedPct } from "@/lib/format";
import type { Wallet } from "@/lib/session";
import { AssetMix } from "@/components/ui/Meter";
import { signTone } from "@/lib/tone";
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

export function WalletSummaryCard({ wallet }: { wallet: Wallet }) {
  return (
    <InsightCard>
      {/* 힌트는 "언제 것"인지 한 토막이다 — 다른 카드의 `오늘`·`최근 7일`과 같은 자리다. */}
      <InsightCardHeader title="내 지갑" hint={formatHhmm(wallet.asOf)} />

      <Link
        href="/portfolio/me"
        className="flex flex-col gap-0.5 rounded-lg px-1 py-1 transition-colors hover:bg-void-2"
      >
        {/* 라벨이 눈에 보이는 텍스트라 링크 이름에 그대로 들어간다 — 따로 `sr-only`를 두지 않는다. */}
        <span className="text-xs text-ink-dim">총 평가자산</span>
        <span className="num font-display text-2xl font-bold text-ink">
          {formatKrw(wallet.totalAssetKrw)}
        </span>
        <span className={`num text-sm font-semibold ${signTone(wallet.pnlKrw)}`}>
          {formatSignedPct(wallet.pnlPct)} ({formatSignedKrw(wallet.pnlKrw)})
        </span>
        <span className="num text-xs text-ink-dim">
          └ 환율 효과{" "}
          <span className={signTone(wallet.fxEffectKrw)}>{formatSignedKrw(wallet.fxEffectKrw)}</span>
        </span>
      </Link>

      {/*
        자산 구성 — **S9·S10과 같은 막대**다(2026-09-08). 전에는 현금/주식 두 조각만 그렸는데,
        같은 응답으로 같은 것을 말하는 자리가 세 화면에서 두 모양이었다(001 FR-023 · NF-01은
        값이 같기를 요구하는데, 모양이 다르면 사용자는 다른 것으로 읽는다).

        **카드 안에 카드를 두지 않는다**(005 FR-027) — `bg-void-2` 상자로 감싸지 않고 막대와
        범례만 둔다.
      */}
      <div className="px-1">
        <AssetMix
          cashRatioPct={wallet.cashRatioPct}
          cashKrw={wallet.cashKrw}
          holdings={wallet.positions}
        />
      </div>

      {/* 환율 지연은 색이 아니라 아이콘과 문구로 알린다. 매매도 화면도 막지 않는다(AGENTS.md §3). */}
      {wallet.fx?.stale && <StaleFxBadge />}
    </InsightCard>
  );
}
