import Link from "next/link";
import { Search } from "lucide-react";
import { searchByKeyword } from "./routes";

/**
 * 키워드 검색 진입 (T063 · FR-019).
 *
 * 005는 검색 화면을 만들지 않는다 — 006 소유다. 여기 있는 것은 **그리로 가는 문**뿐이다.
 * 목적지는 `routes.ts`가 소유하므로 006이 경로를 확정하면 거기 한 줄만 고친다.
 *
 * ⚠️ **최종 자리는 오늘 요약 줄 우측이다**(FR-019). US5의 T072가 요약 줄을 만들면서
 * 이 아이콘을 흡수한다 — 그전까지는 페이지 우측 상단에 임시로 둔다.
 */
export function SearchEntryIcon({ className = "" }: { className?: string }) {
  return (
    <Link
      href={searchByKeyword("")}
      // 아이콘만 있는 링크라 aria-label이 필수다. 없으면 스크린리더가 "링크"라고만 읽는다.
      aria-label="키워드 검색"
      className={`inline-flex items-center rounded-full p-2 text-ink-dim transition-colors hover:bg-void-2 hover:text-ink ${className}`}
    >
      <Search aria-hidden className="size-[18px]" />
    </Link>
  );
}
