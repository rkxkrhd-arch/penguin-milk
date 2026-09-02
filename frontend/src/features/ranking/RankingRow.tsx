"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { RankingRow as Row } from "@/api/ranking";
import { formatKrw, formatPct, formatSignedPct, roundedPct } from "@/lib/format";

/** 확인율이 이 값 미만이면 흐리게 (FR-003). 정렬에는 영향이 없다 — 표시 규칙일 뿐이다. */
const FAINT_CHECK_RATE_PCT = 30;

/**
 * 랭킹 표 한 줄 (FR-003, `spec/screens.md S8`).
 *
 * <p><b>확인율 30% 미만을 흐리게 하는 것이 이 화면의 요점이다.</b> 수익률만으로 줄을 세우면
 * 몰빵과 단기 도박이 이긴다 — 확인율을 나란히 두면 "확인 안 하고 번 사람"이 그대로 드러난다
 * (`spec/plan.md §8-2`). 그래도 <b>정렬은 자산 기준 그대로</b>다(SC-004).
 *
 * <p>확인율 `null`은 주문 0건이다. `0%`로 쓰면 "아무것도 확인하지 않았다"로 읽혀 실제로 그런
 * 사람과 구분되지 않으므로 `—`를 쓴다.
 */
export function RankingRow({ row, rivalSlot }: { row: Row; rivalSlot?: ReactNode }) {
  const pct = row.checkRatePct;
  const faint = pct !== null && roundedPct(pct) < FAINT_CHECK_RATE_PCT;

  return (
    <tr
      aria-current={row.isMe ? "true" : undefined}
      data-testid={row.isMe ? "ranking-row-me" : "ranking-row"}
      className={row.isMe ? "border-l-2 border-neon-blue bg-neon-blue/10" : undefined}
    >
      <td className={"num px-3 py-2 " + rankTone(row.rank)}>{row.rank}</td>
      <td className="px-3 py-2">
        {row.isMe ? (
          <span className="font-semibold text-ink">{row.nickname}</span>
        ) : (
          <Link href={`/portfolio/${row.userId}`} className="text-ink hover:text-neon-blue">
            {row.nickname}
          </Link>
        )}
      </td>
      <td className="num px-3 py-2 text-right text-ink">{formatKrw(row.totalAssetKrw)}</td>
      <td className={"num px-3 py-2 text-right " + pnlTone(row.returnPct)}>
        {formatSignedPct(row.returnPct)}
      </td>
      <td className={"num px-3 py-2 text-right " + (faint ? "text-ink-faint" : "text-ink-dim")}>
        {pct === null ? "—" : formatPct(pct)}
      </td>
      <td className="px-3 py-2 text-right">{rivalSlot}</td>
    </tr>
  );
}

/** 1~3위는 accent (`spec/screens.md S8`). 그 아래는 평범한 숫자다. */
function rankTone(rank: number): string {
  return rank <= 3 ? "font-display text-xl font-bold text-neon-blue" : "text-ink-dim";
}

/**
 * 손익 색 — 이익 emerald · 손실 pink · 본전은 중립.
 * **반올림한 값으로 판정한다**: 원본으로 색을 정하면 `-0.004`가 `0.00%`라고 쓰인 채 분홍이 된다.
 */
function pnlTone(returnPct: number): string {
  const shown = roundedPct(returnPct);
  if (shown === 0) return "text-ink-dim";
  return shown < 0 ? "text-neon-pink" : "text-neon-emerald";
}
