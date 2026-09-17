import type { ReactNode } from "react";
import { gridY } from "./ChartGrid";
import { formatYmd } from "@/lib/format";
import { xPct } from "./chartScale";

/**
 * 차트 축 — **격자에 값을 붙인다** (`screens.md S5` 정정 요청 ㉕ · `spec/screens.md §2-4`).
 *
 * <h4>왜 필요했나</h4>
 *
 * 002는 격자만 그리고 눈금을 그리지 않았다. 그래서 <b>선이 어디쯤 있는지는 보이는데 얼마인지는
 * 알 수 없었다</b> — 헌법 II가 1급으로 올려 둔 차트가 정작 값을 말하지 않는 상태였다.
 * `screens.md S5`의 차트 표에 축 항목이 없어서 생긴 빈칸이다. 정정 요청(002
 * `contracts/README.md` 요청 ㉕)은 2026-09-17에 닫혔고, 이 컴포넌트가 그 판단을 담는다.
 *
 * <h4>왜 SVG 밖 HTML인가</h4>
 *
 * 차트 SVG는 `preserveAspectRatio="none"`으로 <b>가로만 늘어난다</b>(`chartScale` 참고).
 * 그 안에 `<text>`를 넣으면 글자가 함께 늘어나 종목마다 다른 폭으로 찌그러진다 — 선은
 * `vectorEffect`가 막지만 글자에는 그런 장치가 없다. 토픽 핀을 HTML 오버레이로 둔 것과 같은
 * 이유다(`TopicPin`).
 *
 * <h4>줄과 숫자는 같은 계산을 지난다</h4>
 *
 * 세로 자리는 `ChartGrid`의 {@link gridY}, 가로 자리는 `chartScale`의 {@link xPct}다.
 * 여기서 다시 계산하지 않는다 — 격자와 눈금이 몇 px 어긋나는 종류의 버그는 스크린샷으로만
 * 보이고 테스트로는 안 잡힌다.
 */

/**
 * 눈금 칸의 폭. **가격·거래량·날짜·스켈레톤이 같은 값을 써야** 두 플롯의 x가 맞는다.
 *
 * `w-14`(56px)는 가장 긴 눈금인 `₩536,196`·`$412.30`이 `text-xs`에서 들어가는 폭이다.
 * 더 좁히면 여섯 자리 원화가 줄바꿈되고, 넓히면 모바일(326px)에서 플롯이 그만큼 좁아진다.
 */
const AXIS_COL = "w-14 shrink-0";

/**
 * 눈금 칸 + 플롯 한 줄.
 *
 * <p>플롯 열이 `relative`인 것은 <b>차트 위에 얹히는 것들</b>(토픽 핀 레인 · 커서 오버레이)이
 * 여기를 기준으로 자리를 잡기 때문이다. 눈금 칸이 그 상자 <b>밖에</b> 있어야 핀의 `left: %`가
 * 봉과 맞는다 — 안에 두면 눈금 폭만큼 전부 오른쪽으로 밀린다.
 *
 * <p>`axis`가 없으면 <b>같은 폭의 빈 칸</b>이 선다. 스켈레톤과 봉 0개인 응답이 그 경우다 —
 * 값은 없지만 플롯의 왼쪽 끝은 도착 전후로 같은 자리에 있어야 한다(FR-028).
 */
export function ChartAxisRow({ axis, children }: { axis?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      {axis ?? <div aria-hidden className={AXIS_COL} />}
      <div className="relative min-w-0 grow">{children}</div>
    </div>
  );
}

/**
 * 세로축 눈금 — 격자 줄마다 값 하나. `values[i]`가 `i`번째 줄의 값이다(위에서 아래로).
 *
 * <p><b>보조 기술에서는 뺀다.</b> 숫자 다섯 개가 맥락 없이 읽히면 소음이고, 같은 정보를 두
 * 경로가 이미 준다 — 차트의 `role="img"` 이름이 <b>구간의 최저~최고</b>를 말하고, 커서
 * ({@link ./ChartCursor.ChartCursor})가 <b>봉 하나하나의 정확한 값</b>을 말한다. 눈금은 그
 * 둘을 눈으로 잇는 장치다.
 *
 * <p>`values`가 비면 아무것도 그리지 않는다 — 통화를 아직 모를 때다(`formatLocalPrice`).
 * 칸은 남으므로 값이 도착해도 플롯 폭이 움직이지 않는다.
 *
 * <p>⚠️ <b>맨 위·맨 아래 눈금은 안쪽으로 붙인다.</b> 가운데 정렬로 두면 거래량 축처럼 여백이
 * 없는(`pad = 0`) 플롯에서 위아래로 각 6px씩 삐져나가 <b>위로는 `거래량` 라벨과, 아래로는
 * 범례와 겹친다.</b> 붙여 두면 라벨의 한쪽 변이 격자 줄에 정확히 닿아 어느 줄의 값인지가
 * 오히려 더 분명하다. 가로축의 양 끝 날짜도 같은 처리를 한다.
 */
export function ValueAxis({
  values,
  lines,
  height,
  pad = 0,
  className,
}: {
  /** 위에서 아래로. 개수는 `lines`와 같아야 한다(`chartScale.axisTicks`가 그렇게 만든다). */
  values: readonly string[];
  lines: number;
  /** 논리 높이 — `PRICE_H` 또는 `VOLUME_H`. */
  height: number;
  pad?: number;
  /** 플롯과 같은 높이(`h-64` · `h-12`). 이게 맞아야 백분율 자리가 줄과 겹친다. */
  className: string;
}) {
  return (
    <div aria-hidden className={`relative ${AXIS_COL} ${className}`}>
      {values.map((value, i) => (
        <span
          key={i}
          /*
           * 인라인 `style`의 허용된 예외 — **데이터가 정하는 기하**다(`AGENTS.md §0`).
           * 줄 수와 여백이 런타임에 정해지므로 Tailwind 임의값으로는 쓸 수 없다.
           */
          style={{ top: `${(gridY(i, lines, height, pad) / height) * 100}%` }}
          className={`num absolute right-0 text-xs leading-none text-ink-faint ${edgeShiftY(i, values.length)}`}
        >
          {value}
        </span>
      ))}
    </div>
  );
}

/**
 * 가로축 눈금 — 날짜.
 *
 * <p><b>봉을 전부 적지 않는다.</b> `1Y`는 약 250봉이라 다 적으면 글자가 겹쳐 아무것도 안 읽힌다.
 * 양 끝을 포함해 균등하게 {@link TICKS}개만 고른다 — 첫 봉과 마지막 봉이 언제인지가 구간을
 * 읽는 데 가장 중요한 두 값이라 <b>양 끝은 반드시 들어간다.</b>
 *
 * <p>봉이 눈금 수보다 적으면 인덱스가 겹치므로 중복을 걷어낸다(`1M`이 휴장으로 4봉인 경우).
 *
 * <p>양 끝 라벨은 <b>안쪽으로 붙인다</b> — 가운데 정렬(`-translate-x-1/2`)로 두면 첫 라벨의
 * 왼쪽 절반이 눈금 칸을 침범하고 마지막 라벨의 오른쪽 절반이 플롯 밖으로 나간다.
 */
export function DateAxis({ dates }: { dates: readonly string[] }) {
  const indices = tickIndices(dates.length);
  if (indices.length === 0) return null;

  return (
    <div aria-hidden className="relative h-4">
      {indices.map((index, nth) => (
        <span
          key={index}
          style={{ left: `${xPct(index, dates.length)}%` }}
          className={`num absolute top-0 text-xs leading-none text-ink-faint ${edgeShift(nth, indices.length)}`}
        >
          {formatYmd(dates[index])}
        </span>
      ))}
    </div>
  );
}

/** 가로축에 적을 날짜 수. 1440px 차트 열(1000px)에서 `2026.09.02` 다섯 개가 겹치지 않는 상한이다. */
const TICKS = 5;

function tickIndices(count: number): number[] {
  if (count === 0) return [];
  if (count === 1) return [0];
  const step = (count - 1) / (Math.min(TICKS, count) - 1);
  return [...new Set(Array.from({ length: Math.min(TICKS, count) }, (_, i) => Math.round(i * step)))];
}

/** 클래스를 문자열로 조립하지 않는다(`AGENTS.md §1`) — 셋을 그대로 적어 둔다. */
function edgeShift(nth: number, total: number): string {
  if (nth === 0) return "translate-x-0";
  if (nth === total - 1) return "-translate-x-full";
  return "-translate-x-1/2";
}

/** 세로축의 같은 규칙. 맨 위는 줄 아래로, 맨 아래는 줄 위로 붙는다. */
function edgeShiftY(nth: number, total: number): string {
  if (nth === 0) return "translate-y-0";
  if (nth === total - 1) return "-translate-y-full";
  return "-translate-y-1/2";
}
