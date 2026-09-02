"use client";

import type { ApiError } from "@/api/client";
import type { components } from "@/api/schema";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { DialogShell } from "@/components/shell/DialogShell";
import { FeeBreakdown } from "./FeeBreakdown";
import { price, rate, won } from "./format";

type OrderPreview = components["schemas"]["OrderPreview"];

/**
 * 체결 전 확인 다이얼로그(T034·T044·T062, FR-022·023·024·026).
 *
 * <ul>
 *   <li>매수: {@link FeeBreakdown} + 시장 기본 정보 3줄(`marketInfo`)</li>
 *   <li>매도: 비용 2줄(위탁수수료 + 증권거래세|SEC) — {@link FeeBreakdown}이 낸다</li>
 *   <li>미국: `적용 환율 N원`, `fx.stale`이면 ⚠ (매매는 막지 않는다, FR-021)</li>
 *   <li>미국 매도: 양도차익·양도소득세 블록 — <b>표시 전용</b>, 총 입금액·현금 어디에도 반영되지 않는다(FR-026)</li>
 * </ul>
 *
 * <p>`취소`·바깥 클릭·ESC는 아무것도 바꾸지 않는다(SC-010).
 */
export function TradeConfirmDialog({
  preview,
  pending,
  error,
  onCancel,
  onConfirm,
}: {
  preview: OrderPreview;
  pending: boolean;
  error: ApiError | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const sell = preview.side === "sell";
  const currency = preview.company.currency;
  const capitalGains = preview.capitalGains;

  return (
    <DialogShell
      title={sell ? "매도 확인" : "매수 확인"}
      onDismiss={pending ? undefined : onCancel}
      footer={
        <>
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="flex-1 rounded-xl border border-glass-border px-4 py-2.5 font-semibold text-ink-dim disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={`flex-1 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${
              sell ? "bg-neon-pink" : "bg-neon-blue"
            }`}
          >
            {pending ? "처리 중…" : sell ? "매도 확정" : "매수 확정"}
          </button>
        </>
      }
    >
      <p className="text-sm text-ink-dim">
        <span className="font-semibold text-ink">{preview.company.name}</span>{" "}
        {preview.qty}주 × {price(preview.priceLocal, currency)}
      </p>

      <FeeBreakdown costs={preview} side={preview.side} currency={currency} />

      {preview.fx && (
        // ⚠ 문구는 001 셸의 배지를 그대로 쓴다 — 헤더·환율 라벨과 같은 경고여야 한다(FR-021)
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-faint">
          <span>적용 환율 {rate(preview.fx.rate)}</span>
          {preview.fx.stale && <StaleFxBadge />}
        </p>
      )}

      {preview.marketInfo.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-xl bg-void-2 p-3 text-xs text-ink-faint">
          {preview.marketInfo.map((line) => (
            <li key={line}>· {line}</li>
          ))}
        </ul>
      )}

      {capitalGains && (
        <section className="rounded-xl bg-void-2 p-3 text-xs text-ink-faint">
          <div className="flex items-baseline justify-between text-sm text-ink-dim">
            <span>양도차익</span>
            <span className="font-mono tabular-nums">{won(capitalGains.gainKrw)}</span>
          </div>
          <div className="mt-1 flex items-baseline justify-between text-sm text-ink-dim">
            <span>양도소득세 (22%)</span>
            <span className="font-mono tabular-nums">
              {capitalGains.taxKrw === null
                ? "해당 없음 (손실 매도)"
                : won(capitalGains.taxKrw)}
            </span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {capitalGains.notes.map((line) => (
              <li key={line}>· {line}</li>
            ))}
          </ul>
        </section>
      )}

      {error && <p className="text-sm text-neon-pink">{error.message}</p>}
    </DialogShell>
  );
}
