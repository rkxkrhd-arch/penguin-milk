import { ChipLink } from "@/components/ui/Chip";
import { searchByKeyword } from "@/lib/routes";

/**
 * 대표 키워드 칩 (T043 · FR-009).
 *
 * 누르면 그 키워드로 006 검색에 간다. 목적지는 `routes.ts` 한 곳에 있다 —
 * 006 라우트가 확정되면 거기 한 줄만 고친다.
 */
export function KeywordChip({ term }: { term: string }) {
  // `pointer-events-auto` — 토픽 카드의 칩 줄이 클릭을 통과시키므로(`TopicCard`, -211) 링크인
  // 칩만 다시 받는다. 부모가 통과시키지 않는 자리에서는 아무 효과가 없다.
  return (
    <ChipLink href={searchByKeyword(term)} idle="filled" className="pointer-events-auto">
      {term}
    </ChipLink>
  );
}
