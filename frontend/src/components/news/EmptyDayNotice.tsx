import type { NewsGlobe } from "@/api/news";

/**
 * 오늘 볼 것이 하나도 없을 때의 안내 (005 FR-026).
 *
 * <p><b>2026-09-15에 요약 줄에서 이 한 줄만 남았다</b>(오너 요청). 그전까지 이 자리에는
 * `오늘 토픽 24건 · 5개국 · 6업종`과 갱신 날짜가 함께 있었는데(`TodaySummaryRow`), 같은
 * 집계가 우측 열의 카드에도 서면서 한 화면이 같은 숫자를 두 번 말하게 됐다. 숫자는 카드가
 * 갖고 이 자리는 비운다.
 *
 * <p><b>안내까지 함께 걷지는 않았다.</b> 집계가 0이면 우측 카드는 그릴 것이 없어 통째로
 * 조용해지는데, 그때 화면에 아무 말도 없으면 <b>고장과 구분되지 않는다.</b> 이 줄은 오늘의
 * 숫자가 아니라 <b>이 화면을 어떻게 쓰는가</b>를 말하므로 우측 카드가 대신할 수 있는 것이
 * 아니다.
 *
 * <p>세는 규칙은 나라별 합이다 — 업종별 건수를 더하지 않는다(FR-022 · `S15P21E103-215`).
 * 두 값은 접는 방식이 다르고, 그 근거는 {@link GlobalSummaryCard}가 같은 합을 쓰는 자리에 있다.
 *
 * <p><b>표면을 자기가 갖는다</b>(005 FR-028). 부르는 쪽이 유리 알약을 씌우게 두면 오늘 볼 것이
 * 있는 날에는 <b>빈 알약</b>만 남는다 — 보일 것과 그 바탕은 함께 나타나고 함께 사라져야 한다.
 */
export function EmptyDayNotice({ globe }: { globe: NewsGlobe }) {
  const total = globe.countries.reduce((sum, c) => sum + (c.topicCount ?? 0), 0);
  if (total > 0) return null;

  return (
    <div className="glass pointer-events-auto w-fit rounded-full px-4 py-2">
      <p className="text-sm text-ink-dim">국가를 선택해 그곳의 업종 뉴스를 확인하세요</p>
    </div>
  );
}
