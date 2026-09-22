"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { RankingRow as Row } from "@/api/ranking";
import { RankingRow } from "./RankingRow";

/** 목록 끝이 이만큼 가까워지면 미리 이어 읽는다 — 바닥에 닿은 뒤 부르면 빈 화면을 한 번 본다. */
const PREFETCH_MARGIN = "240px";

/**
 * S8 순위표 — 1위부터 이어 내려가는 목록 (FR-002 개정 2026-09-21·FR-003).
 *
 * <p><b>`···`가 없어졌다.</b> 예전에는 상위 10과 내 주변 ±3만 받고 그 사이를 한 줄로 접었는데,
 * 접었던 이유는 <b>그 사이를 볼 방법이 없어서</b>였다. 이어 내릴 수 있게 되면 접을 구간 자체가
 * 없다. 자기 행이 늘 보여야 한다는 요구(SC-001)는 목록 밖의 {@link MyRankBar}가 받는다.
 *
 * <p><b>`더 보기` 버튼을 관찰자 뒤에 숨기지 않는다.</b> 화면에 들어오면 알아서 이어 읽지만
 * (`LoadMoreRow`), 버튼 자체는 그대로 남는다 — 관찰자만 두면 키보드·스크린리더 사용자가 목록
 * 끝에 닿을 방법이 없고, `IntersectionObserver`가 없는 환경에서는 목록이 30행에서 멈춘다.
 *
 * <p>라이벌 버튼은 슬롯으로 받는다(US3). 내 행에는 넘기지 않는다 — 자기 자신은 등록할 수 없고
 * 화면에 버튼 자체가 없어야 한다(FR-010, AC6).
 */
export function RankingTable({
  rows,
  total,
  hasMore,
  onMore,
  isLoadingMore = false,
  rivalSlot,
}: {
  /** 지금까지 이어 붙인 행들. 순위 번호는 서버가 매긴 전체 기준 그대로다 */
  rows: Row[];
  /** 탭 범위의 전체 사람 수 — 스크린리더에 "몇 중 몇까지 보이는가"를 알린다 */
  total: number;
  hasMore: boolean;
  onMore: () => void;
  isLoadingMore?: boolean;
  /** 행마다 그릴 `+ 라이벌` 버튼. 없으면 그 칸은 빈다(US1) */
  rivalSlot?: (row: Row) => ReactNode;
}) {
  return (
    <RankingRowsTable
      caption={`총 평가자산 내림차순 순위. ${total}명 가운데 ${rows.length}명까지 보이고, 목록 끝에서 이어집니다.`}
    >
      {rows.map((row) => (
        <RankingRow key={row.userId} row={row} rivalSlot={slotFor(row, rivalSlot)} />
      ))}

      {hasMore && (
        <LoadMoreRow onMore={onMore} isLoading={isLoadingMore} loadedCount={rows.length} />
      )}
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

/**
 * 목록 끝의 이어 읽기 줄.
 *
 * <p><b>버튼이 주(主)이고 관찰자가 보조다.</b> 눈으로 보는 사람에게는 스크롤만으로 이어지지만,
 * 탭으로 목록을 훑는 사람에게는 <b>누를 것</b>이 있어야 다음 30행에 닿는다. 관찰자가 먼저 부르면
 * 버튼은 `불러오는 중`으로 잠겨 같은 페이지를 두 번 부르지 않는다.
 *
 * <p>콜백을 ref에 담아 두는 이유: `onMore`는 렌더마다 새 함수일 수 있는데 그것을 의존성에 넣으면
 * 관찰자가 매번 붙었다 떨어진다 — 그 사이에 바닥을 지나가면 이어 읽기가 한 번 통째로 새어 나간다.
 *
 * <p><b>한 페이지를 붙일 때마다 관찰자를 다시 단다</b>(`loadedCount`). `IntersectionObserver`는
 * <b>교차 상태가 바뀔 때</b> 부르므로, 30행을 붙였는데도 버튼이 여전히 화면 안이면 다시 부르지
 * 않는다 — 큰 화면에서 목록이 한 번 자라고 멈춘다. 다시 달면 `observe()` 직후의 첫 호출이
 * 현재 상태로 한 번 오고, 버튼이 화면 밖으로 밀려나는 순간 저절로 멎는다.
 */
function LoadMoreRow({
  onMore,
  isLoading,
  loadedCount,
}: {
  onMore: () => void;
  isLoading: boolean;
  /** 지금까지 붙인 행 수 — 값이 바뀌면 관찰자를 다시 단다(위 주석) */
  loadedCount: number;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onMoreRef = useRef(onMore);
  const isLoadingRef = useRef(isLoading);

  useEffect(() => {
    onMoreRef.current = onMore;
    isLoadingRef.current = isLoading;
  });

  useEffect(() => {
    const el = buttonRef.current;
    // 구형 브라우저에는 없다 — 그때는 버튼이 그대로 남아 손으로 누르면 된다.
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (isLoadingRef.current) return;
        if (entries.some((entry) => entry.isIntersecting)) onMoreRef.current();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadedCount]);

  return (
    <tr className="grid sm:table-row">
      <td colSpan={6} className="block px-3 py-3 text-center sm:table-cell">
        <button
          ref={buttonRef}
          type="button"
          data-testid="ranking-more"
          onClick={onMore}
          disabled={isLoading}
          className="text-sm text-ink-dim transition-colors hover:text-ink disabled:text-ink-faint"
        >
          {isLoading ? "불러오는 중" : "더 보기"}
        </button>
      </td>
    </tr>
  );
}

function slotFor(row: Row, rivalSlot?: (row: Row) => ReactNode): ReactNode {
  if (!rivalSlot || row.isMe) return null;
  return rivalSlot(row);
}
