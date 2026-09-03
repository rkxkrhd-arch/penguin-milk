"use client";

import type { RankingRow as Row } from "@/api/ranking";
import { useRivalMutation } from "@/lib/ranking";

/**
 * `+ 라이벌` / `✓ 라이벌` (FR-010·011, `spec/screens.md S8`).
 *
 * <p><b>내 행에는 렌더하지 않는다.</b> 자기 자신은 등록할 수 없으므로(서버 `RIVAL_SELF`)
 * 누를 수 있는 버튼을 두고 409로 답하는 대신 아예 없는 쪽이 맞다.
 *
 * <p><b>실패를 toast로 띄우지 않는다.</b> "라이벌은 20명까지 등록할 수 있습니다"는 이 버튼
 * 하나에 대한 답이다 — 화면 구석에서 사라지는 알림보다 버튼 아래 남는 한 줄이 낫고,
 * 표에서 어느 행이 거부됐는지도 그래야 보인다(AGENTS.md §3).
 *
 * <p>문구는 서버 `message`를 그대로 쓴다. 상한 20을 화면에도 적어 두면 상수가 두 곳이 된다.
 *
 * <p><b>행 전체가 아니라 세 필드만 받는다.</b> 랭킹표는 행을 갖고 있지만 포트폴리오 헤더(S9)에는
 * 순위·자산이 다른 모양으로 있다. 버튼이 쓰는 것은 대상 id와 두 불리언뿐이라, 요구를 그만큼으로
 * 좁혀 두 화면이 각자 가진 것으로 부를 수 있게 했다.
 */
export function RivalButton({ row }: { row: Pick<Row, "userId" | "isRival" | "isMe"> }) {
  const mutation = useRivalMutation();

  if (row.isMe) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        aria-pressed={row.isRival}
        disabled={mutation.isPending}
        onClick={() => mutation.mutate({ userId: row.userId, isRival: row.isRival })}
        className={
          "rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 " +
          (row.isRival
            ? "border-neon-blue/60 text-neon-blue hover:bg-neon-blue/10"
            : "border-line-faint text-ink-dim hover:border-neon-blue/60 hover:text-neon-blue")
        }
      >
        {row.isRival ? "✓ 라이벌" : "+ 라이벌"}
      </button>

      {mutation.error && (
        <p role="status" className="text-xs text-neon-pink">
          {mutation.error.message}
        </p>
      )}
    </div>
  );
}
