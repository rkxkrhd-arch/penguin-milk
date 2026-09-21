"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { RankingRow as Row } from "@/api/ranking";
import { formatKrw, formatPct, formatSignedPct, roundedPct } from "@/lib/format";
import { pctTone } from "@/lib/tone";
import { portfolioHref } from "@/lib/routes";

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
      // 화면 안내 마지막 단계가 이 줄을 가리킨다(S15P21E103-168). 내 줄에만 붙는다 —
      // 비로그인 방문자에게는 없고, 그때는 표 전체가 대신 강조된다.
      data-tour={row.isMe ? "my-rank" : undefined}
      aria-current={row.isMe ? "true" : undefined}
      data-testid={row.isMe ? "ranking-row-me" : "ranking-row"}
      className={
        // 모바일 3열 × 2줄 → `sm:` 이상에서 평범한 표 행으로 돌아간다.
        "grid grid-cols-[2.25rem_1fr_auto] items-baseline gap-x-2 border-b border-line-faint/30 " +
        "py-1 sm:table-row sm:border-b-0 sm:py-0 " +
        (row.isMe ? "border-l-2 border-neon-blue bg-neon-blue/10" : "")
      }
    >
      <td className={"num block px-3 py-2 sm:table-cell " + rankTone(row.rank)}>{row.rank}</td>
      <td className="block px-3 py-2 sm:table-cell">
        {/*
          **내 이름도 눌린다**(2026-09-21 요청). 종전에는 내 행만 `span`이었고 그 근거로
          *"자기 포트폴리오로 가는 길은 헤더다"*라고 적어 두었는데, **그 헤더가 없어졌다** —
          지금 그 길은 계정 메뉴 안에 있고(`AccountMenu`의 `내 지갑`), 표 안에서 내 이름만
          죽어 있으면 옆줄이 전부 눌리는 자리에서 내 것만 안 눌리는 셈이다. 004 US4의
          Independent Test도 `내 닉네임 클릭 → 포폴 +20% 상태면 컷인`을 적고 있다.

          목적지는 내 id가 아니라 `me`다. 계정 메뉴와 같은 주소여야 캐시가 한 칸이고
          (`usePortfolio`가 `me`를 내 id로 풀어 키를 통일한다), 화면이 본인 여부를 조회 전에
          판정할 수 있다(004 FR-028).
        */}
        <Link
          href={portfolioHref(row.isMe ? "me" : row.userId)}
          className={"hover:text-neon-blue " + (row.isMe ? "font-semibold text-ink" : "text-ink")}
        >
          {row.nickname}
        </Link>
      </td>
      <td className="num block px-3 py-2 text-right text-ink sm:table-cell">
        {formatKrw(row.totalAssetKrw)}
      </td>

      {/* ── 모바일 둘째 줄 ── */}
      <td className={"num block px-3 pb-2 text-right sm:table-cell sm:py-2 " + pctTone(row.returnPct)}>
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
