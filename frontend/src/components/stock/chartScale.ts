/**
 * 차트 좌표 계산 — `PriceChart`(T025)와 `VolumeChart`(T026)가 공유한다.
 *
 * **파생 값은 계산하지 않는다.** `ma20`·`volumeAvg20`·`spike`는 서버가 이미 보내 준다
 * (`PriceWindow`·`VolumeRatio`, 002 T005·T007). 여기서 하는 일은 **숫자를 화면 좌표로 옮기는
 * 것**뿐이다 — 프론트가 평균을 다시 구하면 백엔드 정의(자기 제외 20거래일)와 조용히 갈라진다.
 *
 * ### 왜 고정 viewBox + `preserveAspectRatio="none"`인가
 *
 * 컨테이너 실제 폭을 재려면 `ResizeObserver`가 필요하고, 그러면 서버 렌더와 첫 클라이언트
 * 렌더의 폭이 달라 하이드레이션이 어긋난다(AGENTS.md §8). 대신 논리 폭 1000으로 그리고
 * 가로만 늘린다. 늘어나면 선이 굵어지는 문제는 각 선의 `vectorEffect="non-scaling-stroke"`가
 * 막는다 — 세로는 컨테이너 높이에 고정이라 늘어나지 않는다.
 */

import type { components } from "@/api/schema";

type Bar = components["schemas"]["Bar"];

/** 논리 폭. 실제 폭은 CSS가 정한다(`width: 100%`). */
export const VIEW_W = 1000;

/** 가격 영역 논리 높이 — `h-64`(256px). */
export const PRICE_H = 256;

/**
 * 거래량 영역 논리 높이 — `h-12`(48px). 가격의 **약 1/5**.
 *
 * <p>96px(`h-24`, 가격의 1/3)이었다. 2026-09-16에 절반으로 줄였다 — **아래 관련 뉴스와 참고
 * 지표를 화면 안으로 끌어올리려는 것**이다. 거래량은 급증한 날을 눈에 띄게 하는 것이 일이고
 * (FR-011) 그 판정은 막대 높이가 아니라 <b>20일 평균선과의 대비</b>가 만들므로, 세로를 줄여도
 * 읽히는 것이 줄지 않는다.
 *
 * <p><b>격자는 여전히 3줄이고 줄마다 값을 적는다</b>(FR-029). 48px에 12px 라벨 셋이면 줄
 * 간격이 24px이라 겹치지 않는다 — 더 줄이면 그 조항이 깨진다.
 *
 * <p>⚠️ CSS 높이(`h-12`)와 이 값이 **같아야 한다.** 다르면 축 라벨의 `top: %`가 격자 줄에서
 * 어긋난다(`ChartAxis.ValueAxis`).
 */
export const VOLUME_H = 48;

/**
 * 가격 영역 위아래 여백. 0이면 최고가·최저가 봉이 테두리에 붙어 잘린 것처럼 보인다.
 * 거래량은 축이 0에서 시작하므로 아래 여백이 필요 없다.
 */
export const PRICE_PAD = 8;

/**
 * 봉 `i`의 x 좌표. **간격은 거래일 기준으로 균등하다** — 달력 기준으로 벌리면 주말·휴장일마다
 * 빈 구간이 생기고, 봉 개수가 같은데 종목마다 차트 밀도가 달라진다.
 */
export function xAt(i: number, count: number): number {
  if (count <= 1) return VIEW_W / 2;
  return (i / (count - 1)) * VIEW_W;
}

/**
 * 값 배열의 최소·최대. 전부 null이면 `null`.
 * 여러 계열(종가·MA20·MA60)이 한 축을 쓰므로 호출자가 모아서 넘긴다.
 */
export function extent(values: readonly (number | null)[]): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === Infinity) return null;
  // 평평한 계열(전 구간 같은 값)은 높이 0이 되어 선이 사라진다. 최소 폭을 준다.
  if (min === max) return { min: min - 1, max: max + 1 };
  return { min, max };
}

/**
 * `[min, max]` → `[height, 0]`. SVG는 y가 아래로 자라므로 뒤집는다.
 *
 * **`span`을 0으로 두지 않는다.** `extent`가 평평한 계열을 ±1로 넓혀 주지만, `VolumeChart`처럼
 * **`min`을 직접 0으로 갈아끼우는 호출자**는 그 보호를 지나쳐 버린다. `span === 0`이면 좌표가
 * 전부 `NaN`이 되고 차트가 조용히 빈 화면이 된다 — 예외도 안 나고 로그도 없다.
 * 지금 도달 경로는 없지만(거래량은 음수가 없어 `max === 0`이 안 나온다) 호출자가 하나 늘 때
 * 다시 확인해야 하는 종류의 안전이라 여기서 막는다.
 */
export function makeYScale(min: number, max: number, height: number): (v: number) => number {
  const span = max - min || 1;
  return (v) => height - ((v - min) / span) * height;
}

/**
 * 막대의 좌변 x. `xAt`이 준 중심에서 폭의 절반을 뺀 뒤 **뷰박스 안으로 밀어 넣는다.**
 *
 * `xAt(0, n)`은 0이고 `xAt(n-1, n)`은 `VIEW_W`다. 그래서 그대로 중심에 놓으면 첫 막대는
 * `x = -barWidth/2`, 마지막 막대의 우변은 `VIEW_W + barWidth/2`가 되어 **양쪽 끝 막대만
 * 폭이 절반으로 잘린다**(`<svg>`가 기본 `overflow: hidden`이다). 3M(약 60봉)에서 첫날과
 * 마지막날 막대가 눈에 띄게 얇아진다 — 데이터가 아니라 그리기가 만든 거짓이다.
 *
 * 밀어 넣는 양은 `barWidth/2`(1000 중 약 6)라 다른 봉과의 정렬은 사실상 그대로다.
 */
export function barX(i: number, count: number, barWidth: number): number {
  const centered = xAt(i, count) - barWidth / 2;
  return Math.min(Math.max(centered, 0), VIEW_W - barWidth);
}

/**
 * 연속한 non-null 구간마다 `polyline`용 좌표 문자열을 하나씩 만든다.
 *
 * **null을 건너뛰고 이어 그리지 않는다** (FR-010: *"거래일이 부족한 선은 그리지 않는다"*).
 * 이어 버리면 MA60이 없는 앞 구간과 있는 뒤 구간이 한 직선으로 연결돼, **계산된 적 없는
 * 이동평균이 화면에 그려진다.** 상장 60거래일 미만 종목에서 특히 위험하다.
 *
 * 길이 1짜리 구간은 버린다 — 점 하나짜리 `polyline`은 아무것도 그리지 않고, 여기에 점을
 * 찍으면 선이 아니라 잡티로 보인다. 실제로는 선행 부족 구간이 앞에 몰려 있어 잘 생기지 않는다.
 */
export function polylineSegments(
  values: readonly (number | null)[],
  toY: (v: number) => number,
): string[] {
  const out: string[] = [];
  let run: string[] = [];

  const flush = () => {
    if (run.length >= 2) out.push(run.join(" "));
    run = [];
  };

  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      flush();
      return;
    }
    run.push(`${xAt(i, values.length).toFixed(2)},${toY(v).toFixed(2)}`);
  });
  flush();

  return out;
}

/**
 * 가격 세 계열이 **함께 쓰는** y 범위 — 종가 · MA20 · MA60.
 *
 * <p>축 눈금({@link ../ChartAxis.ValueAxis})과 선({@link ../PriceChart.PriceChart})이 <b>같은 범위를
 * 봐야 한다.</b> 각자 `extent`를 부르면 한쪽이 계열 하나를 빠뜨렸을 때 <b>눈금이 가리키는 값과
 * 선의 높이가 어긋난다</b> — 축이 있는데 틀린 축은 없느니만 못하다. 그래서 "무엇을 모아
 * 넘기는가"까지 이 함수가 갖는다.
 *
 * <p>종가만으로 잡으면 이동평균이 위아래로 삐져나간다. 그래서 셋을 모은다.
 */
export function priceExtent(bars: readonly Bar[]): { min: number; max: number } | null {
  return extent([
    ...bars.map((b) => b.close),
    ...bars.map((b) => b.ma20),
    ...bars.map((b) => b.ma60),
  ]);
}

/**
 * 거래량 축의 위 끝 — 막대와 20일 평균선 중 큰 쪽.
 *
 * <p><b>아래 끝은 언제나 0이다</b>(`VolumeChart` 참고) — 최솟값에서 시작하면 100만 주와
 * 110만 주가 1:10으로 보인다. 그래서 `min`을 돌려주지 않는다: 돌려주면 호출부가 그것을 쓸 수
 * 있게 되고, 쓰는 순간 막대 길이의 비율이 거짓이 된다.
 *
 * <p>⚠️ <b>{@link extent}를 쓰지 않는다.</b> 그 함수는 평평한 계열(전 구간 같은 값)을 ±1로
 * 넓혀 높이 0을 막는데, 여기서는 그 보호가 필요 없고(축이 0에서 시작하므로 `span`은 `max`다)
 * <b>넓힌 값이 그대로 축 눈금에 적힌다</b> — 전 구간 100주인 종목의 축 맨 위가 `101`이 된다.
 * 눈금은 실제 값이어야 한다.
 */
export function volumeMax(bars: readonly Bar[]): number | null {
  let max = -Infinity;
  for (const bar of bars) {
    for (const v of [bar.volume, bar.volumeAvg20]) {
      if (v === null || !Number.isFinite(v)) continue;
      if (v > max) max = v;
    }
  }
  return max === -Infinity ? null : max;
}

/**
 * 격자 줄에 붙일 값들 — **위에서 아래로**.
 *
 * `lines`는 `ChartGrid`에 넘기는 것과 같은 수여야 한다. 줄은 `gridY`가, 값은 여기가 정하고
 * 둘 다 `i`를 같은 순서로 센다 — 그래서 `values[i]`가 `gridY(i)` 줄의 값이다.
 *
 * 맨 위가 `max`, 맨 아래가 `min`이다(SVG y는 아래로 자란다).
 */
export function axisTicks(min: number, max: number, lines: number): number[] {
  if (lines <= 1) return [max];
  return Array.from({ length: lines }, (_, i) => max - ((max - min) / (lines - 1)) * i);
}

/** `xAt`을 **백분율**로. 커서·날짜 눈금처럼 SVG 밖 HTML이 자리를 잡을 때 쓴다. */
export function xPct(i: number, count: number): number {
  if (count <= 1) return 50;
  return (i / (count - 1)) * 100;
}

/** `[min, max]` 안에서 `value`의 **백분율 높이**. 0%가 위(`max`), 100%가 아래(`min`)다. */
export function yPct(value: number, min: number, max: number, height: number, pad = 0): number {
  const toY = makeYScale(min, max, height - pad * 2);
  return ((toY(value) + pad) / height) * 100;
}

/**
 * 커서가 가리키는 봉 — 플롯 폭에 대한 **가로 비율**(0~1)을 인덱스로 바꾼다.
 *
 * `xAt`의 역이다: 봉은 `0`과 `VIEW_W`를 양 끝으로 균등 분할돼 있으므로 반올림하면 가장 가까운
 * 봉이 나온다. 범위 밖(플롯 밖으로 조금 나간 포인터)은 양 끝으로 붙인다 — 커서가 사라졌다
 * 나타나는 것보다 끝 봉에 붙어 있는 편이 읽기 쉽다.
 */
export function nearestIndex(ratio: number, count: number): number {
  if (count <= 1) return 0;
  const i = Math.round(ratio * (count - 1));
  return Math.min(Math.max(i, 0), count - 1);
}
