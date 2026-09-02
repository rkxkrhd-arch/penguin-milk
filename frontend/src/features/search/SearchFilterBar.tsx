"use client";

import { INDUSTRY_LABEL } from "@/lib/industry";
import { COUNTRY_LABEL, COUNTRY_ORDER } from "@/lib/country";
import {
  PERIODS,
  type SearchCountry,
  type SearchFilterState,
  type SearchIndustry,
} from "@/lib/search";

/**
 * 검색 필터 — 006 US2(FR-005·FR-014).
 *
 * <p>기간 4 · 국가 6(전체 + 5개국) · 업종 7(전체 + 6업종). <b>전부 조합 가능하고 기본 전체</b>다.
 *
 * <h2>라벨을 여기서 타이핑하지 않는다</h2>
 * 기간은 `PERIODS`(계약 enum과 1:1), 국가는 `COUNTRY_LABEL`, 업종은 002가 이미 쓰는
 * `INDUSTRY_LABEL`에서 온다. 같은 업종을 결과 행에서는 `반도체`, 필터에서는 `반도체 산업`으로
 * 부르면 사용자는 서로 다른 것으로 읽는다(`lib/industry.ts`가 경고하는 상황).
 *
 * <h2>`select`가 아니라 칩인 이유</h2>
 * 세 줄 모두 선택지가 7개 이하이고, <b>지금 무엇이 걸려 있는지가 항상 보여야 한다</b>(FR-005 —
 * 조합 가능). `select`는 접히므로 세 개를 겹쳐 걸었을 때 상태를 읽으려면 세 번 열어 봐야 한다.
 *
 * <h2>종목 스코프는 여기 없다</h2>
 * 진입 시에만 걸리는 값이라 <b>고르는</b> 컨트롤이 아니다(FR-014). 해제 버튼은 그 스코프가
 * 실제로 걸려 있을 때만 의미가 있어 {@link SearchScreen}이 결과 위에 따로 보여 준다.
 */
export function SearchFilterBar({
  filters,
  onChange,
}: {
  filters: SearchFilterState;
  onChange: (next: SearchFilterState) => void;
}) {
  return (
    <div className="flex flex-col gap-2" data-testid="search-filters">
      {/*
        기간을 바꾸면 `date`를 지운다. 서버는 date가 period를 이기므로(계약 §7), 남겨 두면
        사용자가 `1주`를 눌렀는데 화면은 여전히 그 하루만 보여 준다 — 필터가 안 먹는 것으로 읽힌다.
      */}
      <FilterRow
        label="기간"
        options={PERIODS}
        selected={filters.date ? null : filters.period}
        allValue="all"
        onSelect={(value) => onChange({ ...filters, period: value ?? "all", date: null })}
      />

      <FilterRow
        label="국가"
        options={COUNTRY_ORDER.map((code) => ({ value: code, label: COUNTRY_LABEL[code] }))}
        selected={filters.country}
        onSelect={(value) => onChange({ ...filters, country: value as SearchCountry | null })}
      />

      <FilterRow
        label="업종"
        options={Object.entries(INDUSTRY_LABEL).map(([value, label]) => ({ value, label }))}
        selected={filters.industry}
        onSelect={(value) => onChange({ ...filters, industry: value as SearchIndustry | null })}
      />
    </div>
  );
}

/**
 * 한 줄 = 한 필터. <b>`전체`가 항상 첫 칩</b>이다 — 되돌릴 방법이 같은 줄에 있어야 사용자가
 * 갇히지 않는다.
 *
 * <p>기간의 "전체"는 계약 값({@code all})이라 {@code options}에 이미 있고, 국가·업종의 "전체"는
 * <b>파라미터를 안 보내는 것</b>이라 값이 없다({@code null}). 그 차이를 {@code allValue}로 받아
 * 여기서 흡수한다 — 세 줄이 같은 컴포넌트를 쓰는 값어치가 그것이다.
 *
 * @param allValue 기간처럼 "전체"에도 계약 값이 있는 경우 그 값. 국가·업종은 넘기지 않는다
 * @param selected 지금 걸린 값. {@code null}이면 <b>아무 칩도 활성이 아니다</b> — 날짜가 걸려
 *     기간이 무시되는 상태를 그렇게 표현한다(그때 `전체`를 켜 두면 전체 기간으로 보여 거짓말이 된다)
 */
function FilterRow<T extends string>({
  label,
  options,
  selected,
  allValue,
  onSelect,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  selected: T | null;
  allValue?: T;
  onSelect: (value: T | null) => void;
}) {
  const chips: { value: T | null; label: string }[] = allValue
    ? options.map((option) => ({ value: option.value, label: option.label }))
    : [{ value: null, label: "전체" }, ...options.map((o) => ({ value: o.value, label: o.label }))];

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="w-8 shrink-0 text-xs text-ink-dim">{label}</span>
      {chips.map((chip) => {
        const active = selected === chip.value;
        return (
          <button
            key={chip.value ?? "all"}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(chip.value)}
            className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
              active
                ? "border-neon-blue bg-neon-blue/15 text-ink"
                : "border-line-faint text-ink-dim hover:text-ink"
            }`}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}
