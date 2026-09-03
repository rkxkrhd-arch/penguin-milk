"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { SearchResult } from "@/lib/search";

type DailyPoint = SearchResult["daily"][number];
type DailyWindow = SearchResult["dailyWindow"];

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 받은 점들을 **창 위에 펼친다.** 집계가 없는 날은 `null` 자리로 남는다.
 *
 * <p><b>왜 필요한가</b>: 서버는 `keyword_daily`에 행이 없는 날을 응답에서 뺀다 — 0으로 채우면
 * "그날 뉴스가 0건"이라는 없는 사실을 주장하기 때문이다(`SearchRepository.findDailyCounts`).
 * 그런데 받은 것을 그대로 균등 폭으로 나열하면 `6/1 · 6/2 · 8/29`가 **연속 3일처럼** 보인다.
 * 3개월에 걸친 데이터가 사흘로 압축되면 "언제 떴는지"(US3의 전부)가 거짓이 된다.
 * 코드리뷰 2026-09-02 지적.
 *
 * <p><b>축의 양 끝은 서버가 쓴 창이다</b>(`dailyWindow`). 데이터의 양 끝으로 잡으면 창 앞뒤의
 * 빈 구간이 사라져, 90일 중 하루만 집계된 키워드가 막대 하나로 전체 너비를 채우고 그것이
 * 3개월 전인지 어제인지 알 수 없다(`S15P21E103-128` ③ — 2026-09-03 해결).
 *
 * <p>브라우저 시각으로 창을 계산하지 않는다. `dailyWindow.to`는 서버가 KST로 고정한 기준일이고
 * (`SearchFilters.today()`), 클라이언트가 대신 재면 결과 목록과 그래프의 기준일이 갈려
 * KST 00~09시에 그래프만 어제까지 보인다. 존을 고정하는 곳은 서버 컨트롤러 하나다.
 *
 * <p>슬롯은 창 길이만큼이고 계약이 90일로 정해 두었다.
 */
function toCalendarSlots(
  daily: readonly DailyPoint[],
  window: DailyWindow,
): (DailyPoint | null)[] {
  const byDate = new Map(daily.map((point) => [point.date, point]));
  const slots: (DailyPoint | null)[] = [];
  for (let time = Date.parse(window.from); time <= Date.parse(window.to); time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    slots.push(byDate.get(date) ?? null);
  }
  return slots;
}

/**
 * 실제로 쓸 창. 서버가 준 창을 읽을 수 없으면 <b>데이터의 양 끝</b>으로 떨어진다.
 *
 * <p>계약({@code required: [from, to]}, {@code format: date})상 일어나지 않지만, 축이 좁아지는
 * 것이 빈 그래프보다 낫다.
 *
 * <p><b>축과 캡션이 같은 값을 써야 한다.</b> 떨어지는 판정을 축에서만 하면, 뒤집힌 창이 왔을 때
 * 막대는 데이터 범위로 그려지는데 캡션은 {@code 06-30 … 06-01}로 역전된 채 남는다 — 그래프와
 * 글자가 서로 다른 말을 하는 것이고, 이 컴포넌트가 캡션을 창으로 맞춰 둔 이유와 정면으로
 * 어긋난다(코드리뷰 2026-09-03 2회차 지적). 그래서 판정을 한 곳으로 모았다.
 */
function effectiveWindow(daily: readonly DailyPoint[], window: DailyWindow): DailyWindow {
  const first = Date.parse(window.from);
  const last = Date.parse(window.to);
  if (Number.isFinite(first) && Number.isFinite(last) && first <= last) {
    return window;
  }
  return { from: daily[0].date, to: daily[daily.length - 1].date };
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
 * 서버는 `date`가 `period`를 이기도록 해소한다(계약 §7). 그래서 기간 칩이 `1주`로 걸려 있어도
 * 3개월 전 막대를 누르면 그날이 보인다.
 *
 * <p><b>그래도 0건이 될 수 있다.</b> 여기 "막대를 누른 날은 반드시 보인다"고 적어 두었었는데
 * 그 주장은 성립하지 않는다(`S15P21E103-142`). 막대는 그 키워드가 <b>기사에 언급된</b> 횟수이고
 * 결과는 그 키워드로 잡힌 <b>토픽</b>이다 — 키워드는 거의 매일 언급되지만 군집은 드물게
 * 만들어지므로, 언급이 있는 날에 토픽이 없을 수 있다. 목 데이터에서 `반도체`는 막대가 90일
 * 전부에 있는데 토픽은 6일에만 있다.
 *
 * <p>그 경우 화면이 이유를 말한다(`SearchScreen`의 `NoResultForDate`). 결과를 억지로 만드는
 * 것이 아니라 두 값이 다른 것을 센다는 사실을 알리고, 방금 누른 막대만 되돌리는 버튼을 준다.
 *
 * <p>그 안내는 <b>"다른 날짜에 있다"거나 "그날 언급된 기사가 있다"고 말하지 않는다.</b> 둘 다
 * 보장할 수 없고, 특히 후자는 아래에서 `count: 0`인 막대도 누를 수 있게 그려 두기 때문에
 * 어긋난다.
 *
 * <h2>추이는 필터를 따르지 않는다</h2>
 * 그래프의 입력은 매칭 키워드뿐이다(계약 §10). 필터를 따르게 만들면 막대를 눌러 하루로 좁힌
 * 순간 그래프가 막대 하나로 줄어들어, <b>되돌릴 근거가 화면에서 사라진다.</b>
 */
export function TrendBars(props: Props) {
  // 서버가 매칭 키워드 없음·일별 집계 없음을 빈 배열로 보낸다. 억지로 0을 그리지 않는다 —
  // "그날 뉴스가 0건"과 "아직 집계되지 않았다"는 다르고, 후자를 0으로 그리면 거짓이 된다.
  if (props.daily.length === 0) {
    return null;
  }
  // 그래프에 상태(포커스 위치)가 있어서 훅을 쓴다. 훅은 조건 뒤에 둘 수 없으므로 위의
  // 빈 배열 판정을 여기 껍데기가 맡고, 아래 본체는 항상 막대가 있는 상태로만 마운트된다.
  return <Graph {...props} />;
}

type Props = {
  daily: readonly DailyPoint[];
  /** 서버가 쓴 창. 시간축의 양 끝이 된다 */
  window: DailyWindow;
  selectedDate: string | null;
  onPickDate: (date: string | null) => void;
};

function Graph({ daily, window, selectedDate, onPickDate }: Props) {
  // 화살표로 옮긴 포커스 위치. 실제 필터(`selectedDate`)와 별개다 — 훑어보는 동안 결과가
  // 계속 다시 조회되면 안 되므로, 옮기는 것과 고르는 것을 나눈다.
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const bars = useRef(new Map<string, HTMLButtonElement>());

  // 가장 높은 막대를 100%로 잡는다. 전부 0이면 0으로 나누게 되므로 1로 막는다.
  const peak = Math.max(1, ...daily.map((point) => point.count));

  // 축과 캡션이 같은 값을 쓴다 — effectiveWindow docblock 참고
  const axis = effectiveWindow(daily, window);
  const slots = toCalendarSlots(daily, axis);

  /*
    ── 탭 정지 하나 ─────────────────────────────────────────────────────────
    막대가 90개까지 나오고 전부 버튼이다. 그대로 두면 **키보드 사용자가 결과 목록에
    닿기까지 탭을 90번** 눌러야 한다. 그래프는 필터와 결과 사이에 있으므로 검색할 때마다
    그렇다. 눈으로 보는 사용자는 그래프를 건너뛰지만 키보드만 쓰는 사용자는 통과할 수밖에
    없고, 그것이 이 화면에서 가장 큰 접근성 부담이었다(T037).

    그래서 **막대 묶음 전체가 탭 정지 하나**가 되고 안에서는 화살표로 움직인다(roving
    tabindex). 조작 방법이 바뀌므로 묶음에 `role="toolbar"`를 주어 스크린리더가 그렇게
    안내하도록 한다 — 이름 없는 버튼 90개를 늘어놓는 것보다 정확한 설명이다.

    탭이 닿는 막대는 ① 마지막으로 포커스가 있던 날, ② 없으면 지금 고른 날, ③ 둘 다 없으면
    가장 최근 날이다. 검색어가 바뀌어 그 날짜가 사라졌으면 다음 순위로 떨어진다.

    <b>고른 날보다 포커스가 먼저다.</b> 반대로 두면, 날짜를 고른 뒤 화살표로 다른 막대로
    옮겼을 때 실제 포커스는 새 막대에 있는데 `tabIndex=0`은 고른 막대에 남는다. 그러면 탭으로
    나갔다 돌아왔을 때 방금 보던 자리가 아닌 곳으로 떨어진다 — roving tabindex가 "지금 포커스가
    있는 하나가 탭 정지"라는 약속을 어기는 것이다(코드리뷰 2026-09-03 지적).

    막대를 누를 때도 포커스 위치를 함께 옮긴다. 브라우저가 그 막대에 포커스를 주기 때문에,
    상태를 갱신하지 않으면 같은 어긋남이 생긴다.
  */
  const dates = slots.filter((point): point is DailyPoint => point !== null).map((point) => point.date);
  const tabDate =
    (focusedDate !== null && dates.includes(focusedDate) && focusedDate) ||
    (selectedDate !== null && dates.includes(selectedDate) && selectedDate) ||
    dates[dates.length - 1];

  /** 우리가 다루는 키가 아니면 {@code null}. 범위를 벗어난 값도 그대로 돌려준다. */
  function targetIndex(key: string, from: string): number | null {
    if (key === "Home") return 0;
    if (key === "End") return dates.length - 1;
    if (key === "ArrowLeft") return dates.indexOf(from) - 1;
    if (key === "ArrowRight") return dates.indexOf(from) + 1;
    return null;
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, from: string) {
    const target = targetIndex(event.key, from);
    if (target === null) {
      return;
    }

    // 다루는 키면 이동하지 못하는 경우에도 기본 동작을 막는다. 끝에서 멈추는 것과
    // 브라우저가 가로 스크롤을 하는 것은 다른 일이고, 후자는 그래프가 화면에서 밀려나게
    // 만든다(코드리뷰 2026-09-03 지적).
    event.preventDefault();

    // 양 끝에서는 멈춘다. 순환시키면 오른쪽 끝에서 한 번 더 눌렀을 때 3개월 전으로
    // 옮겨가는데, 그것을 알려 주는 신호가 화면에 없다.
    if (target < 0 || target >= dates.length) {
      return;
    }
    setFocusedDate(dates[target]);
    bars.current.get(dates[target])?.focus();
  }

  return (
    <section className="flex flex-col gap-1.5" aria-label="키워드 추이" data-testid="trend-bars">
      {/* h-11 = 44px. 고정값을 인라인 style로 두면 AGENTS.md의 인라인 style 금지를 어긴다 —
          아래 막대 높이와 달리 이건 데이터에서 나오는 값이 아니라 상수다(코드리뷰 2026-09-02). */}
      <div
        role="toolbar"
        aria-label="일별 건수"
        aria-orientation="horizontal"
        className="flex h-11 items-end gap-px"
      >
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
              tabIndex={point.date === tabDate ? 0 : -1}
              onKeyDown={(event) => moveFocus(event, point.date)}
              ref={(node) => {
                if (node) bars.current.set(point.date, node);
                else bars.current.delete(point.date);
              }}
              // 스크린리더는 막대 높이를 못 읽는다. 이름에 날짜와 건수를 담아야 그래프가
              // 그림이 아니라 데이터로 전달된다. `급증`도 말로 붙인다 — 색만으로 알리면
              // 색을 구별하지 못하는 사용자에게는 정보가 없다.
              aria-label={`${point.date} ${point.count}건${point.spike ? " 급증" : ""}`}
              title={`${point.date} · ${point.count}건${point.spike ? " · 급증" : ""}`}
              onClick={() => {
                setFocusedDate(point.date);
                onPickDate(selected ? null : point.date);
              }}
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
        {/* 캡션도 축과 같은 창을 쓴다. 다른 값을 적으면 그래프와 글자가 서로 다른 말을 한다 */}
        <span>{axis.from}</span>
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
        <span>{axis.to}</span>
      </div>
    </section>
  );
}
