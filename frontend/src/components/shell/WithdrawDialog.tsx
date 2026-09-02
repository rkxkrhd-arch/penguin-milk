"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useWithdraw } from "@/lib/auth";
import { DialogShell } from "./DialogShell";

/** 확인 문구를 그대로 입력받는다 — 실수로 누를 수 없게 만드는 유일한 확실한 장치다. */
const CONFIRM_WORD = "탈퇴";

/**
 * 회원 탈퇴 확인 (T073, FR-009 · US5-3).
 *
 * <p><b>되돌릴 수 없는 것이 이 화면의 전부다.</b> 서버는 계정·지갑·포지션·주문·랭킹 엔트리·
 * 스냅샷과 <b>남이 나를 등록한</b> 라이벌 관계까지 함께 지운다. 복구 경로가 없으므로
 * "정말요?" 한 번으로는 부족하다 — <b>{@link CONFIRM_WORD}를 직접 입력</b>해야 버튼이 열린다.
 *
 * <p>버튼 색으로만 위험을 알리지 않는다(AGENTS.md §6). 무엇이 사라지는지 목록으로 적는다 —
 * "데이터가 삭제됩니다"는 무엇이 사라지는지 알려 주지 않는다.
 */
export function WithdrawDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const withdraw = useWithdraw();
  const confirmed = typed.trim() === CONFIRM_WORD;

  const submit = () => {
    if (!confirmed || withdraw.isPending) return;
    withdraw.mutate(undefined, {
      onSuccess: () => {
        onClose();
        router.replace("/");
      },
    });
  };

  return (
    <DialogShell
      title="회원 탈퇴"
      onDismiss={withdraw.isPending ? undefined : onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={withdraw.isPending}
            className="flex-1 rounded-xl border border-line-faint px-4 py-2.5 text-ink-dim
                       disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!confirmed || withdraw.isPending}
            className="flex-1 rounded-xl bg-neon-pink px-4 py-2.5 font-semibold text-white
                       disabled:opacity-50"
          >
            {withdraw.isPending ? "처리 중…" : "탈퇴하기"}
          </button>
        </>
      }
    >
      <p className="text-sm font-semibold text-neon-pink">되돌릴 수 없습니다.</p>

      <ul className="flex flex-col gap-1 text-sm text-ink-dim">
        <li>· 계정과 닉네임</li>
        <li>· 지갑·보유 종목·주문 내역</li>
        <li>· 랭킹 기록과 누적 성적표</li>
        <li>· 다른 사람이 나를 등록한 라이벌 관계</li>
      </ul>

      <label htmlFor="withdraw-confirm" className="text-sm text-ink-dim">
        계속하려면 <b className="text-ink">{CONFIRM_WORD}</b>을 입력해 주세요
      </label>
      <input
        id="withdraw-confirm"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
        className="rounded-xl border border-line-faint bg-void-2 px-3 py-2.5 text-ink
                   outline-none focus:border-neon-pink"
      />

      {withdraw.error && (
        <p role="status" className="text-xs text-neon-pink">
          탈퇴하지 못했어요 · 잠시 후 다시 시도해 주세요
        </p>
      )}
    </DialogShell>
  );
}
