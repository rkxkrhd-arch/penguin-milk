"use client";

import type { ChartRange } from "@/api/stocks";
import { Chip } from "@/components/ui/Chip";

/**
 * 기간 탭 — `1M / 3M / 6M / 1Y` (T024 · 002 FR-009 · `spec/screens.md S5`).
 *
 * **기본값을 여기서 만들지 않는다.** `3M`은 계약 `ChartRange`의 `default:`이고
 * `api/stocks.ts`의 `DEFAULT_RANGE`가 그걸 옮겨 둔 유일한 자리다. 탭이 제 나름의 기본을
 * 들고 있으면 서버가 무엇을 줄지와 화면이 무엇을 강조할지가 갈린다.
 *
 * 칩 모양·`aria-pressed`·활성 대비 근거는 `Chip`이 갖는다 — 스크리너 탭 셋과 **같은 컴포넌트**다
 * (코드리뷰 2026-09-02에 두 벌이던 것을 합쳤다).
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
      {RANGES.map((range) => (
        <Chip key={range} size="xs" active={range === value} onClick={() => onChange(range)}>
          {range}
        </Chip>
      ))}
    </div>
  );
}
