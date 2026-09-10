import type { NewsGlobe } from "@/api/news";

/**
 * 지구본 위 요약 한 줄 (T072 · 005 FR-022).
 *
 * `오늘 토픽 24건 · 5개국 · 6업종` + 갱신 시각.
 *
 * ⚠️ **히어로 문구를 두지 않는다.** 지구본이 이미 하는 말을 글자로 반복하지 않는다
 * (`screens.md §5 S1` — S1 개편 때 히어로를 걷어내고 지표로 대체한 결정).
 *
 * **숫자만 `num`이다.** 나머지는 `ink-dim` 보조 텍스트라 숫자가 먼저 읽힌다.
 *
 * ⚠️ **검색 아이콘은 여기 없다**(005 FR-019). 005 FR-019가 이 줄의 우측에 두라고 했지만,
 * 코드는 전역 헤더에도 같은 아이콘을 두어 목적지가 같은 진입점이 둘이 되어 있었다.
 * 009가 전역 내비 한곳으로 모았다 — 006 FR-001의 "조작 2회"는 내비만으로 충족된다.
 */
export function TodaySummaryRow({ globe }: { globe: NewsGlobe }) {
  const countries = globe.countries.filter((c) => (c.topicCount ?? 0) > 0);
  const industries = globe.industries ?? [];

  // ⚠️ **나라별 값을 더한다 — 업종별 건수를 더하지 않는다**(FR-022 · `S15P21E103-215`).
  // 두 값은 세는 규칙이 다르다. `countries[].topicCount`는 업종당 1건으로 접은 수이고
  // (툴팁·브리핑 패널이 보이는 것과 같다), `industries[].count`는 접지 않은 원래 토픽 수다.
  // 뒤엣것을 더하면 이 줄이 나라별 합의 두세 배를 말하게 되어, 지구본을 눌러 더한 사용자에게
  // 숫자가 새어 나간 것으로 보인다. 접지 않은 총수는 이 화면에서 도달할 수도 없다 —
  // 패널이 업종당 한 장만 그리기 때문이다(FR-008).
  const total = globe.countries.reduce((sum, c) => sum + (c.topicCount ?? 0), 0);

  // 오늘 토픽이 0건이면 숫자 셋이 전부 0이다. 그 줄을 그리지 않고 첫 방문 안내를 띄운다
  // (FR-026) — `오늘 토픽 0건 · 0개국 · 0업종`은 고장처럼 보인다.
  if (total === 0) {
    return (
      <p className="text-sm text-ink-dim">국가를 선택해 그곳의 업종 뉴스를 확인하세요</p>
    );
  }

  return (
    <div className="flex items-center gap-3 text-sm text-ink-dim">
      <p>
        오늘 토픽 <span className="num text-ink">{total}</span>건 ·{" "}
        <span className="num text-ink">{countries.length}</span>개국 ·{" "}
        <span className="num text-ink">{industries.length}</span>업종
      </p>
      <span className="num text-xs text-ink-dim">{globe.date}</span>
    </div>
  );
}
