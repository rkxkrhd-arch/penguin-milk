import type { NewsGlobe } from "@/api/news";
import { SearchEntryIcon } from "./SearchEntryIcon";

/**
 * 지구본 위 요약 한 줄 (T072 · FR-022 · FR-019).
 *
 * `오늘 토픽 24건 · 5개국 · 6업종` + 갱신 시각.
 *
 * ⚠️ **히어로 문구를 두지 않는다.** 지구본이 이미 하는 말을 글자로 반복하지 않는다
 * (`screens.md §5 S1` — S1 개편 때 히어로를 걷어내고 지표로 대체한 결정).
 *
 * **숫자만 `num`이다.** 나머지는 `ink-dim` 보조 텍스트라 숫자가 먼저 읽힌다.
 * T063의 검색 아이콘을 여기로 흡수했다(FR-019 정정) — 임시 위치였던 페이지 우측 상단에서 옮겼다.
 */
export function TodaySummaryRow({ globe }: { globe: NewsGlobe }) {
  const countries = globe.countries.filter((c) => (c.topicCount ?? 0) > 0);
  const industries = globe.industries ?? [];
  const total = industries.reduce((sum, i) => sum + i.count, 0);

  // 오늘 토픽이 0건이면 숫자 셋이 전부 0이다. 그 줄을 그리지 않고 첫 방문 안내를 띄운다
  // (FR-026) — `오늘 토픽 0건 · 0개국 · 0업종`은 고장처럼 보인다.
  if (total === 0) {
    return (
      <p className="flex items-center gap-3 text-sm text-ink-dim">
        국가를 선택해 그곳의 업종 뉴스를 확인하세요
        <SearchEntryIcon className="-my-2" />
      </p>
    );
  }

  return (
    <div className="flex items-center gap-3 text-sm text-ink-dim">
      <p>
        오늘 토픽 <span className="num text-ink">{total}</span>건 ·{" "}
        <span className="num text-ink">{countries.length}</span>개국 ·{" "}
        <span className="num text-ink">{industries.length}</span>업종
      </p>
      <span className="num text-xs text-ink-faint">{globe.date}</span>
      <SearchEntryIcon className="-my-2" />
    </div>
  );
}
