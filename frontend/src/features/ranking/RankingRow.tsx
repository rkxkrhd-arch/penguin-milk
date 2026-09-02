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
 *
 * <p><b>모바일에서는 한 행이 2줄이다</b>(`screens.md §8` S8): ① 순위·닉네임·자산
 * ② 수익률·확인율·라이벌. 6열을 390px에 밀어 넣으면 가로 스크롤이 생기고, 표에서 가로
 * 스크롤은 "오른쪽에 무엇이 더 있는지 모르는" 상태를 만든다.
 *
 * <p>같은 마크업으로 두 배치를 만든다 — `tr`을 모바일에서 3열 그리드로 두면 셀 여섯 개가
 * <b>DOM 순서 그대로</b> 2줄에 채워진다. 모바일용 목록을 따로 그리면 같은 데이터를 두 번
 * 쓰게 되고, 한쪽만 고쳐지는 일이 생긴다.
 */
export function RankingRow({ row, rivalSlot }: { row: Row; rivalSlot?: ReactNode }) {
  const pct = row.checkRatePct;
  const faint = pct !== null && roundedPct(pct) < FAINT_CHECK_RATE_PCT;

  return (
    <tr
      aria-current={row.isMe ? "true" : undefined}
      data-testid={row.isMe ? "ranking-row-me" : "ranking-row"}
      className={
        // 모바일 3열 × 2줄 → `sm:` 이상에서 평범한 표 행으로 돌아간다.
        "grid grid-cols-[2.25rem_1fr_auto] items-baseline gap-x-2 border-b border-line-faint/20 " +
        "py-1 sm:table-row sm:border-b-0 sm:py-0 " +
        (row.isMe ? "border-l-2 border-neon-blue bg-neon-blue/10" : "")
      }
    >
      <td className={"num block px-3 py-2 sm:table-cell " + rankTone(row.rank)}>{row.rank}</td>
      <td className="block px-3 py-2 sm:table-cell">
        {row.isMe ? (
          <span className="font-semibold text-ink">{row.nickname}</span>
        ) : (
          <Link href={`/portfolio/${row.userId}`} className="text-ink hover:text-neon-blue">
            {row.nickname}
          </Link>
        )}
      </td>
      <td className="num block px-3 py-2 text-right text-ink sm:table-cell">
        {formatKrw(row.totalAssetKrw)}
      </td>

      {/* ── 모바일 둘째 줄 ── */}
      <td className={"num block px-3 pb-2 text-right sm:table-cell sm:py-2 " + pnlTone(row.returnPct)}>
        {/* 모바일에서는 머리글이 없으므로 무엇의 숫자인지 스크린리더에 알린다 */}
        <span className="sr-only sm:hidden">수익률 </span>
        {formatSignedPct(row.returnPct)}
      </td>
      <td
        className={
          "num block px-3 pb-2 text-right sm:table-cell sm:py-2 " +
          (faint ? "text-ink-faint" : "text-ink-dim")
        }
      >
        <span className="sr-only sm:hidden">확인율 </span>
        {pct === null ? "—" : formatPct(pct)}
      </td>
      <td className="block px-3 pb-2 text-right sm:table-cell sm:py-2">{rivalSlot}</td>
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
