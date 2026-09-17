"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { createContext, useContext, useEffect, useRef } from "react";
import { DayPicker, type CustomComponents, type DayPickerProps } from "react-day-picker";

/**
 * 날짜 격자 — `react-day-picker`를 이 서비스의 토큰으로 입힌 것.
 *
 * <p><b>왜 직접 짜지 않았나.</b> 42칸의 포커스 이동(방향키·Home/End·PageUp/Down)과 월 넘김,
 * `role="grid"` 배선은 새로 짜면 그것을 검증할 테스트가 함께 생긴다. 그 비용 때문에 예전 날짜
 * 선택기가 `<input type="date">`를 썼고, 대신 <b>날마다 색을 칠할 수 없다</b>는 대가를 치렀다
 * (009 FR-010이 요구하는 "열람 가능 구간과 미생성 구간을 눈으로 구분"). 이 컴포넌트는 그
 * 대가만 되찾는다.
 *
 * <p><b>패키지의 기본 스타일시트를 들이지 않는다.</b> `react-day-picker/style.css`는 `--rdp-*`
 * 색 변수 한 벌을 데려오는데, 그러면 이 서비스의 색 출처가 둘이 된다(`AGENTS.md §1` — `@theme`
 * 밖에서 색을 만들지 않는다). 대신 {@link CLASS_NAMES}가 뼈대를, {@link DayButton}이 날짜 칸의
 * 상태별 색을 전부 갖는다.
 *
 * <h2>한국어는 `locale`이 아니라 formatter로 준다</h2>
 * `react-day-picker/locale`의 `ko`를 들이면 date-fns 로케일이 따라오는데, 여기서 필요한 것은
 * <b>요일 한 글자와 `2026년 9월`</b>뿐이다. 그 둘은 배열 하나와 문자열 하나라 로케일을 통째로
 * 받아 올 이유가 없다. 게다가 date-fns의 한국어 캡션은 `9월 2026`이라 어차피 덮어야 한다.
 *
 * <h2>표시할 것을 {@link Calendar}가 정하지 않는다</h2>
 * 어느 날이 열려 있는지는 <b>부르는 쪽</b>이 `disabled`와 `modifiers`로 준다. 이 컴포넌트는
 * `marked`라는 <b>이름 하나</b>만 알고 그것을 강조로 그린다 — "뉴스가 있는 날"이라는 뜻은
 * `news/NewsCalendar`가 갖는다(`AGENTS.md §10` — `ui/`는 토큰과 모양만 안다).
 */
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/** `2026년 9월`. 캡션과 `aria-label`이 같은 말을 쓰도록 한 곳에서 만든다. */
export function formatYearMonth(date: Date): string {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
}

/** `2026년 9월 17일`. 날짜 칸의 이름이다 — 숫자만 읽어 주면 무슨 달의 며칠인지 알 수 없다. */
export function formatYearMonthDay(date: Date): string {
  return `${formatYearMonth(date)} ${date.getDate()}일`;
}

/**
 * 뼈대만 정한다 — 색은 {@link DayButton}에 있다.
 *
 * <p>`months`가 `relative`인 것은 <b>내비 버튼이 그 상자를 기준으로 뜨기 때문</b>이다. 패키지가
 * 이전·다음 버튼을 캡션의 형제가 아니라 `months` 안의 `<nav>` 하나로 내놓으므로, 캡션 줄과 같은
 * 높이에 좌우로 붙이려면 그 상자에 절대 배치해야 한다.
 *
 * <p>⚠️ <b>그래서 `<nav>`가 캡션 줄을 통째로 덮는다 — 클릭까지 가져가면 안 된다</b>(`AGENTS.md §7`).
 * 보이는 것은 양끝의 화살표 둘뿐이지만 상자는 폭 전체라, 그대로 두면 <b>가운데 캡션을 눌러도
 * 내비가 받아 버린다.</b> 2026-09-17에 실제로 그랬고, <b>jsdom에는 레이아웃이 없어 테스트가
 * 잡지 못했다</b> — 브라우저에서 `elementFromPoint`로 확인했다. 덮는 상자는 `pointer-events-none`,
 * 실제로 보이는 부분만 `pointer-events-auto`다.
 */
const CLASS_NAMES: Partial<Record<string, string>> = {
  /** 내용만큼만 차지한다 — 7 × 36px = 252px. 폭을 늘리는 쪽은 부르는 쪽이 `classNames`로 정한다. */
  root: "w-fit",
  months: "relative flex flex-col gap-2",
  month: "flex flex-col gap-2",
  nav: "pointer-events-none absolute inset-x-0 top-0 flex h-8 items-center justify-between",
  button_previous:
    "pointer-events-auto flex size-8 items-center justify-center rounded-lg text-ink-dim " +
    "transition-colors hover:bg-void-2 hover:text-ink disabled:pointer-events-none disabled:opacity-50",
  button_next:
    "pointer-events-auto flex size-8 items-center justify-center rounded-lg text-ink-dim " +
    "transition-colors hover:bg-void-2 hover:text-ink disabled:pointer-events-none disabled:opacity-50",
  month_caption: "flex h-8 items-center justify-center",
  caption_label: "text-sm font-semibold text-ink",
  month_grid: "border-collapse",
  weekdays: "",
  weekday: "size-9 text-xs font-normal text-ink-faint",
  week: "",
  day: "p-0",
};

/**
 * 날짜 칸 하나 — <b>상태별 색이 전부 여기 있다.</b>
 *
 * <p>패키지는 `selected`·`disabled` 같은 상태 클래스를 <b>칸(`<td>`)</b>에 붙이는데, 호버는
 * 누를 수 있는 것(버튼)에 붙어야 하므로 둘을 나누면 선택된 날 위에서 호버 색이 파란 바탕을
 * 덮는다. 그래서 버튼이 `modifiers`를 직접 읽어 자기 색을 정한다.
 *
 * <p>⚠️ <b>`focused`일 때 실제로 포커스를 옮기는 일을 잊으면 안 된다.</b> 패키지 기본 구현이
 * 하던 일이고, 이것이 빠지면 방향키로 칸을 옮겨도 포커스가 따라가지 않아 <b>키보드로 달력을
 * 쓸 수 없게 된다.</b> 이 컴포넌트가 존재하는 대가로 떠안은 유일한 책임이다.
 */
const DayButton: CustomComponents["DayButton"] = ({
  modifiers,
  /*
   * `day`는 `CalendarDay` 객체라 `<button>`에 그대로 흘려보내면 DOM 속성이 "[object Object]"가
   * 된다. 쓰지는 않지만 **빼내는 것이 목적**이라 이름만 받아 둔다.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  day,
  ...rest
}) => {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);

  /*
   * 고른 날 > 뉴스 있는 날 > 그냥 날. 순서가 곧 우선순위다 — 고른 날이 마침 뉴스가 있는 날이면
   * 채움이 이기고, 그래야 "지금 이 날을 보고 있다"가 한눈에 남는다.
   *
   * 채움 위 글자는 `text-on-accent`다(`AGENTS.md §11`) — 다크의 `neon-blue`는 밝아서 흰 글자가
   * 미달한다.
   */
  const tone = modifiers.selected
    ? "bg-neon-blue font-semibold text-on-accent"
    : modifiers.marked
      ? "bg-neon-blue/15 font-semibold text-ink hover:bg-neon-blue/25"
      : "text-ink-dim hover:bg-void-2 hover:text-ink";

  return (
    <button
      ref={ref}
      {...rest}
      /* 스프레드 **뒤**에 둔다 — 패키지가 계산해 넘긴 `className`을 이 줄이 대신한다. */
      className={
        "num flex size-9 items-center justify-center rounded-lg text-sm transition-colors " +
        // 비활성은 40%가 아니라 50%다 — 3급 글자가 4.93:1이라 40%면 2:1 아래로 떨어진다(§1).
        "disabled:pointer-events-none disabled:bg-transparent disabled:font-normal " +
        "disabled:text-ink-faint disabled:opacity-50 " +
        // 오늘은 테두리로 표시한다. 채움을 쓰면 `선택됨`과 다투고, 색만으로 알리게 된다(§6).
        (modifiers.today && !modifiers.selected ? "ring-1 ring-inset ring-glass-border " : "") +
        tone
      }
    />
  );
};

/** 내비 버튼의 화살표. 이모지를 아이콘으로 쓰지 않는다는 규칙 그대로 lucide다(`AGENTS.md §6`). */
const Chevron: CustomComponents["Chevron"] = ({ orientation }) =>
  orientation === "left" ? (
    <ChevronLeft aria-hidden className="size-4" />
  ) : (
    <ChevronRight aria-hidden className="size-4" />
  );

/**
 * 캡션을 누를 수 있게 만드는 핸들러 — <b>컨텍스트로 넘긴다.</b>
 *
 * <p>⚠️ <b>여기에 컨텍스트가 있는 이유가 있다.</b> 처음에는 `components.CaptionLabel`을 JSX 안에서
 * 화살표 함수로 만들어 넘겼는데, 그러면 <b>렌더마다 컴포넌트 타입이 새로 생긴다.</b> React는 타입이
 * 달라지면 같은 자리라도 언마운트하고 새로 마운트하므로, 캡션을 누르는 동안(pointerdown → … →
 * click) 그 사이에 렌더가 한 번이라도 끼면 <b>click이 이미 떨어져 나간 요소에 도착해 아무 일도
 * 일어나지 않는다.</b> 실제로 그랬다(2026-09-17 — 눌러도 연도 화면으로 넘어가지 않았다).
 *
 * <p>그래서 컴포넌트는 모듈에 하나만 두고 <b>바뀌는 것은 값만</b> 지나가게 한다. `DayButton`과
 * `Chevron`이 처음부터 모듈 레벨인 것도 같은 이유다.
 */
const CaptionClick = createContext<(() => void) | null>(null);

const CaptionLabel: CustomComponents["CaptionLabel"] = ({ children }) => {
  const onClick = useContext(CaptionClick);

  if (onClick === null) {
    return <span className="text-sm font-semibold text-ink">{children}</span>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg px-2 py-1 text-sm font-semibold text-ink transition-colors hover:bg-void-2"
    >
      {children}
    </button>
  );
};

export function Calendar({
  className = "",
  classNames,
  formatters,
  labels,
  components,
  onCaptionClick,
  ...props
}: DayPickerProps & {
  /**
   * 캡션(`2026년 9월`)을 <b>누를 수 있게</b> 만든다. 주면 캡션이 `<span>`이 아니라 `<button>`이
   * 되고, 연·월을 고르는 화면으로 넘어가는 문이 된다.
   *
   * <p>주지 않으면 그냥 글자다 — 누를 곳이 없는 버튼을 만들지 않는다.
   */
  onCaptionClick?: () => void;
}) {
  return (
    <CaptionClick.Provider value={onCaptionClick ?? null}>
    <DayPicker
      className={className}
      classNames={{ ...CLASS_NAMES, ...classNames }}
      /* 요일 한 글자와 `2026년 9월` 둘뿐이다 — 로케일을 통째로 받아 오지 않는 이유는 위 주석에. */
      formatters={{
        formatCaption: formatYearMonth,
        formatWeekdayName: (weekday) => WEEKDAYS[weekday.getDay()],
        ...formatters,
      }}
      /*
       * 보조 기술이 읽는 말도 한국어다. 패키지 기본값은 영어라 그대로 두면 한국어 화면에서
       * "Go to the Previous Month"가 읽힌다.
       */
      labels={{
        labelPrevious: () => "이전 달",
        labelNext: () => "다음 달",
        labelGrid: formatYearMonth,
        labelDayButton: formatYearMonthDay,
        labelWeekday: (weekday) => `${WEEKDAYS[weekday.getDay()]}요일`,
        ...labels,
      }}
      components={{ DayButton, Chevron, CaptionLabel, ...components }}
      {...props}
    />
    </CaptionClick.Provider>
  );
}
