"use client";

import { Fragment, useRef, useState, type ReactNode } from "react";
import { formatYmd } from "@/lib/format";
import { Tooltip } from "@/components/ui/Tooltip";
import { nearestIndex } from "./chartScale";

/**
 * 차트 커서 — **가리킨 봉의 값을 말한다** (`screens.md S5` 정정 요청 ㉕).
 *
 * ```
 *              ┌──────────────────────┐
 *              │ 2026.09.02           │
 *          ●   │ 종가        $412.30  │
 *          ┆   │ MA20        $405.12  │
 *          ┆   │ MA60        $398.77  │
 *  ────────┆───└──────────────────────┘
 * ```
 *
 * <p>축({@link ./ChartAxis.ValueAxis})이 <b>대략 얼마인지</b>를 준다면 커서는 <b>정확히
 * 얼마인지</b>를 준다. 둘 다 없으면 차트는 모양만 보여 주는 그림이 된다.
 *
 * <h4>상태를 여기가 갖는 것이 의도다</h4>
 *
 * <p>커서 위치를 부모(`PriceChart`)가 들면 <b>포인터가 움직일 때마다 봉 250개가 다시
 * 그려진다</b> — `1Y` 구간의 `polyline` 좌표 문자열과 거래량 `rect` 250개가 전부 재계산된다.
 * 커서는 자기 자신만 다시 그리면 되므로 상태를 아래로 내렸다. 부모는 <b>움직이지 않는 것</b>
 * (봉마다의 초점 좌표)만 넘긴다.
 *
 * <h4>터치에서는 따라다니지 않는다</h4>
 *
 * <p>`pointermove`를 터치에서도 받으면 차트 위에서 <b>세로 스크롤이 막힌다</b>(`touch-action`을
 * 꺼야 좌표가 안정적으로 오기 때문이다). 가격 영역만 256px이라 그 자리에서 화면이 안 넘어가면
 * 페이지를 지나갈 수가 없다. 그래서 터치는 <b>탭</b>으로 읽는다 — 누른 봉에 커서가 서고,
 * 다른 곳을 탭하면 옮겨 간다.
 *
 * <h4>키보드로도 읽을 수 있다</h4>
 *
 * <p>호버로만 되는 정보는 <b>키보드·스크린리더 사용자에게는 없는 정보</b>다. `role="slider"`로
 * 두어 ←→로 봉을 옮기고, 옮길 때마다 `aria-valuetext`가 그 봉의 값을 읽어 준다 — 값이 바뀌는
 * 것을 보조 기술이 스스로 알리는 role이라 별도의 live 영역이 필요 없다.
 *
 * <p>⚠️ <b>툴팁 패널은 보조 기술에서 뺀다.</b> `children`을 노드로 넘겨(`ui/Tooltip`의 규칙)
 * 패널이 `aria-hidden`이 되게 한다 — `aria-valuetext`와 같은 말이라 이으면 두 번 읽힌다.
 */
export function ChartCursor({
  label,
  points,
  readout,
  valueText,
}: {
  /** 슬라이더의 이름. `가격` · `거래량`. */
  label: string;
  /** 봉마다의 초점 좌표(0~100%). 개수가 곧 봉 개수다. */
  points: readonly { xPct: number; yPct: number }[];
  /** 툴팁에 그릴 것. {@link ChartReadout}을 쓴다. */
  readout: (index: number) => ReactNode;
  /** 보조 기술이 읽을 한 줄. 툴팁과 **같은 값**을 말해야 한다. */
  valueText: (index: number) => string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const count = points.length;

  if (count === 0) return null;

  /** 포커스 전에는 마지막 봉(가장 최근)을 가리키는 것으로 둔다 — 빈 슬라이더는 없다. */
  const at = index ?? count - 1;

  const trackTo = (clientX: number) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    setIndex(nearestIndex((clientX - rect.left) / rect.width, count));
  };

  const step = (to: number) => setIndex(Math.min(Math.max(to, 0), count - 1));

  return (
    <div
      ref={boxRef}
      role="slider"
      tabIndex={0}
      aria-label={`${label} 값 읽기`}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={at}
      aria-valuetext={valueText(at)}
      className="absolute inset-0 cursor-crosshair rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-neon-blue"
      onPointerMove={(e) => {
        // 터치는 따라다니지 않는다 — 위 설명 참고. 탭은 아래 `onPointerDown`이 받는다.
        if (e.pointerType === "touch") return;
        trackTo(e.clientX);
      }}
      onPointerDown={(e) => trackTo(e.clientX)}
      onPointerLeave={() => {
        // 포커스가 여기 있으면 커서를 남긴다 — 마우스가 지나갔다고 키보드 자리를 뺏지 않는다.
        if (boxRef.current !== document.activeElement) setIndex(null);
      }}
      onFocus={() => setIndex((cur) => cur ?? count - 1)}
      onBlur={() => setIndex(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setIndex(null);
          return;
        }
        if (e.key === "ArrowLeft") step(at - 1);
        else if (e.key === "ArrowRight") step(at + 1);
        else if (e.key === "Home") step(0);
        else if (e.key === "End") step(count - 1);
        else return;
        // 화살표가 페이지를 스크롤하지 않게 — 여기서는 봉을 옮기는 키다.
        e.preventDefault();
      }}
    >
      {index !== null && (
        <>
          {/*
            세로 십자선. `pointer-events-none`이라 이 선 때문에 커서 추적이 끊기지 않는다
            (`AGENTS.md §7` — 위에 있다고 클릭까지 가져가지 않는다).
          */}
          <span
            aria-hidden
            style={{ left: `${points[index].xPct}%` }}
            className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-line-faint"
          />

          {/*
            초점 점 + 툴팁. 바깥 상자가 자리를 잡고 `ui/Tooltip`은 그 상자를 재서 붙는다 —
            안쪽을 `absolute`로 두면 상자가 0×0이 되어 툴팁만 왼쪽 끝에 뜬다(`TopicPin`과 같은 함정).
          */}
          <div
            style={{ left: `${points[index].xPct}%`, top: `${points[index].yPct}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          >
            <Tooltip open placement="top" variant="block" content={readout(index)}>
              {/* `ring-void`는 선 위에 점이 겹칠 때 점을 떼어 놓는다 — 색이 아니라 여백이다. */}
              <span className="block size-2 rounded-full bg-neon-blue ring-2 ring-void" />
            </Tooltip>
          </div>
        </>
      )}
    </div>
  );
}

/** 읽음창 한 줄. `tone`은 의미색이 필요한 줄에만(`lib/tone`을 지난 값). */
export type ReadoutRow = { label: string; value: string; tone?: string };

/**
 * 커서 읽음창의 내용 — 날짜 한 줄 + `라벨 / 값` 표.
 *
 * <p>`<dl>`로 둔다 — 라벨과 값이 한 쌍이라는 것이 마크업에 남는다(`MetricStrip`과 같은 판단).
 * 값은 오른쪽으로 몰아 `num`의 `tabular-nums`가 자릿수를 세로로 맞추게 한다.
 *
 * <p>날짜는 `formatYmd`다 — `1Y` 구간이 해를 넘기므로 `M/D`로는 어느 해인지 알 수 없다.
 */
export function ChartReadout({ date, rows }: { date: string; rows: readonly ReadoutRow[] }) {
  return (
    <>
      <p className="num text-xs text-ink-faint">{formatYmd(date)}</p>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map((row) => (
          <Fragment key={row.label}>
            <dt className="text-ink-faint">{row.label}</dt>
            <dd className={`num text-right ${row.tone ?? "text-ink"}`}>{row.value}</dd>
          </Fragment>
        ))}
      </dl>
    </>
  );
}
