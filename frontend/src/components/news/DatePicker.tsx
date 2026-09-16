"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { NewsCoverage } from "@/api/news";
import { AreaState } from "@/components/shell/AreaState";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatYmd } from "@/lib/format";
import { useNewsCoverage } from "@/lib/news";
import { dateOrNull, shiftDate, todayIsoKst } from "@/lib/newsDate";

/** 백필된 날이 하나도 없을 때(계약 — 두 배열이 비어 온다). 스펙에 문구가 없어 여기서 정했다 — 정정 요청 대상이다. */
export const NO_COVERAGE_MESSAGE = "볼 수 있는 과거 날짜가 아직 없습니다";

/**
 * 날짜 선택기 (009 US2 · FR-009·FR-010·FR-012·FR-014 · S27·S31).
 *
 * ```
 * [◀] [ 2020-03-13 ▾ ] [▶]  [오늘로]
 * 볼 수 있는 기간  [2020.02.03 ~ 2020.04.26 (84일)] [2022.02.07 ~ 2022.05.01 (84일)] [2026.06.10 ~ …]
 * ```
 *
 * <p><b>날짜를 들고 있지 않다.</b> 소유자는 URL 하나이고(`plan-serving.md §S7` · AGENTS.md §8) 이
 * 컴포넌트는 받은 값을 그리고 바뀐 값을 `onChange`로 돌려주기만 한다. `null`이 오늘이다 — 그때
 * 주소에 `date`가 없어야 하므로(FR-009) `오늘로`는 오늘 날짜가 아니라 `null`을 돌려준다.
 *
 * <p><b>달력은 `<input type="date">`다.</b> 달력을 직접 그리면 42칸의 포커스 이동·월 넘김·로케일을
 * 새로 짜야 하고 그것을 검증할 테스트가 함께 생긴다 — 브라우저 것이 이미 키보드·보조 기술에 맞춰져
 * 있다. 그 대가로 <b>날마다 색을 칠할 수 없다</b>(FR-010이 요구하는 "열람 가능 구간과 미생성 구간을
 * 눈으로 구분"). 그래서 구분은 두 자리에서 한다: ① `min`·`max`로 첫 백필일 이전과 내일 이후를
 * 막고, ② 아래에 <b>구간 목록</b>을 세워 어느 구간이 열려 있는지를 달력을 더듬지 않고 읽게 한다
 * (FR-014 — 창 셋이라 "언제부터"가 하나가 아니고 목록이다). 지금 보는 날짜가 미생성이면 가운데
 * 글자가 3급 색으로 내려가고, `◀ ▶`의 이름에 그 사실이 붙는다.
 *
 * <p><b>`◀ ▶`는 미생성 날짜로도 간다.</b> FR-013의 "선택할 수 없게 막는다"를 버튼을 죽이는 것으로
 * 이행하면 창 사이의 빈 구간(2020-04-27 ~ 2022-02-06)에서 `▶`가 멈춰 사용자는 다음 창까지 640번을
 * 누를 수도, 아예 넘어갈 수도 없게 된다. 주소로는 어차피 어느 날이든 닿으므로(FR-017) 막는 것은
 * 구멍이고, 도달한 뒤의 안내(`DayNotReadyNotice`)와 직전 날짜 유지(`useKeepPrepared`)가 진짜 장치다.
 * 창을 건너뛰는 길은 구간 칩이다.
 *
 * <p>`▶`만 오늘에서 막는다 — 내일은 어느 서버에도 없는 날이라 안내를 보일 이유조차 없다.
 *
 * <p>구간·미생성 판정의 원천은 `/api/news/coverage` 하나다(FR-008). 아직 안 왔거나 실패했으면
 * <b>막지 않는다</b> — 모른다고 못 가게 두면 서버가 아는 것을 화면이 가린다. 실패는 목록 자리에서만
 * 알린다(`AreaState` — 선택기 자체는 산다, 001 FR-029).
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

  const preparedDays = useMemo(
    () => new Set(coverage.data?.days.map((day) => day.date) ?? []),
    [coverage.data],
  );
  const known = coverage.data !== undefined;
  const isPrepared = (iso: string) => !known || preparedDays.has(iso);

  const previous = shiftDate(shown, -1);
  const next = shiftDate(shown, 1);
  const atToday = shown >= today;

  return (
    <div className="glass pointer-events-auto flex w-fit max-w-full flex-col items-center gap-2 rounded-2xl px-3 py-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(previous)}
          aria-label={stepLabel("하루 전", isPrepared(previous))}
          className={stepClass(isPrepared(previous))}
        >
          <ChevronLeft aria-hidden className="size-4" />
        </button>

        {/*
          `aria-label`이 값을 덮지 않는다 — 날짜 입력은 값 자체를 읽어 주므로(AGENTS.md §6) 이름만 준다.
          `scheme-dark`는 브라우저가 그리는 달력 아이콘·팝업을 다크 바탕에 맞추는 선언이다 — 없으면
          검정 아이콘이 `void` 위에서 보이지 않는다(색을 새로 만드는 것이 아니라 브라우저 UI의 모드다).
        */}
        <input
          type="date"
          aria-label="날짜"
          value={shown}
          min={coverage.data?.days[0]?.date}
          max={today}
          onChange={(event) => {
            // 비우거나 덜 친 값은 브라우저가 빈 문자열로 준다 — 그때는 주소를 건드리지 않는다.
            const picked = dateOrNull(event.target.value);
            if (picked !== null) onChange(picked);
          }}
          className={
            "num scheme-dark rounded-full bg-transparent px-2 py-1 text-sm transition-colors hover:bg-void-2 " +
            (isPrepared(shown) ? "text-ink" : "text-ink-faint")
          }
        />

        <button
          type="button"
          onClick={() => onChange(next)}
          disabled={atToday}
          aria-label={stepLabel("하루 뒤", isPrepared(next))}
          className={stepClass(isPrepared(next))}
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
          className="ml-1"
        >
          오늘로
        </Button>
      </div>

      <AreaState
        isPending={coverage.isPending}
        error={coverage.error}
        hasData={coverage.data !== undefined}
        onRetry={() => void coverage.refetch()}
        skeleton={<Skeleton className="h-5 w-64" />}
      >
        <CoverageRanges ranges={coverage.data?.ranges ?? []} shown={shown} onPick={onChange} />
      </AreaState>
    </div>
  );
}

/** 이름에 미생성 여부를 붙인다 — 색(3급)만으로 알리지 않는다(AGENTS.md §6). */
function stepLabel(base: string, prepared: boolean): string {
  return prepared ? base : `${base} · 준비되지 않은 날`;
}

/** 브리핑 패널의 닫기 버튼과 같은 모양이다 — 이 화면의 아이콘 버튼은 그것 하나였다. */
function stepClass(prepared: boolean): string {
  return (
    "rounded-full px-2 py-1 transition-colors hover:bg-void-2 hover:text-ink disabled:opacity-50 disabled:hover:bg-transparent " +
    (prepared ? "text-ink-dim" : "text-ink-faint")
  );
}

/**
 * 열람 가능 구간 목록 (FR-014 · S31). `YYYY.MM.DD ~ YYYY.MM.DD (N일)` — 날짜 표기는 `formatYmd`다.
 *
 * <p>칩을 누르면 그 구간의 <b>첫날</b>로 간다. 사건 창은 사건이 터지기 전 조용한 두 주에서 시작하므로
 * (스펙 US1 — "창은 사건이 터진 날보다 앞에서 시작한다") 첫날부터 넘겨 보는 것이 그 창을 읽는
 * 순서다. 지금 보는 날짜가 든 구간이 켜진다 — 그것이 "지금 어느 창 안에 있는가"의 답이다.
 */
function CoverageRanges({
  ranges,
  shown,
  onPick,
}: {
  ranges: NewsCoverage["ranges"];
  shown: string;
  onPick: (iso: string) => void;
}) {
  if (ranges.length === 0) {
    return <p className="text-xs text-ink-faint">{NO_COVERAGE_MESSAGE}</p>;
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <span id="news-coverage-label" className="text-xs text-ink-faint">
        볼 수 있는 기간
      </span>
      <ul aria-labelledby="news-coverage-label" className="flex flex-wrap items-center justify-center gap-1.5">
        {ranges.map((range) => (
          <li key={range.from}>
            <Chip
              size="compact"
              idle="outline"
              active={shown >= range.from && shown <= range.to}
              onClick={() => onPick(range.from)}
              className="num"
            >
              {formatYmd(range.from)} ~ {formatYmd(range.to)} ({range.days}일)
            </Chip>
          </li>
        ))}
      </ul>
    </div>
  );
}
