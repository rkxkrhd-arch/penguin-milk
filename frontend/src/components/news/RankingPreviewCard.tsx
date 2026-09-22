"use client";

import Link from "next/link";
import type { RankingRow } from "@/api/ranking";
import { LinkRow } from "@/components/ui/Row";
import { formatSignedPct } from "@/lib/format";
import { useRanking } from "@/lib/ranking";
import { portfolioHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

/** 상위 몇 줄까지. 우측 열은 지구본 옆에 서는 보조 표면이라 세로로 길어지면 안 된다. */
const SHOWN = 3;

/**
 * 랭킹 미리보기 — 우측 개인 열의 마지막 카드 (004 FR-001~004 · 001 FR-011).
 *
 * <p><b>우측 열은 나다.</b> 지갑과 보유 종목 다음에 순위가 오는 것은, 이 카드가 답하는 질문이
 * *"남들은 어떤가"*가 아니라 <b>*"내 돈이 지금 몇 번째인가"*</b>이기 때문이다. 그래서 상위 셋과
 * 함께 <b>내 줄을 반드시 보인다</b> — 상위 셋만 두면 남의 성적표가 되고, 자기 자산 바로 아래에
 * 붙어 있을 이유가 없어진다.
 *
 * <p><b>조회는 로그인 + 닉네임 확정 사용자만 한다.</b> `/api/ranking`은 401·403을 내고
 * `client.ts`가 로그인 다이얼로그를 띄우거나 닉네임 화면으로 하드 내비게이션한다 — 아무것도
 * 누르지 않은 사용자에게 그게 뜨면 001 FR-007 위반이다. `enabled`를 <b>필수 인자</b>로 둔 것은
 * `useWallet`과 같은 이유다(`AGENTS.md §4`).
 *
 * <p><b>면책 문구를 두지 않는다</b>(2026-09-08 오너 결정). 001 FR-014는 그 문구를
 * <b>"랭킹 화면에"</b> 요구한다 — 수익률이 보이는 모든 자리가 아니라 <b>화면 하나</b>를 지목한
 * 조항이고, 여기는 S1 뉴스 첫 화면이다. S8 랭킹과 S9 포트폴리오는 그대로 지킨다.
 * 이 카드는 미리보기이고, 첫 화면 우측 열에서 그 한 줄이 카드 높이의 몫을 크게 먹는다.
 * 문구가 붙는 자리로 가는 길은 헤더의 `전체 랭킹 보기`가 준다.
 *
 * <p><b>실패하면 카드째 사라진다.</b> 재시도 카드를 세우지 않는 것이 의도다 — 이 열에는 지갑이
 * 이미 재시도 자리를 갖고 있고(`PersonalColumn`), 미리보기가 실패했다고 그 옆에 두 번째 오류
 * 상자를 세우면 사용자는 <b>자기 돈에 문제가 생긴 것</b>으로 읽는다. 전체는 랭킹 화면에 있고
 * 마지막 줄이 거기로 간다. 좌측 지표 카드 셋도 같은 처리를 한다(`app/page.tsx`).
 */
export function RankingPreviewCard({ enabled }: { enabled: boolean }) {
  // 셋만 그리는 카드가 서른 행을 받아 올 이유가 없다 — 몇 줄을 쓰는지 아는 쪽이 정한다.
  const { data } = useRanking("all", enabled, SHOWN);

  const top = data?.items ?? [];
  if (top.length === 0) return null;

  /*
   * 내 줄은 **상위 셋 밖일 때만** 따로 붙인다. 안에 있으면 같은 사람이 카드에 두 번 나온다.
   * `me`가 null인 경우는 현재가·환율을 못 읽어 자가 복구까지 실패한 때뿐이고(계약 `Ranking.me`),
   * 그때는 내 줄 없이 상위 셋만 보인다 — 목록은 정상 응답이므로 카드를 없앨 이유가 없다.
   */
  const shown = top.slice(0, SHOWN);   // 서버가 이미 SHOWN개로 잘라 주지만 계약은 상한만 약속한다
  const me = data?.me ?? null;
  const meBelow = me && !shown.some((row) => row.userId === me.userId) ? me : null;

  return (
    <InsightCard>
      <InsightCardHeader
        title="랭킹"
        hint={`${data?.total ?? top.length}명`}
        // 목적지가 하나뿐이라 헤더 우측이다(2026-09-08 오너 결정) — `InsightCardHeader` 참고.
        action={
          <Link href="/ranking" className="text-xs text-ink-dim transition-colors hover:text-ink">
            전체 랭킹 보기
          </Link>
        }
      />

      <ul className="flex flex-col gap-2">
        {shown.map((row) => (
          <li key={row.userId}>
            <Row row={row} />
          </li>
        ))}
      </ul>

      {meBelow && (
        // 상위 셋과 내 줄 사이는 **끊긴 구간**이다. 선을 긋지 않으면 4위처럼 읽힌다.
        <div className="border-t border-line-faint/30 pt-2">
          <Row row={meBelow} />
        </div>
      )}

    </InsightCard>
  );
}

/**
 * 한 줄 — `#순위 · 닉네임 · 수익률`.
 *
 * <p><b>총자산을 넣지 않는다.</b> 300px 열에 금액까지 세우면 닉네임이 두세 글자로 잘린다.
 * 이 카드가 답하는 것은 순서이고, 금액은 바로 위 지갑 카드에 내 것이 이미 있다.
 *
 * <p><b>내 줄은 색이 아니라 굵기와 말로 표시한다</b>(`AGENTS.md §6` — 색만으로 의미를 전달하지
 * 않는다). 유채색은 신호이고, "나"는 손익도 등락도 아니다.
 */
function Row({ row }: { row: RankingRow }) {
  return (
    // 내 줄의 목적지는 `me`다 — 계정 메뉴·랭킹 표와 같은 주소여야 자기 포트폴리오가 한 주소다.
    <LinkRow href={portfolioHref(row.isMe ? "me" : row.userId)} align="baseline">
      <span className="num w-7 shrink-0 text-xs text-ink-dim">#{row.rank}</span>
      <span
        className={`min-w-0 flex-1 truncate text-xs text-ink ${row.isMe ? "font-bold" : ""}`}
      >
        {row.isMe && <span className="sr-only">내 순위 </span>}
        {row.nickname}
      </span>
      {/* 수익률은 색과 부호 둘 다로 알린다 — 색만으로 의미를 전달하지 않는다. */}
      <span className={`num shrink-0 text-xs ${pctTone(row.returnPct)}`}>
        {formatSignedPct(row.returnPct)}
      </span>
    </LinkRow>
  );
}
