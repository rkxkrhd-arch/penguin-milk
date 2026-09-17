"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NewsCalendar } from "@/components/news/NewsCalendar";
import { AreaState } from "@/components/shell/AreaState";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useNewsCoverage } from "@/lib/news";
import { shiftDate, todayIsoKst } from "@/lib/newsDate";

/** 뉴스가 있는 날이 하나도 없을 때. 스펙에 문구가 없어 여기서 정했다 — 정정 요청 대상이다. */
export const NO_COVERAGE_MESSAGE = "볼 수 있는 과거 날짜가 아직 없습니다";

/** 달력을 여는 버튼의 이름. 값(날짜)과 한 문자열이어야 하는 이유는 아래 트리거 주석에 있다. */
const OPEN_LABEL = "날짜 선택";

/**
 * 날짜 선택기 (009 US2 · FR-009·FR-010·FR-012·FR-013·FR-014 · S27·S31).
 *
 * ```
 *  ◀  📅 2026-09-03  ▶  [오늘로]      ← 평소에는 이 한 줄뿐이다
 *     └ 누르면 그 아래로 달력이 떠오른다
 * ```
 *
 * <p><b>날짜를 들고 있지 않다.</b> 소유자는 URL 하나이고(`plan-serving.md §S7` · `AGENTS.md §8`)
 * 이 컴포넌트는 받은 값을 그리고 바뀐 값을 `onChange`로 돌려주기만 한다. `null`이 오늘이다 —
 * 그때 주소에 `date`가 없어야 하므로(FR-009) `오늘로`는 오늘 날짜가 아니라 `null`을 돌려준다.
 *
 * <h2>달력은 떠 있고, 평소에는 한 줄이다 (2026-09-17 오너 요청)</h2>
 * 처음에는 달력을 흐름 안에 펼쳐 두었는데 <b>세로로 300px 가까이 차지했다.</b> 이 화면의 1급은
 * 지구본이고(005 FR-027) 좌측은 지표 카드가 서는 열이라, 날짜를 바꾸지 않는 동안에도 그만큼이
 * 계속 눌려 있었다. 날짜를 고르는 일은 <b>가끔 하는 일</b>이므로 자리를 상시로 갖지 않는다.
 *
 * <p>여는 방식은 계정 메뉴(`shell/AccountMenu`)와 같다 — 바깥 클릭과 ESC로 닫고 `aria-expanded`를
 * 직접 관리한다. `<details>`를 쓰지 않는 이유도 같다: 바깥을 눌러도 닫히지 않는다.
 *
 * <p><b>날짜를 고르면 닫는다.</b> 고른 뒤에도 떠 있으면 그 아래 지표 카드를 가린 채 남고,
 * 사용자는 바뀐 화면을 보려고 달력을 한 번 더 치워야 한다.
 *
 * <h2>달력이 구간 칩 목록을 대신한다</h2>
 * 예전에는 <b>`<input type="date">` + 열람 가능 구간 칩</b>이었다. 브라우저 달력은 날마다 색을
 * 칠할 수 없어서 FR-010의 "열람 가능 구간과 미생성 구간을 눈으로 구분"을 <b>달력 밖의 목록</b>이
 * 대신 지고 있었다. 이제 달력이 직접 칠하므로 그 목록이 할 일이 없다 — 창이 몇 개든 달을 넘기면
 * 켜진 날이 보이고, 멀리 있는 창은 캡션을 눌러 연·월로 건너뛴다(`NewsCalendar`).
 *
 * <h2>줄의 `◀ ▶`는 달력이 못 가는 곳으로 간다</h2>
 * 달력은 <b>뉴스가 있는 날만</b> 켜므로(오너 결정) 아직 안 채운 날과 0건인 날에는 닿지 못한다.
 * 그 둘을 갈라 보이는 것이 SC-005의 요구이고, 거기 도달하는 길이 이 화살표와 주소다(FR-013·FR-017).
 * <b>그래서 화살표는 비활성으로 막지 않는다</b> — 막으면 창 사이의 빈 구간에서 그 안내를 영영
 * 볼 수 없다. `▶`만 오늘에서 멈춘다: 내일은 어느 서버에도 없는 날이라 안내를 보일 이유조차 없다.
 *
 * <p>구간·미생성 판정의 원천은 `/api/news/coverage` 하나다(FR-008). 아직 안 왔거나 실패했으면
 * <b>막지 않는다</b> — 모른다고 못 가게 두면 서버가 아는 것을 화면이 가린다. 실패는 달력 안의
 * 한 줄에서만 알린다(`AreaState` — 선택기 자체는 산다, 001 FR-029).
 */
export function DatePicker({
  date,
  onChange,
}: {
  /** URL의 날짜. `null`이면 오늘이다. */
  date: string | null;
  /** 바뀐 날짜. `null`은 "오늘로" — 주소에서 `date`를 뗀다. */
  onChange: (next: string | null) => void;
}) {
  const coverage = useNewsCoverage();
  const today = todayIsoKst();
  const shown = date ?? today;

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // 바깥 클릭·ESC로 닫는다. 열려 있는 동안만 듣는다 — `AccountMenu`와 같은 방식이다.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      // 키보드로 닫았으면 포커스가 사라진 패널에 남는다 — 연 자리로 돌려준다.
      triggerRef.current?.focus();
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const previous = shiftDate(shown, -1);
  const next = shiftDate(shown, 1);
  const atToday = shown >= today;
  const hasAnyNews = (coverage.data?.days ?? []).some((day) => day.topicCount > 0);

  return (
    <div ref={rootRef} className="pointer-events-auto relative">
      {/*
        ⚠️ **줄의 폭을 좌측 지표 열에 맞춘다**(2026-09-17 오너 요청 — *"오늘의 헤드라인이랑 폭
        길이를 맞춰줘"*). 이 줄은 그 카드들 바로 위에 서므로 폭이 다르면 오른쪽 끝이 어긋나
        혼자 삐져나온 것처럼 보인다. `360px`은 `app/news/page.tsx`의 지표 열 `xl:max-w-[360px]`과
        같은 값이다 — **한쪽을 고치면 다른 쪽도 고친다.**

        좁은 화면에서는 뷰포트를 넘지 않게 줄인다. 콘텐츠 영역의 좌우 여백이 `px-4`라 양쪽 합이
        `2rem`이다.

        떠오르는 달력은 이 폭을 따르지 않는다 — 그쪽은 날짜 일곱 칸(252px)이 정하는 자기 크기가
        있고, 늘리면 칸 사이가 벌어져 달력으로 읽히지 않는다.
      */}
      <div
        className="glass flex w-[360px] max-w-[calc(100vw-2rem)] items-center gap-1 rounded-full p-1"
      >
        <button
          type="button"
          onClick={() => onChange(previous)}
          aria-label="하루 전"
          className={STEP_CLASS}
        >
          <ChevronLeft aria-hidden className="size-4" />
        </button>

        {/*
          달력을 여는 트리거이자 지금 보는 날짜다.

          ⚠️ **이름을 한 문자열로 만든다.** 접근 가능한 이름은 요소마다 앞뒤 공백을 떼고 이어
          붙이므로, 설명과 값을 두 요소로 나누면 `날짜 선택,2026-09-17`처럼 붙어 버린다. 그래서
          읽어 줄 말은 `sr-only` **하나**가 통째로 갖고, 눈에 보이는 날짜는 `aria-hidden`이다 —
          `aria-label`로 값을 덮는 것(`AGENTS.md §6`이 막는 것)과는 다르다: 값이 이름 안에 있다.
        */}
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((was) => !was)}
          aria-expanded={open}
          aria-haspopup="dialog"
          /* 남는 자리를 이 버튼이 먹고 날짜는 그 가운데에 선다 — 줄이 넓어져도 좌우가 비지 않는다. */
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full px-2.5 py-1
                     text-ink-dim transition-colors hover:bg-void-2 hover:text-ink"
        >
          <CalendarDays aria-hidden className="size-4" />
          <span className="sr-only">{`${OPEN_LABEL}, ${shown}`}</span>
          <span aria-hidden className="num text-xs">
            {shown}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChange(next)}
          disabled={atToday}
          aria-label="하루 뒤"
          className={STEP_CLASS}
        >
          <ChevronRight aria-hidden className="size-4" />
        </button>

        {/* 오늘이면 눌러도 갈 곳이 없다 — 숨기지 않고 비활성으로 두어 자리가 튀지 않게 한다. */}
        <Button
          variant="outline"
          size="xs"
          shape="pill"
          onClick={() => onChange(null)}
          disabled={date === null}
        >
          오늘로
        </Button>
      </div>

      {open && (
        <div
          /*
            떠 있는 층이다. **`main`이 `relative z-20`으로 쌓임 문맥을 만들므로**(`AGENTS.md §7`)
            이 `z-30`은 문서 전체의 내비 층이 아니라 `main` 안에서만 위에 선다 — 여기서 필요한
            것이 그것이다(옆의 지표 카드를 덮으면 된다). 계정 메뉴가 같은 값을 쓴다.
          */
          className="glass absolute left-0 top-full z-30 mt-2 w-fit rounded-2xl p-3"
        >
          <NewsCalendar
            coverage={coverage.data}
            date={date}
            onPick={(iso) => {
              onChange(iso);
              // 고른 뒤에도 떠 있으면 바뀐 화면을 보려고 한 번 더 치워야 한다.
              setOpen(false);
            }}
          />

          {/*
            커버리지를 못 받았으면 달력이 아무 날도 막지 않은 채 서 있다 — 그 사실을 여기서
            알린다. 달력을 이 안에 넣지 않는 것이 요점이다(001 FR-029 — 영역 하나가 죽어도
            나머지는 산다).
          */}
          <AreaState
            isPending={coverage.isPending}
            error={coverage.error}
            hasData={coverage.data !== undefined}
            onRetry={() => void coverage.refetch()}
            skeleton={<Skeleton className="mt-2 h-4 w-full" />}
          >
            {!hasAnyNews && <p className="mt-2 text-xs text-ink-faint">{NO_COVERAGE_MESSAGE}</p>}
          </AreaState>
        </div>
      )}
    </div>
  );
}

/** 브리핑 패널의 닫기 버튼과 같은 모양이다 — 이 화면의 아이콘 버튼은 그것 하나였다. */
const STEP_CLASS =
  "rounded-full px-2 py-1 text-ink-dim transition-colors hover:bg-void-2 hover:text-ink " +
  "disabled:opacity-50 disabled:hover:bg-transparent";
