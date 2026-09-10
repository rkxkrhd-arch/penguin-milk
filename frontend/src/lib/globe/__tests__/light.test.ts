import { describe, expect, it } from "vitest";
import {
  HALO,
  HALO_ALPHA,
  HALO_OUTER,
  HALO_OUTER_THIN,
  LIGHT_DIR,
  LIT_TOP,
  SHADOW_BOTTOM,
  haloGeometry,
  lightPoint,
  litGeometry,
  shadowGeometry,
  type Sphere,
} from "../light";
import { channels } from "../palette";

/**
 * 지구본의 빛 (`screens.md §2-8` · 005 FR-028).
 *
 * **여기서 단언하는 것은 "그려진 그림"이 아니라 규칙이다.** jsdom에는 캔버스 렌더가 없으므로
 * 그림은 브라우저 실측이 맡고(plan.md 실측 목록), 이 파일은 방향·상한·대비를 지킨다.
 */

const SPHERE: Sphere = { cx: 500, cy: 400, r: 300 };

describe("광원 방향", () => {
  it("좌상단이다 — 배경의 광원 기울기와 같은 방향이어야 한다", () => {
    expect(LIGHT_DIR.x).toBeLessThan(0);
    expect(LIGHT_DIR.y).toBeLessThan(0);
  });

  it("광원점은 구체 안에 있다 — 밖으로 나가면 하이라이트가 원판 밖에서 시작한다", () => {
    const [x, y] = lightPoint(SPHERE);
    expect(Math.hypot(x - SPHERE.cx, y - SPHERE.cy)).toBeLessThan(SPHERE.r);
  });

  it("등밝기 곡선은 구체 중심이 아니라 광원점을 중심으로 돈다", () => {
    const [lx, ly] = lightPoint(SPHERE);
    for (const geometry of [litGeometry(SPHERE), shadowGeometry(SPHERE)]) {
      expect(geometry.x).toBeCloseTo(lx, 6);
      expect(geometry.y).toBeCloseTo(ly, 6);
      expect(geometry.r1).toBeGreaterThan(geometry.r0);
    }
  });

  it("종말선은 반대쪽 림까지 닿는다 — 짧으면 어두운 쪽이 중간에서 끊긴다", () => {
    const [lx, ly] = lightPoint(SPHERE);
    // 광원점에서 가장 먼 원판 위의 점까지의 거리다.
    const toFarLimb = Math.hypot(lx - SPHERE.cx, ly - SPHERE.cy) + SPHERE.r;
    expect(shadowGeometry(SPHERE).r1).toBeGreaterThanOrEqual(toFarLimb);
  });

  it("후광 고리는 밝은 쪽이 더 넓게 번진다", () => {
    const halo = haloGeometry(SPHERE);
    // 안쪽 원이 광원 반대쪽으로 밀려 있어야 광원 쪽 간격이 넓어진다.
    expect(halo.x0).toBeGreaterThan(SPHERE.cx);
    expect(halo.y0).toBeGreaterThan(SPHERE.cy);
    // 안쪽 원이 바깥 원 안에 들어 있어야 그라디언트가 정상으로 보간된다.
    const gap = Math.hypot(halo.x0 - halo.x1, halo.y0 - halo.y1);
    expect(halo.r0 + gap).toBeLessThan(halo.r1);
    expect(halo.r1).toBeCloseTo(SPHERE.r * HALO_OUTER, 6);
  });
});

/**
 * 랜딩의 후광은 얇다 (2026-09-10 오너 요청 · `store.ts`의 `halo`).
 *
 * 기본 고리는 밝은 배경에 녹으라고 잡은 값이라 밤하늘 위에서는 지름의 18%짜리 빛무리가 된다.
 * 여기서 지키는 것은 **얇아졌는데도 고리의 성질은 그대로**라는 것이다 — 폭만 줄이고 안쪽 원을
 * 미는 양을 그대로 두면 안쪽 원이 바깥 원을 뚫고 나가는 것이 실제 함정이다.
 */
describe("후광 — 랜딩은 얇다", () => {
  it("기본값은 밝은 배경의 값 그대로다 — 다른 22개 화면은 바뀌지 않는다", () => {
    expect(HALO.normal).toEqual({ outer: HALO_OUTER, alpha: HALO_ALPHA });
    expect(haloGeometry(SPHERE)).toEqual(haloGeometry(SPHERE, HALO.normal.outer));
  });

  it("★ 얇은 고리는 기본보다 좁고 옅지만 없어지지는 않는다 — 입체감을 주는 만큼은 남는다", () => {
    expect(HALO.thin.outer).toBeGreaterThan(1);
    expect(HALO.thin.outer).toBeLessThan(HALO.normal.outer);
    expect(HALO.thin.alpha).toBeGreaterThan(0);
    expect(HALO.thin.alpha).toBeLessThan(HALO.normal.alpha);
  });

  it("얇아져도 고리의 기하는 그대로다 — 안쪽 원이 바깥 원 안에 있고 밝은 쪽이 더 넓다", () => {
    const halo = haloGeometry(SPHERE, HALO.thin.outer);
    const gap = Math.hypot(halo.x0 - halo.x1, halo.y0 - halo.y1);
    expect(halo.r0 + gap).toBeLessThan(halo.r1);
    expect(halo.r1).toBeCloseTo(SPHERE.r * HALO_OUTER_THIN, 6);
    expect(halo.x0).toBeGreaterThan(SPHERE.cx);
    expect(halo.y0).toBeGreaterThan(SPHERE.cy);
  });

  it("★ 미는 양은 고리 폭에 비례한다 — 폭만 줄이면 얇은 쪽에서 안쪽 원이 바깥 원에 닿는다", () => {
    // 고리 폭에 대한 안쪽 원 이동량의 비율. 두 폭에서 같아야 얇은 쪽만 다른 모양이 되지 않는다.
    const ratio = (outer: number) => {
      const h = haloGeometry(SPHERE, outer);
      return Math.hypot(h.x0 - h.x1, h.y0 - h.y1) / (h.r1 - h.r0);
    };
    expect(ratio(HALO.thin.outer)).toBeCloseTo(ratio(HALO.normal.outer), 6);
  });
});

/*
 * ── 대비 — 헌법 II를 실행 가능한 단언으로 바꾼다 (`screens.md §2-6` ★ · §2-9).
 *
 * 아래 색은 `screens.md §2-1`의 값이고 `globals.css`가 같은 값을 갖는다. jsdom에는 Tailwind CSS가
 * 없어 토큰을 실제로 읽을 수 없으므로 여기 적어 두고, **알파는 `light.ts`의 상수에서 가져온다** —
 * 종말선을 어둡게 고치면 이 테스트가 빨개져야 하는 것이 이 파일의 목적이다.
 */
const GLOBE = "#bcd6f7";
const GLOBE_SHADOW = "rgb(13 43 87 / 0.3)";
const GLOBE_LIT = "rgb(255 255 255 / 0.75)";
const VOID = "#f2f6fd";
const INK_FAINT = "#55709c";
const INK_DIM = "#3d5a86";
/** `--color-glass` — 카드는 흰색 80%다. */
const GLASS_WHITE = 0.8;

type Rgb = [number, number, number];

function rgb(token: string): Rgb {
  const [r, g, b] = channels(token);
  return [r, g, b];
}

/** 알파 합성. 위에 얹는 색과 그 알파, 그리고 아래 색을 받는다. */
function over(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  return [0, 1, 2].map((i) => top[i] * alpha + bottom[i] * (1 - alpha)) as Rgb;
}

/** WCAG 2.1 상대 휘도. */
function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** 구체의 가장 어두운 지점 — 종말선 상한을 그대로 얹은 자리다. */
function darkestGlobe(): Rgb {
  const [, , , alpha] = channels(GLOBE_SHADOW);
  return over(rgb(GLOBE_SHADOW), alpha * SHADOW_BOTTOM, rgb(GLOBE));
}

/** 구체의 가장 밝은 지점. */
function brightestGlobe(): Rgb {
  const [, , , alpha] = channels(GLOBE_LIT);
  return over(rgb(GLOBE_LIT), alpha * LIT_TOP, rgb(GLOBE));
}

/** `glass` 카드가 그 위에 얹혔을 때의 표면색. */
function card(under: Rgb): Rgb {
  return over([255, 255, 255], GLASS_WHITE, under);
}

/** 반올림한 hex. `screens.md §2-9`에 적어 둔 값과 맞대 보기 위한 것이다. */
function hex(color: Rgb): string {
  return `#${color.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

describe("밝기 상한은 스펙이 정한 값이다", () => {
  /*
   * ⚠️ **이 둘이 `screens.md §2-9`의 계산 근거다.** 상한을 고치면 그 표의 대비 값이 통째로
   * 틀리게 되므로, 여기서 막아서 **스펙을 먼저 고치게** 만든다.
   *
   * 대비 단언만으로는 이 역할을 못 한다 — `ink-dim`은 여유가 커서(5.93:1) 종말선을 30%에서
   * 42%로 올려도 5.72:1로 여전히 통과한다.
   */
  it("가장 어두운 지점이 §2-9에 적어 둔 `#88a3c7`이다", () => {
    expect(hex(darkestGlobe())).toBe("#88a3c7");
  });

  it("가장 밝은 지점이 §2-8에 적어 둔 `#eef5fd`이다", () => {
    expect(hex(brightestGlobe())).toBe("#eef5fd");
  });
});

describe("대비 — 헌법 II", () => {
  it("카드가 구체의 어두운 쪽에 얹혀도 3급 텍스트가 4.5:1을 지난다", () => {
    // 지구본 위 표면에서는 3급 텍스트를 `ink-dim`으로 올려 둔다(`screens.md §2-6` ★).
    expect(contrast(rgb(INK_DIM), card(darkestGlobe()))).toBeGreaterThanOrEqual(4.5);
  });

  it("같은 자리에서 `ink-faint`는 미달이다 — 그래서 한 단 올렸다", () => {
    // 이 단언이 깨지면 §2-6의 규칙이 필요 없어졌다는 뜻이므로 스펙을 먼저 고쳐야 한다.
    expect(contrast(rgb(INK_FAINT), card(darkestGlobe()))).toBeLessThan(4.5);
  });

  it("지구본이 16%로 깔리는 화면에서는 `ink-faint`도 지난다 — 뉴스 화면만의 문제다", () => {
    const backdrop = over(darkestGlobe(), 0.16, rgb(VOID));
    expect(contrast(rgb(INK_FAINT), card(backdrop))).toBeGreaterThanOrEqual(4.5);
  });

  it("밝은 쪽 상한이 배경과 명도가 거의 같다 — 그 경계가 녹아들어야 구로 보인다", () => {
    // 55%였을 때는 1.09:1로 **구체 전체가 배경보다 어두웠고** 그래서 원판으로 보였다.
    expect(contrast(brightestGlobe(), rgb(VOID))).toBeLessThan(1.1);
    expect(luminance(brightestGlobe())).toBeGreaterThan(luminance(rgb(GLOBE)));
  });

  it("어두운 쪽은 배경과 확실히 갈린다 — 외곽선을 뺀 뒤로 이것이 유일한 경계다", () => {
    // 2026-09-04에 rim을 없앴으므로 구체의 자리를 알려 주는 것은 이 톤 차이와 후광뿐이다.
    // 여기가 무너지면 지구본이 배경에 통째로 묻힌다.
    expect(contrast(darkestGlobe(), rgb(VOID))).toBeGreaterThan(2);
  });
});

describe("팔레트 파서", () => {
  it("hex와 rgb·rgba를 같은 채널로 푼다", () => {
    expect(channels("#bcd6f7")).toEqual([188, 214, 247, 1]);
    expect(channels("#abc")).toEqual([170, 187, 204, 1]);
    expect(channels("rgb(13 43 87 / 0.3)")).toEqual([13, 43, 87, 0.3]);
    expect(channels("rgba(13, 43, 87, 0.3)")).toEqual([13, 43, 87, 0.3]);
  });
});
