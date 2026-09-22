"use client";

import type { ChartRange } from "@/api/stocks";
import { Chip } from "@/components/ui/Chip";

/**
 * 기간 탭 — `2W / 1M / 3M / 6M / 1Y` (T024 · 002 FR-009 · `spec/screens.md S5`).
 *
 * **기본값을 여기서 만들지 않는다.** `3M`은 계약 `ChartRange`의 `default:`이고
 * `api/stocks.ts`의 `DEFAULT_RANGE`가 그걸 옮겨 둔 유일한 자리다. 탭이 제 나름의 기본을
 * 들고 있으면 서버가 무엇을 줄지와 화면이 무엇을 강조할지가 갈린다.
 *
 * 칩 모양·`aria-pressed`·활성 대비 근거는 `Chip`이 갖는다 — 스크리너 탭 셋과 **같은 컴포넌트**다
 * (코드리뷰 2026-09-02에 두 벌이던 것을 합쳤다).
 *
 * **순서는 짧은 것부터이고, 백엔드 `PriceWindow.Range`의 선언 순서와 같다.** 두 곳이 어긋나면
 * 계약 밖 값을 보냈을 때 400이 돌려주는 `allowed: …`가 화면의 탭 순서와 다르게 읽힌다.
 *
 * **가장 짧은 칸이 `2W`인 이유**(2026-09-22 추가). 처음에는 `1W`로 넣었다가 화면을 보고
 * 두 주로 바꿨다 — 거래량 막대 폭이 봉 수에 반비례해서(`VolumeChart`) 5봉에서는 막대 하나가
 * 논리 폭의 14%를 차지해 추세가 아니라 블록으로 읽혔다. 10봉이면 1M(21봉)과 같은 결로 보인다.
 * 이동평균선은 어느 쪽이든 끊기지 않는다: 서버가 기간과 무관하게 선행 60거래일을 더 읽는다.
 */
const RANGES: readonly ChartRange[] = ["2W", "1M", "3M", "6M", "1Y"];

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
