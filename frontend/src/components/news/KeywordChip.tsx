import Link from "next/link";
import { searchByKeyword } from "./routes";

/**
 * 대표 키워드 칩 (T043 · FR-009).
 *
 * 누르면 그 키워드로 006 검색에 간다. 목적지는 `routes.ts` 한 곳에 있다 —
 * 006 라우트가 확정되면 거기 한 줄만 고친다.
 */
export function KeywordChip({ term }: { term: string }) {
  return (
    <Link
      href={searchByKeyword(term)}
      className="inline-flex items-center rounded-full border border-glass-border bg-void-2 px-2 py-0.5 text-[11px] leading-none text-ink-dim transition-colors hover:border-neon-blue hover:text-ink"
    >
      {term}
    </Link>
  );
}
