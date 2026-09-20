"use client";

import { useMemo, useState } from "react";
import type { NewsCoverage } from "@/api/news";
import { Calendar, formatYearMonth } from "@/components/ui/Calendar";
import { dateToIso, isoToDate, todayIsoKst } from "@/lib/newsDate";

/**
 * 뉴스가 있는 날을 고르는 달력 (009 US2 · FR-008·FR-010·FR-013·FR-014).
 *
 * <p>2026-09-17까지 이 자리는 <b>`<input type="date">` + 구간 칩 목록</b>이었다. 달력을 브라우저에
 * 맡긴 대가로 날마다 색을 칠할 수 없어서, "언제부터 볼 수 있는가"를 <b>칩 목록으로 따로</b> 적어
 * 두어야 했다(FR-014). 달력이 직접 칠할 수 있게 되면서 그 목록이 할 일이 없어졌다 — 창이 셋이든
 * 열이든 달력을 넘기면 켜진 날이 보인다.
 *
 * <h2>켜진 날의 뜻은 하나다 — 그날 뉴스가 있다</h2>
 * 계약(`NewsDayStatus`)은 날짜를 셋으로 가른다: 아직 안 채운 날(`prepared=false`) · 채웠는데 그날
 * 뉴스가 없던 날(`topicCount=0`) · 볼 것이 있는 날. <b>달력은 셋째만 켠다</b>(2026-09-17 오너 결정).
 * 앞의 둘을 갈라 보이려면 색이 셋 필요한데, 달력에서 그것을 알아볼 수 있는 사람은 그 구분을 이미
 * 아는 사람뿐이다.
 *
 * <p>⚠️ <b>그래서 달력으로는 그 둘에 닿을 수 없다.</b> 닿는 길은 남아 있다 — 주소(FR-017)와
 * 선택기의 `◀ ▶`(FR-013)다. 그 둘로 도착하면 헤드라인 카드의 `해당 날짜의 뉴스가 존재하지
 * 않습니다`와 빈 상태 문구가 <b>어느 쪽인지</b>를 말해 준다(SC-005). 달력이 조용한 것과 그
 * 구분이 사라지는 것은 다른 일이다.
 *
 * <h2>연·월을 고르는 화면이 따로 있다</h2>
 * 캡션(`2026년 9월`)을 누르면 연도, 고르면 월, 고르면 다시 날이다. <b>창 셋이 2020·2022·2026에
 * 흩어져 있어</b> 달 화살표로만 오가면 2020년에서 2022년까지 24번을 눌러야 한다. 연·월 화면도
 * 같은 규칙으로 칠한다 — 뉴스가 있는 해와 달만 켜진다.
 *
 * <p>패키지의 `captionLayout="dropdown"`을 쓰지 않은 이유가 그것이다. 그것은 네이티브
 * `<select>`라 <b>어느 해에 뉴스가 있는지 칠할 수 없다.</b>
 */
export function NewsCalendar({
  coverage,
  /** 지금 보고 있는 날짜. `null`이면 오늘이다. */
  date,
  onPick,
}: {
  coverage: NewsCoverage | undefined;
  date: string | null;
  onPick: (iso: string) => void;
}) {
  const today = todayIsoKst();
  const shown = date ?? today;

  /** 무엇을 고르는 중인가. 날 → (캡션) → 해 → 달 → 날. */
  const [view, setView] = useState<"day" | "month" | "year">("day");
  /** 달력이 펼쳐 놓은 달. 연·월 화면에서 고른 값이 여기로 들어온다. */
  const [month, setMonth] = useState(() => isoToDate(shown));
  /** 연도 화면에서 고른 해 — 월 화면이 그 해의 열두 달을 그린다. */
  const [year, setYear] = useState(() => isoToDate(shown).getFullYear());

  /*
   * 뉴스가 있는 날 · 달 · 해. **`topicCount > 0`만 센다** — `coverage.days`에는 채웠지만 0건인
   * 날도 들어 있고(계약), 그 날은 켜지 않기로 했다(위 문서 주석).
   */
  const { days, months, years } = useMemo(() => {
    const days = new Set<string>();
    const months = new Set<string>();
    const years = new Set<number>();
    for (const day of coverage?.days ?? []) {
      if (day.topicCount <= 0) continue;
      days.add(day.date);
      months.add(day.date.slice(0, 7));
      years.add(Number(day.date.slice(0, 4)));
    }
    return { days, months, years };
  }, [coverage]);

  /*
   * 오갈 수 있는 범위. **커버리지의 첫 달부터 이번 달까지**다 — 그 밖은 어느 서버에도 없는
   * 구간이라 화살표가 갈 이유가 없다. 커버리지가 아직 안 왔으면 막지 않는다(모른다고 못 가게
   * 두면 서버가 아는 것을 화면이 가린다 — 예전 선택기가 `min`을 다루던 판단 그대로다).
   */
  const firstDay = coverage?.days[0]?.date;
  const startMonth = firstDay === undefined ? undefined : isoToDate(`${firstDay.slice(0, 7)}-01`);
  const endMonth = isoToDate(`${today.slice(0, 7)}-01`);

  if (view === "year") {
    return (
      <Panel title="연도 선택">
        <Grid>
          {yearRange(firstDay, today).map((value) => (
            <Cell
              key={value}
              marked={years.has(value)}
              current={value === year}
              onClick={() => {
                setYear(value);
                setView("month");
              }}
            >
              {value}년
            </Cell>
          ))}
        </Grid>
      </Panel>
    );
  }

  if (view === "month") {
    return (
      <Panel title={`${year}년`} onBack={() => setView("year")} backLabel="연도 다시 고르기">
        <Grid>
          {MONTHS.map((value) => (
            <Cell
              key={value}
              marked={months.has(`${year}-${String(value).padStart(2, "0")}`)}
              current={value === month.getMonth() + 1 && year === month.getFullYear()}
              onClick={() => {
                setMonth(new Date(year, value - 1, 1));
                setView("day");
              }}
            >
              {value}월
            </Cell>
          ))}
        </Grid>
      </Panel>
    );
  }

  return (
    <Calendar
      mode="single"
      selected={isoToDate(shown)}
      onSelect={(picked) => {
        // 이미 고른 날을 다시 누르면 `undefined`가 온다 — 그때는 아무 일도 하지 않는다.
        if (picked !== undefined) onPick(dateToIso(picked));
      }}
      month={month}
      onMonthChange={setMonth}
      startMonth={startMonth}
      endMonth={endMonth}
      // 커버리지가 아직 없으면 아무 날도 막지 않는다 — 위 `startMonth` 주석과 같은 판단이다.
      disabled={coverage === undefined ? undefined : (day) => !days.has(dateToIso(day))}
      modifiers={{ marked: (day) => days.has(dateToIso(day)) }}
      onCaptionClick={() => {
        setYear(month.getFullYear());
        setView("year");
      }}
      aria-label="뉴스 날짜"
    />
  );
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/**
 * 고를 수 있는 해 — <b>커버리지의 첫 해부터 올해까지 빠짐없이</b> 낸다.
 *
 * <p>뉴스가 있는 해만 내지 않는 이유는 오너 요청이 *"마음대로 연도를 이동"*이기 때문이다. 있는
 * 해만 남기면 목록이 셋짜리 메뉴가 되고, 그건 걷어낸 구간 칩과 같은 것이다. 빈 해는 비활성으로
 * 서서 <b>여기에는 없다</b>를 말한다.
 */
function yearRange(firstDay: string | undefined, today: string): number[] {
  const last = Number(today.slice(0, 4));
  const first = firstDay === undefined ? last : Number(firstDay.slice(0, 4));
  const years: number[] = [];
  for (let y = first; y <= last; y += 1) years.push(y);
  return years;
}

/** 연·월 화면의 껍데기. 달력과 같은 폭이라 자리가 튀지 않는다. */
function Panel({
  title,
  onBack,
  backLabel,
  children,
}: {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
}) {
  return (
    // 달력과 같은 폭이다(7 × 36px) — 화면을 넘나들 때 패널 크기가 튀지 않아야 한다.
    <div className="flex w-[252px] flex-col gap-2">
      <div className="flex h-8 items-center justify-center">
        {onBack === undefined ? (
          <span className="text-sm font-semibold text-ink">{title}</span>
        ) : (
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg px-2 py-1 text-sm font-semibold text-ink transition-colors hover:bg-void-2"
          >
            {title}
            {/* 구분자가 첫 글자여야 한다 — 이름은 요소마다 앞뒤 공백을 떼고 이어 붙는다(§6). */}
            <span className="sr-only">{`, ${backLabel}`}</span>
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-3 gap-1">{children}</div>;
}

/**
 * 연·월 칸 하나. 색 규칙은 {@link Calendar}의 날짜 칸과 같다 — 고른 것 > 뉴스 있는 것 > 나머지.
 *
 * <p><b>비활성인 이유를 이름에 붙인다</b>(`AGENTS.md §6` — 색만으로 의미를 전달하지 않는다).
 * `disabled`만으로는 보조 기술이 "왜"를 알 수 없다.
 */
function Cell({
  marked,
  current,
  onClick,
  children,
}: {
  marked: boolean;
  current: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const tone = current
    ? "bg-neon-blue font-semibold text-on-accent"
    : marked
      ? "bg-neon-blue/15 font-semibold text-ink hover:bg-neon-blue/25"
      : "text-ink-dim hover:bg-void-2 hover:text-ink";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!marked}
      className={
        "num h-9 rounded-lg text-sm transition-colors " +
        "disabled:pointer-events-none disabled:bg-transparent disabled:font-normal " +
        "disabled:text-ink-faint disabled:opacity-50 " +
        tone
      }
    >
      {children}
      {/* 구분자가 첫 글자여야 한다 — 이름은 요소마다 앞뒤 공백을 떼고 이어 붙는다(§6). */}
      {!marked && <span className="sr-only">, 뉴스 없음</span>}
    </button>
  );
}

/** 지금 보는 달을 밖에서 읽을 일이 생기면 이 이름을 쓴다 — `Calendar`의 캡션과 같은 말이다. */
export { formatYearMonth };
