"use client";

import type { ChartRange } from "@/api/stocks";

/**
 * 기간 탭 — `1M / 3M / 6M / 1Y` (T024 · 002 FR-009 · `spec/screens.md S5`).
 *
 * **기본값을 여기서 만들지 않는다.** `3M`은 계약 `ChartRange`의 `default:`이고
 * `api/stocks.ts`의 `DEFAULT_RANGE`가 그걸 옮겨 둔 유일한 자리다. 탭이 제 나름의 기본을
 * 들고 있으면 서버가 무엇을 줄지와 화면이 무엇을 강조할지가 갈린다.
 *
 * ### 왜 `aria-pressed`인가
 *
 * 이건 내비게이션이 아니라 **같은 화면을 다시 그리는 토글 묶음**이다. `aria-current="page"`는
 * 현재 페이지를 가리키는 말이라 여기서는 거짓말이 되고, `role="tab"`은 `tabpanel`과
 * `aria-controls` 짝이 필요한데 차트는 별도 패널이 아니다. 눌린 버튼이라고 말하는 게 정확하다.
 *
 * 활성 배경은 `neon-blue` + **흰 글자**다 — 검정은 2.33:1로 AA 미달이다(§2-9).
 */
const RANGES: readonly ChartRange[] = ["1M", "3M", "6M", "1Y"];

export function RangeTabs({
  value,
  onChange,
}: {
  value: ChartRange;
  onChange: (range: ChartRange) => void;
}) {
  return (
    <div role="group" aria-label="차트 기간" className="flex gap-1">
      {RANGES.map((range) => {
        const active = range === value;
        return (
          <button
            key={range}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(range)}
            className={`num rounded-full px-3 py-1 text-xs transition-colors ${
              active
                ? "bg-neon-blue text-white"
                : "text-ink-dim hover:bg-void-2 hover:text-ink"
            }`}
          >
            {range}
          </button>
        );
      })}
    </div>
  );
}
