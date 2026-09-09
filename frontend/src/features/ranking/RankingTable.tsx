"use client";

import type { ReactNode } from "react";
import type { Ranking, RankingRow as Row } from "@/api/ranking";
import { RankingRow } from "./RankingRow";

/**
 * S8 순위표 — 상위 N + `···` + 내 주변 (FR-002·003).
 *
 * <p><b>`···`가 이 표의 설계다.</b> 100등이어도 첫 화면에 자기 행이 있어야 하므로(SC-001)
 * 서버가 상위 10과 내 주변 ±3을 따로 보내고, 사이를 여기서 한 줄로 접는다.
 * 그 사이가 실제로 비어 있을 때만 접는다 — 내 순위가 11이면 접을 것이 없다.
 *
 * <p>라이벌 버튼은 슬롯으로 받는다(US3). 내 행에는 넘기지 않는다 — 자기 자신은 등록할 수 없고
 * 화면에 버튼 자체가 없어야 한다(FR-010, AC6).
 */
export function RankingTable({
  board,
  rivalSlot,
}: {
  board: Ranking;
  /** 행마다 그릴 `+ 라이벌` 버튼. 없으면 그 칸은 빈다(US1) */
  rivalSlot?: (row: Row) => ReactNode;
}) {
  const gap = hasGap(board);

  return (
    <RankingRowsTable
      caption={`총 평가자산 내림차순 순위. 상위 ${board.top.length}명과 내 주변을 함께 보여 준다.`}
    >
      {board.top.map((row) => (
        <RankingRow key={row.userId} row={row} rivalSlot={slotFor(row, rivalSlot)} />
      ))}

      {gap && (
        <tr data-testid="ranking-gap" className="grid sm:table-row">
          <td colSpan={6} className="num block px-3 py-1 text-center text-ink-faint sm:table-cell">
            ···
          </td>
        </tr>
      )}

      {board.around.map((row) => (
        <RankingRow key={row.userId} row={row} rivalSlot={slotFor(row, rivalSlot)} />
      ))}
    </RankingRowsTable>
  );
}

/**
 * 표의 틀 — 머리글과 접근성 설명만 갖고, 행은 받는다.
 *
 * <p><b>닉네임 검색 결과가 이 틀을 함께 쓴다</b>({@link UserSearchResults}). 검색 결과의 한 줄은
 * 랭킹 표의 한 줄과 같은 것이라(계약 `UserSearch.items`도 `RankingRow[]`다) 머리글도 같아야
 * 하는데, 각자 `thead`를 그리면 `확인율` 열 하나가 한쪽에만 남는 식으로 갈라진다.
 *
 * <p>`caption`을 props로 받는 이유: 화면마다 <b>무엇의 목록인지</b>가 다르다. 스크린리더 사용자는
 * 표에 들어서는 순간 이 문장만 듣는다 — "순위표"와 "검색 결과"가 같은 말이면 안 된다.
 */
export function RankingRowsTable({
  caption,
  children,
}: {
  /** 표 전체의 설명. 화면에는 보이지 않고 스크린리더가 읽는다 */
  caption: string;
  /** `<tr>`들. `RankingRow`가 만든다 */
  children: ReactNode;
}) {
  return (
    <table data-tour="ranking" className="w-full border-collapse text-sm">
      <caption className="sr-only">{caption}</caption>
      {/* 모바일에서는 행이 2줄 그리드라 6칸 머리글이 맞지 않는다 — 대신 각 셀이 sr-only 라벨을
          갖는다(RankingRow). 표 자체의 설명은 위 `caption`이 한다. */}
      <thead className="hidden sm:table-header-group">
        <tr className="border-b border-line-faint text-xs text-ink-faint">
          <th scope="col" className="px-3 py-2 text-left font-normal">순위</th>
          <th scope="col" className="px-3 py-2 text-left font-normal">닉네임</th>
          <th scope="col" className="px-3 py-2 text-right font-normal">총 평가자산</th>
          <th scope="col" className="px-3 py-2 text-right font-normal">수익률</th>
          <th scope="col" className="px-3 py-2 text-right font-normal">확인율</th>
          <th scope="col" className="px-3 py-2" />
        </tr>
      </thead>
      <tbody className="block sm:table-row-group">{children}</tbody>
    </table>
  );
}

function slotFor(row: Row, rivalSlot?: (row: Row) => ReactNode): ReactNode {
  if (!rivalSlot || row.isMe) return null;
  return rivalSlot(row);
}

/**
 * 접을 구간이 실제로 있는가.
 *
 * `around`의 첫 순위가 `top`의 마지막 순위 바로 다음이면 이어지는 것이므로 접지 않는다.
 * 서버가 이미 겹침을 제거해 보내지만, 그 계산을 화면이 다시 믿고 `···`를 무조건 그리면
 * 11등에게 존재하지 않는 생략 구간이 보인다.
 */
function hasGap(board: Ranking): boolean {
  if (board.around.length === 0 || board.top.length === 0) return false;
  const lastTopRank = board.top[board.top.length - 1].rank;
  return board.around[0].rank > lastTopRank + 1;
}
