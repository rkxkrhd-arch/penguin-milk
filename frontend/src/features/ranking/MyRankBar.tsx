"use client";

import Link from "next/link";
import type { RankingRow } from "@/api/ranking";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { portfolioHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

/**
 * 내 순위 고정 줄 (FR-002 개정 2026-09-21, SC-001).
 *
 * <p><b>예전의 `내 주변 ±3`과 `···`가 하던 일을 이 한 줄이 한다.</b> 그 창이 있었던 이유는
 * 100등의 자기 행이 첫 화면에 보여야 해서인데(SC-001), 목록을 이어 내릴 수 있게 되면 그 요구는
 * <b>목록 안에 자리를 만드는 것</b>으로 풀 필요가 없다. 목록 밖에 붙여 두면 스크롤을 내리는
 * 동안에도 사라지지 않으므로 오히려 더 오래 보인다.
 *
 * <p><b>내 행이 목록 안에도 있을 때 지우지 않는다.</b> 1등에게는 같은 값이 두 자리에 보이는데,
 * 내 행에는 `+ 라이벌` 버튼이 없어 무엇을 누를지 갈릴 곳이 없다 — 검색 결과를 순위표와 나란히
 * 두지 않는 이유(`app/ranking/page.tsx`)가 여기에는 해당하지 않는다. 대신 <b>보이다 사라지는</b>
 * 줄이 되지 않게 한다: 조건을 달면 1등만 스크롤 도중에 이 줄이 생겼다 없어진다.
 *
 * <p><b>`sticky`의 주인은 문서다</b>(001 FR-032) — 이 줄은 바깥 스크롤 컨테이너가 문서라는
 * 전제로 `bottom-0`에 붙는다. 표를 따로 스크롤시키지 않는 것도 그래서다.
 */
export function MyRankBar({ row }: { row: RankingRow }) {
  return (
    <aside
      // 화면 안내가 이 줄을 가리킨다(S15P21E103-168). 내 행이 목록 안에 있으면 그쪽이 먼저
      // 잡히고(`TutorialOverlay.findTarget`은 문서 순서로 본다), 목록 밖으로 밀려나면 여기다.
      data-tour="my-rank"
      data-testid="ranking-me-bar"
      aria-label="내 순위"
      className={
        "glass sticky bottom-0 z-10 flex flex-wrap items-baseline gap-x-3 gap-y-1 " +
        "rounded-xl border border-neon-blue/40 px-3 py-2 text-sm"
      }
    >
      <span className="text-xs text-ink-faint">내 순위</span>
      <span className="num font-display text-lg font-bold text-neon-blue">{row.rank}위</span>
      {/*
        **이름을 누르면 내 포트폴리오로 간다**(2026-09-21 요청). 표의 다른 줄과 같은 규칙이다 —
        누르는 곳은 닉네임이고 줄 전체가 아니다. 이 줄에는 자산·수익률·확인율이 나란히 서 있어서
        줄째 링크로 만들면 숫자를 읽으려고 짚은 곳이 화면을 옮긴다.

        **100등에게는 여기가 자기 이름이 보이는 유일한 자리다.** 내 행이 목록 안으로 들어올
        때까지 스크롤해야 하므로, 표의 내 행만 링크로 만들면 요청의 절반만 이룬다.
      */}
      <Link
        href={portfolioHref("me")}
        className="font-semibold text-ink transition-colors hover:text-neon-blue"
      >
        {row.nickname}
      </Link>

      {/* 오른쪽 끝으로 민다 — 왼쪽은 "누가 몇 등인가", 오른쪽은 표와 같은 순서의 숫자들이다. */}
      <span className="num ml-auto text-ink">{formatKrw(row.totalAssetKrw)}</span>
      <span className={"num " + pctTone(row.returnPct)}>
        <span className="sr-only">수익률 </span>
        {formatSignedPct(row.returnPct)}
      </span>
      <span className="num text-ink-dim">
        <span className="sr-only">확인율 </span>
        {/* 주문 0건은 `—`다. `0%`로 쓰면 아무것도 확인하지 않은 사람과 구분되지 않는다(FR-021). */}
        {row.checkRatePct === null ? "—" : formatPct(row.checkRatePct)}
      </span>
    </aside>
  );
}
