/**
 * 지구본의 빛 (`screens.md §2-8` · 005 FR-028).
 *
 * **왜 이 파일이 있나.** 배경과 구체가 **같은 방향의 빛**을 봐야 한다. 층이 넷인데 방향이
 * 층마다 다르면 입체감이 아니라 얼룩이 된다. 그래서 방향과 각 층의 기하를 여기 한 곳에 둔다.
 *
 * **왜 순수 함수인가.** `panelInset`·`degPerPx`와 같은 이유다 — 배선 안에 두면 테스트가
 * 닿지 않는데, 이 값들은 한 줄이 틀려도 화면이 멀쩡해 보인다.
 *
 * <p>배경의 광원 기울기(층 ①)만 여기 없다. 그것은 움직이지 않으므로 `globals.css`가 `body`에
 * 깔고, 방향만 아래 `LIGHT_DIR`과 같게 맞춰 두었다.
 */

/**
 * 광원 방향 — **좌상단**. 구체 반지름에 곱해 쓰는 비율이다.
 *
 * 2026-09-04 이전 코드도 같은 값으로 하이라이트를 놓고 있었으므로 방향은 바뀌지 않았다.
 * 바뀐 것은 이 방향을 배경과 후광까지 함께 쓰게 만든 것이다.
 */
export const LIGHT_DIR = { x: -0.35, y: -0.35 } as const;

/**
 * 밝은 쪽 흰빛 상한의 **비율**. 절대값은 `--color-globe-lit`(흰빛 75%)이 갖는다.
 *
 * **75%인 것이 이 설계의 핵심이다.** 그 값에서 가장 밝은 지점이 `#eef5fd`가 되어 배경
 * `#f2f6fd`와 명도가 거의 같아진다 — **밝은 쪽 경계가 배경에 녹아들고 어두운 쪽만 톤으로
 * 남는다.** 55%였을 때는 구체의 모든 지점이 배경보다 어두워서(가장 밝은 지점이 배경과
 * 1.09:1) 밝은 종이 위에 얹힌 원판으로 보였다.
 */
export const LIT_TOP = 1;
/** 하이라이트 중간 정지점 — 감쇠를 좁혀 중간 영역이 지금보다 밝아지지 않게 한다. */
export const LIT_MID = 0.35;

/**
 * 어두운 쪽 상한의 **비율**. 절대값은 `--color-globe-shadow`(`ink` 30%)가 갖는다.
 *
 * ⚠️ **올리려면 스펙을 먼저 고쳐야 한다.** 이 상한이 `screens.md §2-9`에 적힌 대비 값의
 * 계산 근거다 — 구체의 가장 어두운 지점이 `#88a3c7`이고, 그 위 카드의 3급 텍스트 대비가
 * 여기서 나온다. `light.test.ts`가 **그 hex 값을 그대로 단언하므로** 이 상수를 고치면
 * 테스트가 빨개진다.
 *
 * 대비 단언만으로는 이 역할을 못 한다. §2-6이 지구본 위 3급 텍스트를 `ink-dim`으로 올려 둔
 * 뒤로는 여유가 5.93:1이라, 30%를 42%로 올려도 5.72:1로 통과해 버린다.
 */
export const SHADOW_BOTTOM = 1;
/** 종말선 중간 정지점. */
export const SHADOW_MID = 0.25;

/** 대기 후광의 바깥 반지름 비율과 최대 진하기. */
export const HALO_OUTER = 1.18;
export const HALO_ALPHA = 0.55;

export interface Sphere {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/** 광원점 — 정사영에서 표면 법선이 광원을 정면으로 마주하는 자리다. */
export function lightPoint({ cx, cy, r }: Sphere): [number, number] {
  return [cx + LIGHT_DIR.x * r, cy + LIGHT_DIR.y * r];
}

/**
 * 밝은 쪽 그라디언트의 기하 — **광원점을 중심으로 하는 원**이다.
 *
 * 예전에는 외곽 원이 구체 중심에 있어서 어두운 띠가 둘레 전체를 똑같이 감쌌는데, 그것은
 * 구의 음영이 아니라 오목한 면의 음영이다. 등밝기 곡선이 광원점을 중심으로 돌아야 구가 된다.
 */
export function litGeometry(s: Sphere): { x: number; y: number; r0: number; r1: number } {
  const [x, y] = lightPoint(s);
  return { x, y, r0: 0, r1: s.r * 0.95 };
}

/** 어두운 쪽 그라디언트의 기하 — 같은 광원점에서 멀어질수록 어둡다. */
export function shadowGeometry(s: Sphere): { x: number; y: number; r0: number; r1: number } {
  const [x, y] = lightPoint(s);
  // 광원점이 중심에서 약 0.5r 떨어져 있으므로 반대편 림까지가 약 1.5r이다.
  return { x, y, r0: s.r * 0.55, r1: s.r * 1.5 };
}

/**
 * 대기 후광 고리의 기하.
 *
 * **안쪽 원을 광원 반대쪽으로 옮긴다.** 그러면 두 원 사이가 광원 쪽에서 넓어져 **밝은 쪽
 * 후광이 더 넓게 번진다.** 경계가 방향마다 다르게 풀려야 원판으로 보이지 않는다.
 */
export function haloGeometry(s: Sphere): {
  x0: number;
  y0: number;
  r0: number;
  x1: number;
  y1: number;
  r1: number;
} {
  const shift = 0.12;
  return {
    x0: s.cx - LIGHT_DIR.x * s.r * shift,
    y0: s.cy - LIGHT_DIR.y * s.r * shift,
    r0: s.r,
    x1: s.cx,
    y1: s.cy,
    r1: s.r * HALO_OUTER,
  };
}
