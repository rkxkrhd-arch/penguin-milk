"use client";

import { useFx } from "@/lib/fx";
import { FX_UNAVAILABLE_MESSAGE } from "./FxUnavailable";
import { formatHhmm, formatRate } from "@/lib/format";
import { StaleFxBadge } from "./StaleFxBadge";

/**
 * FR-015 — `오늘의 기준환율 ₩1,3xx.xx · 고시 HH:MM` (T055).
 *
 * <h2>자리가 둘이다</h2>
 *
 * | `layout` | 어디 | 모양 |
 * | --- | --- | --- |
 * | `inline` | S8 랭킹 헤더 | 한 줄. 다른 머리글과 나란히 선다 |
 * | `stack` | S5·S6 종목 목록 위 환율 카드(`stock/FxCard`) | 라벨·고시 시각이 왼쪽에 쌓이고 **값이 두 줄 높이로 오른쪽** · 지연 경고는 제 줄 |
 *
 * <p><b>배치만 둘이고 규칙은 하나다.</b> 카드 쪽이 자기 `useFx()`를 부르고 자기 문구를 갖게
 * 두면 같은 환율이 두 곳에서 다른 말을 할 수 있다. 문구 상수(`FX_UNAVAILABLE_MESSAGE`)와
 * 지연 경고(`StaleFxBadge`)를 함께 쓰는 것도 같은 이유다.
 *
 * <h2>카드에서는 값을 키운다 (2026-09-16 요청)</h2>
 *
 * 인라인일 때는 3급이라 전부 `text-xs text-ink-faint`다(§2-9에서 4.93:1 확인). 카드는 제
 * 자리를 가진 만큼 <b>값만</b> 키운다 — 라벨과 고시 시각을 왼쪽에 쌓고, 숫자가 그 둘을 합친
 * 높이(38px)로 오른쪽에 선다. 색도 `ink-faint`에서 `text-ink`로 두 단계 올렸다(오너 요청).
 * 라벨과 고시 시각은 3급 그대로라 값만 눈에 걸린다.
 *
 * <h2>지연은 카드에서 제 줄을 갖는다</h2>
 *
 * 인라인에서는 `StaleFxBadge`가 값 옆에 붙는데, 280px 카드에서는 그 줄이 접히면서 경고가
 * 숫자 사이에 끼어 <b>눈에 걸리지 않았다.</b> 카드에서는 줄을 따로 준다(2026-09-16 요청).
 */
export function FxRateLabel({ layout = "inline" }: { layout?: "inline" | "stack" }) {
  const { fx, unavailable, stale, isLoading } = useFx();

  if (isLoading) return <span className="text-xs text-ink-faint">기준환율 불러오는 중</span>;
  // 문구는 `FxUnavailable`이 갖는다 — 금액 자리와 이 줄이 다른 말을 하면 안 된다(T056).
  if (unavailable || !fx)
    return <span className="text-xs text-ink-faint">{FX_UNAVAILABLE_MESSAGE}</span>;

  if (layout === "stack") {
    return (
      <div>
        {/*
          **값이 두 줄 높이를 차지한다** (2026-09-16 요청). 라벨과 고시 시각이 왼쪽에 쌓이고
          숫자가 그 둘을 합친 높이(38px)로 오른쪽에 선다 — 카드에서 먼저 읽히는 것이 숫자다.

          **높이를 정하는 것은 글자 크기가 아니라 `leading`이다** — 임의 크기는 줄 높이를
          따라오지 않으므로 둘을 함께 적는다.

          **글자는 24px이고 줄 상자는 38px 그대로다.** 280px 카드의 안쪽이 246px이라 값이
          커지면 라벨이 접힌다 — 32px에서 값이 173px을 먹어 65px만 남고 `오늘의 기준환율`은
          76px을 요구해 두 줄이 됐다(실측). 24px이면 값이 130px 남짓이라 라벨이 한 줄에 선다.

          ⚠️ **`leading`을 따라 줄이지 않는다.** 값이 라벨·고시 시각 두 줄과 같은 높이를
          차지하는 것이 이 배치의 요구였다(2026-09-16). 글자만 작아지고 상자는 그대로다.
        */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-ink-faint">오늘의 기준환율</p>
            <p className="num mt-0.5 text-xs text-ink-faint">고시 {formatHhmm(fx.asOf)}</p>
          </div>
          <span className="num shrink-0 text-[24px] leading-[38px] font-bold text-ink">
            {formatRate(fx.rate)}
          </span>
        </div>
        {stale && (
          <p className="mt-2">
            <StaleFxBadge />
          </p>
        )}
      </div>
    );
  }

  return (
    <span className="num inline-flex items-center gap-2 text-xs text-ink-faint">
      <span>
        오늘의 기준환율 {formatRate(fx.rate)} · 고시 {formatHhmm(fx.asOf)}
      </span>
      {stale && <StaleFxBadge />}
    </span>
  );
}
