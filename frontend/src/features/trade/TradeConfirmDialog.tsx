"use client";

import type { ApiError } from "@/api/client";
import type { components } from "@/api/schema";
import { StaleFxBadge } from "@/components/shell/StaleFxBadge";
import { DialogShell } from "@/components/shell/DialogShell";
import { Button } from "@/components/ui/Button";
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
 * <p><b>금액은 창을 열어 둔 동안 시세를 따라 움직인다</b>(`useOrderPreview`, 5초).
 * 다섯 줄이 한 견적에서 나오므로 가격이 바뀌면 수수료·세금·총액도 같이 바뀐다 —
 * 화면 안에서 서로 다른 시각의 숫자가 섞이지 않는다.
 * 값이 스스로 움직이는 자리라 숫자 묶음을 `aria-live`로 감싼다: 눈으로 보는 사람에게 일어나는 일이
 * 스크린리더에도 일어나야 한다(AGENTS.md §6).
 *
 * <p>`취소`·바깥 클릭·ESC는 아무것도 바꾸지 않는다(SC-010).
 *
 * <p><b>세션 주문은 같은 창에 주차 표기만 더한다</b>(009 FR-034 · S63). `weekLabel`이 오면 시세
 * 갱신 안내 자리에 그 말이 선다 — 세션의 체결가는 그 주차 종가라 시간이 흘러도 바뀌지 않으므로
 * "5초마다 시세를 다시 받습니다"가 거짓이 되기 때문이다. 없으면 1차와 한 글자도 다르지 않다.
 */
export function TradeConfirmDialog({
  preview,
  pending,
  error,
  refreshFailed = false,
  weekLabel,
  onCancel,
  onConfirm,
}: {
  preview: OrderPreview;
  pending: boolean;
  error: ApiError | null;
  refreshFailed?: boolean;
  /** `3주차 · 2020-03-13 체결` — 세션 주문만 넘긴다(009 FR-034). */
  weekLabel?: string;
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
          <Button variant="outline" onClick={onCancel} disabled={pending} className="flex-1">
            취소
          </Button>
          <Button
            variant={sell ? "danger" : "primary"}
            onClick={onConfirm}
            disabled={pending}
            className="flex-1"
          >
            {pending ? "처리 중…" : sell ? "매도 확정" : "매수 확정"}
          </Button>
        </>
      }
    >
      {/*
       * 가격과 비용 다섯 줄은 같은 견적에서 나온 한 덩어리다. 갱신도 함께 일어나므로
       * 라이브 영역도 하나로 묶는다 — 줄마다 나누면 스크린리더가 같은 갱신을 여러 번 읽는다.
       */}
      <div aria-live="polite" className="flex flex-col gap-4">
        <p className="text-sm text-ink-dim">
          <span className="font-semibold text-ink">{preview.company.name}</span>{" "}
          <span className="num">
            {preview.qty}주 × {price(preview.priceLocal, currency)}
          </span>
        </p>

        <FeeBreakdown costs={preview} side={preview.side} currency={currency} />
      </div>

      {/*
       * 값이 저절로 움직이는 화면에서는 **왜 움직이는지**를 적어야 한다. 안 적으면 사용자는
       * 자기가 뭘 잘못 눌렀다고 읽는다. 갱신에 실패했을 때도 조용히 옛 값을 세워 두지 않는다 —
       * 다만 금액이 살아 있으므로 실패를 카드째 에러로 바꾸지는 않는다(FR-029).
       */}
      {/*
       * 마감 중이면 **이 값이 실시간이 아님을 말한다**(003 FR-004 · SC-013). 패널에만 적고 여기서
       * 빠뜨리면 확정 직전 화면에서 그 사실이 사라진다 — 사용자가 마지막으로 보는 곳이 이 창이다.
       * 세션(`weekLabel`)은 이미 주차로 같은 말을 하고 있으므로 겹쳐 적지 않는다.
       *
       * ⚠️ **"종가"라고 쓰지 않는다.** 국내장은 16:00~18:00에 시간외단일가가 돌아서 마감 뒤에도
       * 값이 움직인다 — 2026-09-17 실측으로 15:31에 252,500이던 값이 16:42에 254,000이 됐고 그
       * 가격에 체결됐다. 그 구간에 "종가"라고 적으면 화면이 말과 다른 값으로 체결한다.
       * 정규장 종가가 아니라 **마지막으로 거래된 가격**이 맞는 이름이고, 15:30~16:00처럼 거래가
       * 없는 구간에서는 그것이 곧 정규장 종가라 어느 시각에도 틀리지 않는다.
       */}
      <p className="text-xs text-ink-faint">
        {weekLabel !== undefined
          ? `${weekLabel} · 체결가는 그 주차 종가입니다`
          : preview.priceBasis === "close"
            ? "장 마감 · 체결가는 마지막으로 거래된 가격입니다 · 확정하면 바로 체결됩니다"
            : refreshFailed
              ? "시세를 갱신하지 못했습니다 · 위 금액은 마지막으로 받은 값입니다"
              : "창을 열어 두면 5초마다 시세를 다시 받습니다 · 체결가는 확정 시점 시세로 정해집니다"}
      </p>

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
            <span className="num">{won(capitalGains.gainKrw)}</span>
          </div>
          <div className="mt-1 flex items-baseline justify-between text-sm text-ink-dim">
            <span>양도소득세 (22%)</span>
            <span className="num">
              {capitalGains.taxKrw === null ? "해당 없음 (손실 매도)" : won(capitalGains.taxKrw)}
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
