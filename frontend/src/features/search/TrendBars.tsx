"use client";

import type { SearchResult } from "@/lib/search";

type DailyPoint = SearchResult["daily"][number];

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 받은 점들을 **달력 위에 펼친다.** 집계가 없는 날은 `null` 자리로 남는다.
 *
 * <p><b>왜 필요한가</b>: 서버는 `keyword_daily`에 행이 없는 날을 응답에서 뺀다 — 0으로 채우면
 * "그날 뉴스가 0건"이라는 없는 사실을 주장하기 때문이다(`SearchRepository.findDailyCounts`).
 * 그런데 받은 것을 그대로 균등 폭으로 나열하면 `6/1 · 6/2 · 8/29`가 **연속 3일처럼** 보인다.
 * 3개월에 걸친 데이터가 사흘로 압축되면 "언제 떴는지"(US3의 전부)가 거짓이 된다.
 * 코드리뷰 2026-09-02 지적.
 *
 * <p><b>축의 양 끝은 데이터의 양 끝</b>이다. `오늘`을 축의 오른쪽으로 삼지 않는다 — 응답에
 * 오늘이 없고, 브라우저 시각으로 대신하면 방금 서버에서 고친 존 문제를 클라이언트에 다시
 * 들이는 셈이다. 양 끝 날짜는 그래프 아래 캡션에 그대로 적혀 있어 사용자가 span을 읽을 수 있다.
 *
 * <p>서버가 90일 창으로 자르므로 슬롯은 최대 90개다.
 *
 * <h2>남은 한계 — 앞뒤 공백은 복원하지 못한다 (S15P21E103-128)</h2>
 * 내부 공백은 자리로 남지만 <b>축 밖의 공백</b>은 알 수 없다. 90일 중 80일 전 하루에만
 * 데이터가 있으면 막대 하나가 전체 너비로 그려지고, 그것이 창의 오래된 지점인지 최근인지
 * 그래프만 보고는 알 수 없다(코드리뷰 2026-09-02 3회차 지적).
 *
 * <p>고치려면 서버가 쓴 창(시작일·기준일)이 응답에 있어야 한다. 그런데 계약의 `daily[]`는
 * `{date, count, spike}` 세 필드가 전부이고 필수다 — 창을 실으려면 001 `openapi.yaml`을
 * 바꿔야 하고 그건 코드 MR과 분리된 docs MR이다(헌법 I). 브라우저 시각으로 추론하는 것은
 * 위에 적은 이유로 하지 않는다.
 *
 * <p>지금의 완화: 캡션이 <b>실제 양 끝 날짜를 문자로</b> 보여 준다. 막대 하나뿐이면 두 캡션이
 * 같은 날짜를 가리켜 "이 하루뿐"이 읽힌다 — 위치는 몰라도 <b>날짜는 정확히 전달된다.</b>
 * 계약을 열 때 함께 고친다.
 */
function toCalendarSlots(daily: readonly DailyPoint[]): (DailyPoint | null)[] {
  const byDate = new Map(daily.map((point) => [point.date, point]));
  const first = Date.parse(daily[0].date);
  const last = Date.parse(daily[daily.length - 1].date);

  // 날짜가 하나뿐이거나 파싱이 실패하면(계약상 없지만) 받은 것을 그대로 그린다.
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) {
    return [...daily];
  }

  const slots: (DailyPoint | null)[] = [];
  for (let time = first; time <= last; time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    slots.push(byDate.get(date) ?? null);
  }
  return slots;
}

/**
 * 키워드 추이 미니 막대 그래프 — 006 US3(FR-007).
 *
 * <p>"이 키워드가 <b>언제</b> 떴는가"를 보여 준다. 초보자가 뉴스를 볼 때 가장 자주 하는 질문이
 * "이게 지금 왜 이슈인가"인데, 막대 하나가 튀어 있으면 그 답이 날짜로 보인다.
 *
 * <h2>차트 라이브러리를 쓰지 않는다</h2>
 * 90개 막대에 필요한 것은 높이 비율과 클릭뿐이다. `div` 90개로 끝나는 일에 라이브러리를 넣으면
 * 번들이 수십 kB 늘고, 002가 이미 쓰는 차트와 두 벌이 된다. 축·범례·툴팁 커스터마이즈가
 * 필요해지면 그때 002 것을 따라간다.
 *
 * <h2>막대를 누르면 그 하루로 좁힌다</h2>
 * 서버는 `date`가 `period`를 이기도록 해소한다(계약 §7). 그래서 기간 칩이 걸려 있어도 막대를
 * 누른 날은 반드시 보인다 — 방금 건수가 있는 것을 본 막대가 0건이 되면 사용자는 버그로 읽는다.
 *
 * <h2>추이는 필터를 따르지 않는다</h2>
 * 그래프의 입력은 매칭 키워드뿐이다(계약 §10). 필터를 따르게 만들면 막대를 눌러 하루로 좁힌
 * 순간 그래프가 막대 하나로 줄어들어, <b>되돌릴 근거가 화면에서 사라진다.</b>
 */
export function TrendBars({
  daily,
  selectedDate,
  onPickDate,
}: {
  daily: readonly DailyPoint[];
  selectedDate: string | null;
  onPickDate: (date: string | null) => void;
}) {
  // 서버가 매칭 키워드 없음·일별 집계 없음을 빈 배열로 보낸다. 억지로 0을 그리지 않는다 —
  // "그날 뉴스가 0건"과 "아직 집계되지 않았다"는 다르고, 후자를 0으로 그리면 거짓이 된다.
  if (daily.length === 0) {
    return null;
  }

  // 가장 높은 막대를 100%로 잡는다. 전부 0이면 0으로 나누게 되므로 1로 막는다.
  const peak = Math.max(1, ...daily.map((point) => point.count));

  const slots = toCalendarSlots(daily);

  return (
    <section className="flex flex-col gap-1.5" aria-label="키워드 추이" data-testid="trend-bars">
      {/* h-11 = 44px. 고정값을 인라인 style로 두면 AGENTS.md의 인라인 style 금지를 어긴다 —
          아래 막대 높이와 달리 이건 데이터에서 나오는 값이 아니라 상수다(코드리뷰 2026-09-02). */}
      <div className="flex h-11 items-end gap-px">
        {slots.map((point, index) => {
          // 집계가 없는 날은 자리만 차지하는 빈 칸이다. 막대도 아니고 누를 수도 없다 —
          // 0건(관측된 0)과 다른 것이라 모양도 달라야 한다.
          if (point === null) {
            return (
              <div
                key={`gap-${index}`}
                data-testid="trend-gap"
                aria-hidden
                className="h-px flex-1 self-end bg-line-faint/40"
              />
            );
          }

          const selected = point.date === selectedDate;
          return (
            <button
              key={point.date}
              type="button"
              data-testid="trend-bar"
              data-date={point.date}
              data-spike={point.spike || undefined}
              aria-pressed={selected}
              // 스크린리더는 막대 높이를 못 읽는다. 이름에 날짜와 건수를 담아야 그래프가
              // 그림이 아니라 데이터로 전달된다. `급증`도 말로 붙인다 — 색만으로 알리면
              // 색을 구별하지 못하는 사용자에게는 정보가 없다.
              aria-label={`${point.date} ${point.count}건${point.spike ? " 급증" : ""}`}
              title={`${point.date} · ${point.count}건${point.spike ? " · 급증" : ""}`}
              onClick={() => onPickDate(selected ? null : point.date)}
              className={`flex-1 rounded-t transition-colors ${
                selected
                  ? "bg-neon-blue"
                  : point.spike
                    ? "bg-neon-blue/70 hover:bg-neon-blue"
                    : "bg-ink-dim/30 hover:bg-ink-dim/60"
              }`}
              // 0건도 눌러야 하므로 최소 높이를 준다. 높이가 0이면 클릭 대상이 사라진다.
              //
              // 데이터에서 나오는 크기는 인라인 style로 둔다 — Tailwind 클래스로는 90개 값을
              // 표현할 방법이 없다. AGENTS.md의 인라인 style 금지는 **고정 스타일**을 겨냥한
              // 것이고, 퍼센트 크기는 이 리포에 선례가 있다: TopicPin(003, 2026-09-02 머지)·
              // WalletCard·IndustryStatCard가 같은 방식을 쓴다.
              style={{ height: `${Math.max(8, (point.count / peak) * 100)}%` }}
            />
          );
        })}
      </div>

      {/* text-xs = 12px. `text-[11px]`는 AGENTS.md가 금지한 임의 px다 — 스케일을 우회하면
          화면마다 캡션 크기가 어긋난다(코드리뷰 2026-09-02). */}
      <div className="flex items-center justify-between text-xs text-ink-dim">
        <span>{daily[0].date}</span>
        {/*
          선택된 날짜를 되돌릴 방법이 그래프 옆에 있어야 한다. 막대를 다시 누르는 것으로도
          풀리지만, 이미 90개 중 어느 것을 눌렀는지 잊은 사용자에게는 찾을 수 없는 방법이다.
        */}
        {selectedDate ? (
          <button
            type="button"
            onClick={() => onPickDate(null)}
            className="rounded-full border border-line-faint px-2 py-0.5 hover:text-ink"
          >
            {selectedDate} 해제
          </button>
        ) : (
          <span>막대를 누르면 그날로 좁혀집니다</span>
        )}
        <span>{daily[daily.length - 1].date}</span>
      </div>
    </section>
  );
}
