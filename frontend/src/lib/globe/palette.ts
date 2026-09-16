/**
 * 지구본이 읽는 색 토큰 (`screens.md §2-1` · AGENTS.md §1).
 *
 * **색은 `globals.css` 토큰에서만 읽는다.** 인라인 hex를 쓰면 §2-9 대비 검증이 무의미해진다.
 * 캔버스는 CSS 변수를 직접 못 읽으므로 `getComputedStyle`로 한 번 뽑아 캐시한다.
 *
 * `render.ts`에서 빼낸 이유는 소비자가 둘이 되었기 때문이다 — 별 배경(`starfield.ts`)도
 * `--color-star`를 읽는다.
 */

/** 토큰을 매 프레임 읽으면 60fps × `getComputedStyle`이다 — 강제 리플로가 걸린다. */
let palette: Record<string, string> | null = null;

/**
 * 팔레트가 몇 번째 판인가.
 *
 * 캔버스 그라디언트는 색을 굽고 나면 토큰이 바뀐 것을 모르므로, 그라디언트 캐시가 이 값을
 * 키에 넣어 테마 전환 시 함께 버려진다.
 */
let version = 0;

export const TOKENS = [
  "--color-globe",
  "--color-globe-lit",
  "--color-globe-shadow",
  "--color-globe-land",
  "--color-globe-land-lit",
  "--color-globe-target",
  "--color-void",
  "--color-globe-border",
  "--color-globe-atmosphere",
  "--color-star",
  "--color-line-faint",
  /*
   * ⚠️ **국가 식별색 다섯은 `render.ts`가 키를 조립해서 읽는다** (`--color-country-` + 나라 코드).
   * 조립된 키는 이 목록에 있어야만 값이 실린다 — 빠지면 `readPalette`가 `undefined`를 주고
   * `channels`가 그 자리에서 터진다(2026-09-15에 실제로 그렇게 나갔다).
   *
   * <p>정적으로 찾을 수 없는 참조이므로 <b>이 다섯 줄이 유일한 연결</b>이다. 나라가 늘면
   * 여기도 늘려야 하고, `palette.test.ts`가 계약의 나라 목록과 맞대 그것을 잡는다.
   */
  "--color-country-kr",
  "--color-country-us",
  "--color-country-cn",
  "--color-country-jp",
  "--color-country-de",
] as const;

export function readPalette(): Record<string, string> {
  if (palette) return palette;
  const style = getComputedStyle(document.documentElement);
  const read: Record<string, string> = {};
  for (const token of TOKENS) read[token] = style.getPropertyValue(token).trim();
  palette = read;
  return read;
}

/** 테마가 바뀌면 다시 읽게 한다. */
export function invalidatePalette(): void {
  palette = null;
  version += 1;
}

export function paletteVersion(): number {
  return version;
}

/**
 * 토큰 색의 알파에 비율을 곱한다.
 *
 * **그라디언트는 정지점마다 알파가 달라야 한다.** 그런데 사용자 정의 속성은
 * `getComputedStyle`이 **선언한 문자열 그대로** 돌려주므로(`#bcd6f7` 또는
 * `rgb(13 43 87 / 0.3)`) 알파만 손대려면 한 번 채널로 풀어야 한다.
 *
 * **색은 토큰이 갖고 비율만 코드가 정한다**(AGENTS.md §1). 그 비율의 진실은
 * `screens.md §2-8`의 불투명도 표다.
 */
export function alphaScale(token: string, ratio: number): string {
  const [r, g, b, a] = channels(token);
  return `rgb(${r} ${g} ${b} / ${a * ratio})`;
}

/** `#rgb` · `#rrggbb` · `#rrggbbaa` · `rgb(1 2 3 / .4)` · `rgba(1, 2, 3, 0.4)`를 받는다. */
export function channels(token: string): [number, number, number, number] {
  const value = token.trim();

  if (value.startsWith("#")) {
    const body = value.slice(1);
    // 짧은 표기는 각 자리를 두 번 쓴 것과 같다 — `#abc`는 `#aabbcc`다.
    const hex = body.length === 3 || body.length === 4 ? [...body].map((c) => c + c).join("") : body;
    return [
      parseInt(hex.slice(0, 2), 16) || 0,
      parseInt(hex.slice(2, 4), 16) || 0,
      parseInt(hex.slice(4, 6), 16) || 0,
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    ];
  }

  // `rgb()`와 `rgba()`, 공백 구분과 쉼표 구분이 이 한 줄로 함께 풀린다.
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}
