import { ChipLink } from "@/components/ui/Chip";
import { replaySearchHref, searchByKeyword, type ReplayLinkContext } from "@/lib/routes";

/**
 * 대표 키워드 칩 (T043 · FR-009).
 *
 * 누르면 그 키워드로 006 검색에 간다. 목적지는 `routes.ts` 한 곳에 있다 —
 * 006 라우트가 확정되면 거기 한 줄만 고친다.
 *
 * <p><b>세션 안에서는 그 시점을 기준으로 삼은 검색</b>으로 간다(009 FR-053). 그냥 보내면
 * 2020년 주차를 보던 사람이 전 기간 검색 결과를 받는다 — 맨 위에 2026년 기사가 온다.
 */
export function KeywordChip({ term, replay = null }: { term: string; replay?: ReplayLinkContext | null }) {
  // `pointer-events-auto` — 토픽 카드의 칩 줄이 클릭을 통과시키므로(`TopicCard`, -211) 링크인
  // 칩만 다시 받는다. 부모가 통과시키지 않는 자리에서는 아무 효과가 없다.
  return (
    <ChipLink
      href={replay ? replaySearchHref(replay, term) : searchByKeyword(term)}
      idle="filled"
      className="pointer-events-auto"
    >
      {term}
    </ChipLink>
  );
}
