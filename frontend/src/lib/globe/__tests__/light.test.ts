import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COUNTRY_FILL_ALPHA,
  countryPaint,
  HALO_OUTER,
  LIGHT_DIR,
  LIT_TOP,
  SHADOW_BOTTOM,
  haloGeometry,
  lightPoint,
  litGeometry,
  shadowGeometry,
  type Sphere,
} from "../light";
import {
  BORDER_WIDTH,
  CODE_OUTLINE_WIDTH,
  TARGET_LINE_WIDTH,
  targetLineWidth,
} from "../render";
import { BACKDROP_OPACITY } from "../engine";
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

  /*
   * ★ **고리는 가장자리의 띠다** (2026-09-14). 그전에는 지름의 18%라 구체를 감싸는 뿌연 glow로
   * 읽혔고, 오너가 *"지구 전체를 감싸는 강한 cyan bloom"*과 *"지구 주변의 넓은 blue halo"*를
   * 피해 달라고 했다. 이 단언이 그 폭으로 되돌아가는 것을 막는다.
   */
  it("★ 고리는 구체 지름의 5% 아래다 — 감싸는 glow가 아니라 가장자리 띠다", () => {
    expect(HALO_OUTER).toBeLessThan(1.05);
    expect(HALO_OUTER).toBeGreaterThan(1);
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

/*
 * ── 대비 — 헌법 II를 실행 가능한 단언으로 바꾼다 (`screens.md §2-6` ★ · §2-9).
 *
 * **색은 `globals.css`에서 읽는다.** 2026-09-11(S15P21E103-224) 1회차 리뷰가 "테스트가 토큰을 베껴
 * 두어 CSS만 고치면 통과한다"고 짚었다 — jsdom에 Tailwind는 없지만 파일은 읽을 수 있다. 알파는
 * `light.ts`의 상수에서 가져온다 — 종말선을 고치면 이 테스트가 빨개져야 하는 것이 이 파일의 목적이다.
 *
 * **겹친 층을 잰다.** 지구본은 바다 → 하이라이트 → 육지 → 국가색 순으로 얹는다(`render.ts`). 카드가
 * 얹히는 자리는 바다 한 겹이 아니라 그 넷이 겹친 자리이고, 같은 리뷰가 그 자리에서 2급이 미달임을
 * 찾았다(4.44:1). 그래서 아래 표면 목록에는 육지와 국가색이 들어 있다.
 *
 * **2026-09-14 — 밝은 쪽이 흰빛에서 색으로 바뀌었다.** 그전까지 `-lit`은 흰빛 알파였고, 흰빛은
 * 얹을수록 채도를 빼앗아 바다와 육지가 중간 명도·중간 채도로 몰렸다(오너: *"탁하고 답답하다"*).
 * 이제 `-lit`과 `-land-lit`은 **불투명한 색**이고 그라디언트 정지점이 알파를 준다. 아래
 * "밝은 끝은 흰빛이 아니다" 묶음이 그 회귀를 막는다.
 */
const THEME = readFileSync(resolve(__dirname, "../../../app/globals.css"), "utf8");

/** `@theme`의 `--color-<name>` 값. 별칭(`var(...)`)은 풀지 않으므로 기본 사다리의 이름만 쓴다. */
function token(name: string): string {
  const match = THEME.match(new RegExp(`--color-${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`globals.css에 --color-${name} 토큰이 없다`);
  return match[1].trim();
}

type Rgb = [number, number, number];

function rgb(value: string): Rgb {
  const [r, g, b] = channels(value);
  return [r, g, b];
}

function alphaOf(value: string): number {
  return channels(value)[3];
}

/**
 * `--glass-alpha`의 두 값 — 배경(기본)과 무대.
 *
 * <p>카드의 알파는 토큰 안에 있지 않고 `<html>`의 `data-globe-placement`가 고른다. `@theme`의
 * `--color-glass`는 `rgb(24 26 32 / var(--glass-alpha))`라 <b>숫자를 거기서 읽을 수 없다.</b>
 * 그래서 규칙 쪽에서 읽는다 — 값이 CSS 한 곳에만 있다는 원칙은 그대로다.
 */
function glassAlpha(placement: "backdrop" | "stage"): number {
  const rule =
    placement === "stage"
      ? /:root\[data-globe-placement="stage"\]\s*\{[^}]*--glass-alpha:\s*([\d.]+)/
      : /:root\s*\{[^}]*--glass-alpha:\s*([\d.]+)/;
  const match = THEME.match(rule);
  if (!match) throw new Error(`globals.css에서 ${placement}의 --glass-alpha를 찾지 못했다`);
  return Number(match[1]);
}

const VOID = rgb(token("void"));
const VOID_LIT = rgb(token("void-lit"));
const INK = rgb(token("ink"));
const INK_DIM = rgb(token("ink-dim"));
const INK_FAINT = rgb(token("ink-faint"));
const NEON_BLUE = rgb(token("neon-blue"));
const GLASS_RGB = rgb(token("glass"));
/** 기본 사다리가 정한 카드의 알파. 55%·80%와 함께 재는 이유는 아래 "카드가 55%였다면" 단언에 있다. */
/**
 * 카드의 알파 — **이 파일은 무대(`stage`) 값을 쓴다.**
 *
 * <p>2026-09-17에 알파가 화면을 따르게 되었다(`globals.css`의 `--glass-alpha`). 이 파일이
 * 재는 자리는 전부 <b>뉴스 첫 화면</b>이다 — 지구본이 100%로 깔리고 그 위에 카드가 얹히는
 * 겹친 층이므로, 배경 값(0.75)으로 재면 실제보다 얇은 카드를 재게 된다.
 *
 * <p>일반 표면 위의 대비는 `lib/__tests__/tokens.contrast.test.ts`가 배경 값으로 잰다.
 */
const GLASS_ALPHA = glassAlpha("stage");
const COUNTRY_CODES = ["kr", "us", "cn", "jp", "de"] as const;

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

/** 바다 — 구체의 바탕이자 어두운 끝이다. */
function sea(): Rgb {
  return rgb(token("globe"));
}

/** 바다의 밝은 끝 — 광원 쪽에서 이 색이 그대로 나온다(`LIT_TOP`이 1이다). */
function seaLit(): Rgb {
  const lit = token("globe-lit");
  return over(rgb(lit), alphaOf(lit) * LIT_TOP, sea());
}

/** 육지의 어두운 끝 — 바다 위에 불투명하게 얹힌다. */
function land(): Rgb {
  const fill = token("globe-land");
  return over(rgb(fill), alphaOf(fill), sea());
}

/** 육지의 밝은 끝 — 육지도 바다와 같은 광원을 받는다(2026-09-14). */
function landLit(): Rgb {
  const fill = token("globe-land-lit");
  return over(rgb(fill), alphaOf(fill) * LIT_TOP, land());
}

/** 종말선을 얹은 색 — 구체의 밤 쪽이다. 바다와 육지 둘 다 이 층 아래에 온다. */
function shadowed(under: Rgb): Rgb {
  const shadow = token("globe-shadow");
  return over(rgb(shadow), alphaOf(shadow) * SHADOW_BOTTOM, under);
}

/**
 * 나라의 식별색을 육지의 밝은 끝에 얹은 색 — 구체에서 가장 밝은 자리다.
 *
 * <p><b>2026-09-15에 두 번 바뀌었다.</b> 아침에는 상태색(청록·시안)이었고, 낮에는 국기였으며,
 * 지금은 다시 <b>식별색</b>이다(`screens.md §2-3`). 국기는 회전할 때마다 도안이 늘었다 줄었다
 * 하는 것을 끝내 잡지 못해 되돌렸고, 그 경위는 `render.ts`의 채움 주석에 있다.
 */
function country(code: (typeof COUNTRY_CODES)[number], alpha: number): Rgb {
  return over(rgb(token(`country-${code}`)), alpha, landLit());
}

/**
 * <b>가장 밝은 국가 식별색</b>을 육지의 밝은 끝에 얹은 색 (2026-09-15).
 *
 * <p>열람국의 채움은 그 나라의 식별색이다(`screens.md §2-3`). 다섯 중 한국의 은백
 * `#e2e8f0`이 가장 밝으므로, 카드가 그 위에 얹혔을 때가 이 화면에서 가장 빡빡한 대비다.
 */
function brightestCountry(fill: number): Rgb {
  return over(rgb(token("country-kr")), fill, landLit());
}

/** `glass` 카드가 그 위에 얹혔을 때의 표면색. 알파를 주지 않으면 토큰의 값이다. */
function card(under: Rgb, alpha: number = GLASS_ALPHA): Rgb {
  return over(GLASS_RGB, alpha, under);
}

/** 반올림한 hex. `screens.md §2-9`에 적어 둔 값과 맞대 보기 위한 것이다. */
function hex(color: Rgb): string {
  return `#${color.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

const blueDominant = ([r, g, b]: Rgb) => b > g && b > r;
const greenDominant = ([r, g, b]: Rgb) => g > r && g > b;
const channelDistance = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("토큰은 CSS에서 읽는다", () => {
  it("기본 사다리와 지구본 일곱 토큰이 `globals.css`에 리터럴로 있다", () => {
    const names = [
      "void", "void-2", "void-lit", "rail", "ink", "ink-dim", "ink-faint", "glass", "neon-blue",
      "globe", "globe-lit", "globe-shadow", "globe-land", "globe-land-lit",
      "globe-border", "globe-atmosphere", "globe-target", "globe-label",
      "country-kr", "country-us", "country-cn", "country-jp", "country-de",
    ];
    for (const name of names) {
      expect(token(name)).toMatch(/^(#|rgba?\()/);
    }
  });

  /*
   * <b>2026-09-17에 90%에서 85%로 내렸다</b>(오너 요청 — 카드 뒤로 우주가 비쳐야 한다).
   * 90%에서는 뒤가 10%만 비쳐 `backdrop-filter`의 blur가 할 일이 없었다.
   *
   * <p><b>이 숫자를 손으로 고치지 않는다.</b> 아래 "식별색의 어느 세기 위에서도 지난다"가
   * 상한을 갖고 있고, 그 자리에서 84%가 4.5:1에 닿는다 — 82%는 4.28:1로 미달이다. 여기를
   * 먼저 고치면 그 단언이 빨개진다.
   */
  /*
   * <b>2026-09-17에 알파가 화면을 따르게 되었다.</b> 90% → 85% → 화면별(배경 75% · 무대 86%).
   * 오너가 카드 뒤로 지구본이 보이기를 원했는데, 한 값으로는 <b>가장 빡빡한 한 자리</b>가
   * 전체를 잡았다 — 뉴스 첫 화면에서 국기의 순백 위에 얹히는 카드다. 나머지 22개 화면은
   * 배경 지구본이 36%라 75%에서도 2급이 6.8:1이다.
   *
   * <p><b>두 수를 손으로 고치지 않는다.</b> 무대의 하한은 아래 "식별색의 어느 세기 위에서도
   * 지난다"가, 배경의 하한은 `tokens.contrast.test.ts`가 갖는다.
   */
  it("카드의 알파는 화면을 따른다 — 무대 86% · 기본 50%", () => {
    expect(glassAlpha("stage")).toBe(0.86);
    expect(glassAlpha("backdrop")).toBe(0.5);
    // 무대가 더 두껍다 — 뒤가 밝을수록 카드가 가려야 한다. 뒤집히면 둘을 바꿔 적은 것이다.
    expect(glassAlpha("stage")).toBeGreaterThan(glassAlpha("backdrop"));
  });
});

/*
 * ★ **밝은 끝은 흰빛이 아니라 색이다** (2026-09-14).
 *
 * 이 묶음이 "탁함"으로 되돌아가는 것을 막는다. 흰빛(`rgb(255 255 255 / a)`)을 얹으면 세 채널이
 * 같은 양만큼 올라 채도가 빠지고, 바다와 육지가 서로 가까운 회색조로 몰린다. 밝은 끝이 자기 계열의
 * **색**이면 명도를 올리면서도 채도가 남는다.
 */
describe("밝은 끝은 흰빛이 아니다", () => {
  /*
   * ⚠️ **채도를 숫자로 재지 않는다** (2026-09-14, 리뷰 두 번에 걸쳐 정리).
   *
   * 처음에는 `chroma > 50`을, 다음에는 `chroma(밝은 끝) >= chroma(어두운 끝)`을 두었는데 둘 다
   * 걷었다. 앞의 것은 근거를 댈 수 없는 숫자였고, 뒤의 것은 **"흰빛이 아니다"보다 강한 팔레트 정책**이라
   * 어두운 끝을 더 진하게 잡는 정당한 변경까지 막는다. RGB 채널 폭은 지각 채도와 같지도 않다.
   *
   * 흰빛 회귀는 아래 두 단언이 이미 정확히 잡는다 — 순백(`#ffffff`)은 우세 채널이 없어 실패하고,
   * 흰빛 알파(`rgb(255 255 255 / 0.16)`)는 불투명 단언에서도 걸린다. 채도에 하한이 필요해지면
   * 그때는 테스트가 아니라 `screens.md`가 먼저 그 기준을 정해야 한다.
   */
  it("바다의 밝은 끝은 파랑이 우세하다 — 흰빛이면 우세 채널이 없어 깨진다", () => {
    expect(blueDominant(rgb(token("globe-lit")))).toBe(true);
  });

  it("육지의 밝은 끝은 초록이 우세하다", () => {
    expect(greenDominant(rgb(token("globe-land-lit")))).toBe(true);
  });

  it("둘 다 불투명하다 — 알파는 그라디언트 정지점이 준다", () => {
    expect(alphaOf(token("globe-lit"))).toBe(1);
    expect(alphaOf(token("globe-land-lit"))).toBe(1);
  });

  it("대기광은 바다색을 빌려 쓰지 않고 자기 토큰을 갖는다 — 상한 16%", () => {
    expect(alphaOf(token("globe-atmosphere"))).toBeCloseTo(0.16, 6);
    expect(token("globe-atmosphere")).not.toBe(token("globe"));
  });

  /*
   * **상한이 25%에서 45%로 올랐다** (2026-09-15 오너 요청). 그전의 20%는 "선이 아니라 결"이라는
   * 의도에는 맞았지만, 나라를 식별색이 아니라 상태로 칠하게 되면서 경계가 유일한 지형 단서가
   * 됐고 그 세기로는 나라가 어디서 갈리는지 보이지 않았다. 상한 자체는 남긴다 — 경계선이
   * 불투명해지면 지구본이 지도가 되고, 위에 얹은 국가 상태색이 선 사이에 갇힌다.
   */
  it("경계선도 글자 토큰(`line-faint`)을 빌리지 않는다 — 선이 아니라 결로 보이는 세기다", () => {
    expect(alphaOf(token("globe-border"))).toBeLessThanOrEqual(0.45);
    expect(token("globe-border")).not.toBe(token("line-faint"));
  });
});

describe("밝기 상한은 스펙이 정한 값이다", () => {
  /*
   * ⚠️ **이 넷이 `screens.md §2-8·§2-9`의 계산 근거다.** 상한이나 토큰을 고치면 그 표의 대비 값이
   * 통째로 틀리게 되므로, 여기서 막아서 **스펙을 먼저 고치게** 만든다.
   *
   * 대비 단언만으로는 이 역할을 못 한다 — 맨몸 `ink`는 여유가 커서 종말선을 45%에서 60%로
   * 올려도 여전히 통과한다.
   */
  /*
   * ⚠️ **네 값이 2026-09-15에 함께 움직였다**(오너 요청 — 레퍼런스 이미지 톤). 바탕 사다리가
   * 중성 회색에서 네이비로 옮겨 가면서 지구본만 그대로 두면 구체가 화면에서 떠 보인다. 바다는
   * 한 단 진한 네이비로, 육지는 에메랄드에서 <b>채도 낮은 틸</b>로 옮겼다. `screens.md §2-8`의
   * 표가 아직 옛 값을 들고 있으므로 <b>스펙 갱신이 필요하다</b> — 이 단언들이 그 표를 가리킨다.
   */
  it("가장 어두운 지점이 §2-8에 적어 둔 `#08152d`이다", () => {
    expect(hex(shadowed(sea()))).toBe("#08152d");
  });

  it("바다의 밝은 끝이 §2-8에 적어 둔 `#1a5296`이다", () => {
    expect(hex(seaLit())).toBe("#1a5296");
  });

  it("육지의 어두운 끝이 §2-8에 적어 둔 `#1b5a54`이다", () => {
    expect(hex(land())).toBe("#1b5a54");
  });

  it("육지의 밝은 끝이 §2-8에 적어 둔 `#23685b`이다", () => {
    expect(hex(landLit())).toBe("#23685b");
  });
});

describe("대비 — 헌법 II", () => {
  /*
   * **다크에서 구를 만드는 규칙은 라이트의 반대다.** 라이트는 밝은 쪽을 배경에 녹이고 어두운 쪽을
   * 톤으로 세웠다. 밤 위에서는 어두운 쪽이 배경에 녹아들고 밝은 쪽이 톤으로 선다. 두 단언이 각각
   * 그 방향을 지킨다 — 뒤집히면 밤 위의 밝은 원판(2026-09-11 이전의 랜딩)으로 돌아간다.
   */
  it("어두운 쪽 상한은 배경에 녹아든다 — 라이트에서 밝은 쪽이 하던 일이다", () => {
    expect(contrast(shadowed(sea()), VOID)).toBeLessThan(1.2);
    expect(luminance(shadowed(sea()))).toBeLessThan(luminance(sea()));
  });

  it("밝은 쪽은 배경과 갈린다 — 외곽선을 뺀 뒤로 이것과 대기광이 경계다", () => {
    expect(contrast(seaLit(), VOID)).toBeGreaterThan(2);
    expect(luminance(seaLit())).toBeGreaterThan(luminance(sea()));
  });

  /*
   * 육지와 바다의 구분(FR-001 "윤곽선만으로는 구분이 안 된다") — **명도가 아니라 색상이 가른다.**
   *
   * 밝은 끝끼리 1.51:1, 어두운 끝끼리 2.14:1로 명도 차는 크지 않다. 초록의 밝기는 그 위에 앉는
   * 맨몸 `ink`가 정하기 때문이다(아래 ★ 단언). 대신 파랑과 초록이라 색상이 갈린다.
   *
   * ⚠️ **채널 거리 60은 승인된 팔레트의 회귀 방지용 경험값이다**(2026-09-11 4회차 리뷰). 지각
   * 색차(ΔE)가 아니라, 지금 팔레트가 밝은 끝 61.2 · 어두운 끝 68.3이고 그 아래로 내려가면 색을
   * 다시 봐야 한다는 신호일 뿐이다. 해안선이 실제로 읽히는지는 화면으로 확인한다.
   *
   * **종말선 아래는 재지 않는다.** 그 영역(`#133736` 대 `#07142d`, 거리 37.6)은 구체의 밤 쪽이라
   * 육지가 흐려지는 것이 정상이다 — 실제 지구도 그렇다. 거기까지 같은 거리를 요구하면 종말선
   * 자체를 없애야 한다. 대신 초록 우세는 그 층에서도 유지되는지 본다.
   */
  it("육지와 바다는 색상으로 갈린다 — 조명이 닿는 두 층에서 (FR-001)", () => {
    for (const [water, ground] of [
      [sea(), land()],
      [seaLit(), landLit()],
    ] as const) {
      expect(blueDominant(water)).toBe(true);
      expect(greenDominant(ground)).toBe(true);
      expect(channelDistance(water, ground)).toBeGreaterThan(60);
    }
  });

  it("종말선 아래에서도 육지는 초록으로 남는다 — 흐려지되 사라지지는 않는다", () => {
    expect(greenDominant(shadowed(land()))).toBe(true);
    expect(blueDominant(shadowed(sea()))).toBe(true);
    expect(contrast(shadowed(land()), shadowed(sea()))).toBeGreaterThan(1.3);
  });

  it("★ 표면 없이 구체 위에 놓인 `ink`는 여섯 층 어디서나 4.5:1을 지난다 — 010 FR-014", () => {
    // 랜딩 첫 칸은 잠긴 지구본 위에 스크롤 안내를 맨몸으로 둔다. 구체의 어느 자리가 글자 아래 오는지는
    // 뷰포트 높이와 회전에 달려 있으므로 여섯 자리 전부 통과해야 한다. **육지의 밝은 끝이 4.81로
    // 가장 빡빡하고, 그 값이 초록의 밝기를 정했다** — 요청받은 `#369078`은 여기서 3.3:1이었다.
    for (const surface of [shadowed(sea()), sea(), seaLit(), shadowed(land()), land(), landLit()]) {
      expect(contrast(INK, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("맨몸 `ink-dim`은 바다의 밝은 끝에서 미달이다 — 지구본 위 2급 글자에는 표면이 필요하다", () => {
    expect(contrast(INK_DIM, seaLit())).toBeLessThan(4.5);
  });

  /*
   * 지구본 위에 얹히는 `glass` 카드(§2-6 ★). 다크의 카드는 어두운 색을 얹으므로 **밝은 쪽과 국가색
   * 위가 빡빡하고 어두운 쪽이 여유롭다** — 라이트와 반대다. 카드가 얼마나 덮어 주는지는 기본
   * 사다리의 `glass` 알파가 정하고, 이 파일은 그 값에 따라 무엇이 되는지를 적어 둔다.
   */
  /*
   * ⚠️ **80%의 사유가 국기에서 되살아났다**(2026-09-15). 카드 알파를 85%로 올린 근거는 한국의
   * 식별색(`#e2e8f0`)이었고, 구체가 상태색으로 칠해지던 동안에는 80%로도 4.77:1이라 그 사유가
   * 사실이 아니게 됐었다. 국기가 채움이 된 지금 가장 밝은 자리는 <b>흰 바탕</b>이고, 거기서
   * 80%는 다시 3.75:1이다 — 지금의 90%가 그 자리를 5.02:1로 지난다.
   */
  it("카드가 55%·80%였다면 식별색 위에서 `ink-dim`이 미달이다 — 알파를 올려 둔 사유", () => {
    expect(contrast(INK_DIM, card(brightestCountry(COUNTRY_FILL_ALPHA.focus), 0.55))).toBeLessThan(4.5);
    expect(contrast(INK_DIM, card(brightestCountry(COUNTRY_FILL_ALPHA.focus), 0.8))).toBeLessThan(4.5);
  });

  it("★ 카드 위 `ink-dim`은 겹친 층 전부에서 지난다 — 종말선·바다·육지와 그 밝은 끝", () => {
    for (const under of [shadowed(sea()), sea(), seaLit(), shadowed(land()), land(), landLit()]) {
      expect(contrast(INK_DIM, card(under))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("★ 카드 위 `ink-dim`은 식별색의 어느 세기 위에서도 지난다 — 포커스된 한국(5.24)이 가장 빡빡하다", () => {
    // 포커스(100%)는 호버뿐 아니라 업종 행의 키보드 포커스로도 들어오는 상태라 면제할 수 없다
    // (2026-09-11 2회차 리뷰).
    for (const fill of [0.18, COUNTRY_FILL_ALPHA.rest, COUNTRY_FILL_ALPHA.focus]) {
      expect(contrast(INK_DIM, card(brightestCountry(fill)))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("카드 위 `ink-faint`는 식별색 위에서 여전히 미달이다 — §2-6의 '한 단 올림'은 그대로 필요하다", () => {
    // 다섯 색 전부에서 미달이고 가장 밝은 한국이 3.92:1이다. 이 단언이 깨지면 §2-6의 규칙이
    // 필요 없어졌다는 뜻이므로 스펙을 먼저 고쳐야 한다.
    for (const code of COUNTRY_CODES) {
      const under = over(rgb(token(`country-${code}`)), COUNTRY_FILL_ALPHA.focus, landLit());
      expect(contrast(INK_FAINT, card(under))).toBeLessThan(4.5);
    }
  });

  /**
   * ★ 다섯 색이 <b>서로도, 지형과도</b> 갈린다 (2026-09-15 오너 요청 — *"다른 국가와 헷갈리지
   * 않도록"*). 국기를 그리려다 회전 때문에 되돌린 자리이므로, 색만으로 나라를 구분해야 한다.
   *
   * <p>채널 거리는 지각 색차가 아니라 <b>승인된 팔레트의 회귀 방지용 경험값</b>이다(2026-09-11
   * 4회차 리뷰와 같은 성격). 지금 다섯은 서로 34 이상, 육지와는 115 이상 떨어져 있다.
   */
  it("★ 다섯 식별색이 서로 구분되고 육지와도 갈린다", () => {
    const painted = COUNTRY_CODES.map((code) =>
      over(rgb(token(`country-${code}`)), COUNTRY_FILL_ALPHA.rest, landLit()),
    );
    for (let i = 0; i < painted.length; i++) {
      expect(channelDistance(painted[i]!, landLit())).toBeGreaterThan(60);
      for (let j = i + 1; j < painted.length; j++) {
        expect(channelDistance(painted[i]!, painted[j]!)).toBeGreaterThan(25);
      }
    }
  });

  /*
   * ★ **값을 여기 적지 않고 `engine.ts`에서 읽는다.** 2026-09-17에 오너가 두 값을 한 번
   * 올렸고(16%·10% → 28%·18%), 그때 이 단언이 예전 값을 붙들고 있었다면 **올린 값을
   * 아무도 재지 않은 채로 통과했을 것이다.** 대비는 올리는 쪽으로만 깎이므로
   * 그 방향의 변경을 잡을 수 없으면 단언이 없는 것과 같다.
   *
   * <p>맨몸과 카드를 둘 다 재는 이유는 둘의 상한이 다르기 때문이다 — 맨몸 3급이
   * 먼저 무너진다(약 40%). 카드는 55%로 재는데, 그것이 기본 사다리보다 얘은 자리다
   * (위 "카드가 55%·80%였다면" 단언과 같은 사유).
   */
  it("★ 지구본이 깔린 배경 위에서 맨몸 3급과 카드 위 3급이 모두 지난다 — 진하기의 상한이다", () => {
    for (const value of Object.values(BACKDROP_OPACITY)) {
      const backdrop = over(seaLit(), Number(value), VOID);
      expect(contrast(INK_FAINT, backdrop)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(INK_FAINT, card(backdrop, 0.55))).toBeGreaterThanOrEqual(4.5);
    }
  });

  /*
   * 지구본이 아니라 **배경 광원과 강조 배경**이 겹치는 자리 — 2026-09-11 1회차 리뷰가 찾은 둘째 자리다.
   * 랭킹의 내 행(`RankingRow`)은 `void-lit` 위에 `bg-neon-blue/10`을 얹고 그 위에 3급(`ink-faint`)으로
   * 낮은 확인율을 적는다. 스펙 Dark 열의 `#7a82a8`은 여기서 4.07:1이었다.
   */
  it("★ `ink-faint`는 `void-lit` 위와 그 위의 `neon-blue/10` 위에서 지난다 — 랭킹의 내 행", () => {
    expect(contrast(INK_FAINT, VOID_LIT)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(INK_FAINT, over(NEON_BLUE, 0.1, VOID_LIT))).toBeGreaterThanOrEqual(4.5);
  });

  it("사다리의 위계는 남아 있다 — `ink` > `ink-dim` > `ink-faint`", () => {
    expect(luminance(INK)).toBeGreaterThan(luminance(INK_DIM));
    expect(luminance(INK_DIM)).toBeGreaterThan(luminance(INK_FAINT));
    expect(contrast(INK, INK_DIM)).toBeGreaterThan(1.8);
    expect(contrast(INK_DIM, INK_FAINT)).toBeGreaterThan(1.3);
  });
});

/*
 * 국가를 어떻게 칠하는가 (`light.ts`의 `countryPaint`) — 캔버스가 아니라 **판단**을 잰다.
 *
 * 업종 행 강조와 마우스 호버가 따로 들어오므로 조합이 넷이고, 그중 하나("목록 밖인데 호버됨")가
 * 2026-09-14 리뷰가 찾은 자리다.
 */
/*
 * 지구본 위에 직접 적는 국가 코드 (`render.ts`의 `drawCountryCodes` · 2026-09-15 오너 요청).
 *
 * <p>★ **이 글자는 배경을 고를 수 없다.** 코드가 붙는 자리는 그 나라의 중심이고, 코드가 붙는
 * 나라는 대개 토픽색이나 선택색으로 칠해진 **구체에서 가장 밝은 자리**다. 실측하면 맨몸 글자색은
 * 청록 위에서 2.03:1, 시안 글자는 선택한 나라 위에서 1.90:1이다 — 색 하나로 여섯 층을 모두
 * 만족시킬 수 없다. 그래서 어두운 외곽선을 먼저 두르고, 글자에 닿는 픽셀이 배경이 아니라 그
 * 외곽선이 되게 한다. 아래 단언이 재는 것은 **글자와 외곽선 사이**다.
 */
describe("지구본 위 국가 코드", () => {
  it("★ 글자는 자기 외곽선 위에서 4.5:1을 지난다 — 배경이 무엇이든 이 값은 변하지 않는다", () => {
    const outline = VOID;
    expect(contrast(rgb(token("globe-label")), outline)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(token("globe-target")), outline)).toBeGreaterThanOrEqual(4.5);
  });

  /*
   * 외곽선이 얇으면 안티앨리어싱에 섞여 배경이 다시 글자에 닿는다. 11px 글자에 3px(각 방향
   * 1.5px)이 아래 단언의 근거다 — 이 값을 줄이려면 위의 대비 계산이 성립하지 않는다.
   */
  it("외곽선은 각 방향 1px 이상이다 — 얇으면 위의 계산이 성립하지 않는다", () => {
    expect(CODE_OUTLINE_WIDTH / 2).toBeGreaterThanOrEqual(1);
  });

  /*
   * 알파를 낮추면 외곽선까지 함께 흐려져 그 아래 배경이 글자에 스민다. 2026-09-15 첫 구현이
   * 0.72로 그렸고, 그때 위의 2.03:1이 나왔다.
   */
  it("맨몸 글자색은 토픽색 위에서 미달이다 — 외곽선이 없으면 이 값이 화면에 그대로 나온다", () => {
    expect(contrast(rgb(token("globe-label")), country("kr", COUNTRY_FILL_ALPHA.rest))).toBeLessThan(4.5);
    expect(contrast(rgb(token("globe-target")), country("kr", COUNTRY_FILL_ALPHA.focus))).toBeLessThan(4.5);
  });
});

/*
 * 표면 사다리 (2026-09-15 오너 요청 — *"화면 전체가 동일한 dark design system 안에 있는 것처럼"*).
 *
 * <p>바탕 · 레일 · 카드 · 카드 안, 네 단계가 한 계열 위에서 한 단씩 밝아진다. 그전에는 이 값들이
 * 거의 중성 회색이라 지구본만 파랗고 레일과 카드는 검정·회색으로 따로 놀았다.
 */
describe("표면 사다리", () => {
  const surfaces = () => ({
    void: rgb(token("void")),
    rail: rgb(token("rail")),
    // 카드는 바탕 위에 알파로 얹힌다 — 눈에 보이는 것은 합성색이다.
    glass: over(GLASS_RGB, GLASS_ALPHA, rgb(token("void"))),
    void2: rgb(token("void-2")),
  });

  /**
   * ★ **순서가 규칙이다.** 이 순서가 뒤집히면 안쪽 상자가 바깥보다 어두워져 깊이가 거꾸로
   * 읽힌다 — 카드 안의 배지가 카드보다 어두우면 파인 자국처럼 보인다.
   */
  it("★ 바탕 < 레일 < 카드 < 카드 안 순으로 밝아진다", () => {
    const s = surfaces();
    expect(luminance(s.void)).toBeLessThan(luminance(s.rail));
    expect(luminance(s.rail)).toBeLessThan(luminance(s.glass));
    expect(luminance(s.glass)).toBeLessThan(luminance(s.void2));
  });

  /**
   * 레일이 바탕과 같은 색이면 화면의 일부인지 따로 선 판인지 알 수 없다. 반대로 너무 밝으면
   * 레일이 카드처럼 떠 보인다 — 늘 거기 있는 구조물은 떠 있으면 안 된다.
   */
  it("레일은 바탕과 구분되되 카드만큼 뜨지 않는다", () => {
    const s = surfaces();
    const fromVoid = contrast(s.rail, s.void);
    expect(fromVoid).toBeGreaterThan(1.03);
    expect(fromVoid).toBeLessThan(contrast(s.glass, s.void));
  });

  /** 네 단계가 모두 남색 축 위에 있다 — 하나라도 중성이면 그 면만 누렇게 떠 보인다. */
  it("네 단계가 모두 파랑 우세다 — 중성 회색이 섞이지 않는다", () => {
    for (const surface of Object.values(surfaces())) {
      expect(blueDominant(surface)).toBe(true);
    }
  });

  /** 레일 위에도 글자가 앉는다(메뉴 이름·계정). 사다리 셋 모두 헌법 II를 지나야 한다. */
  it("레일 위 글자 셋이 모두 4.5:1을 지난다", () => {
    for (const ink of [INK, INK_DIM, INK_FAINT]) {
      expect(contrast(ink, rgb(token("rail")))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

/*
 * 열람 5개국을 두르는 선 (2026-09-15 오너 요청 — *"5개 대상 국가가 다른 국가와 명확하게 구분되도록"*).
 */
describe("열람국 테두리", () => {
  /**
   * ★ **1.4.11의 3:1을 지난다.** 이 선이 앉는 자리는 그 나라의 가장자리이고, 바깥은 육지의
   * 밝은 끝일 수 있다 — 구체에서 가장 밝은 자리다. accent `neon-blue`는 거기서 2.99:1이라
   * 쓰지 못했고, 한 단 밝힌 시안이 자기 토큰을 갖는 이유가 그것이다.
   */
  it("★ 선은 지구본의 어느 층 위에서도 3:1을 지난다", () => {
    const line = rgb(token("globe-target"));
    for (const under of [sea(), seaLit(), land(), landLit()]) {
      expect(contrast(line, under)).toBeGreaterThanOrEqual(3);
    }
  });

  /** accent보다 밝다 — 그러라고 토큰을 따로 뒀다. 같아지면 이 값이 존재할 이유가 없다. */
  it("accent보다 밝다 — 육지 밝은 끝에서 accent는 3:1에 못 미친다", () => {
    expect(luminance(rgb(token("globe-target")))).toBeGreaterThan(
      luminance(rgb(token("neon-blue"))),
    );
    expect(contrast(rgb(token("neon-blue")), landLit())).toBeLessThan(3);
  });

  /** 일반 국경선보다 두껍다. 색만 다르면 구체가 작게 그려지는 화면에서 둘이 섞인다. */
  it("일반 국경선보다 두껍다 — 세 상태 전부", () => {
    for (const width of Object.values(TARGET_LINE_WIDTH)) {
      expect(width).toBeGreaterThan(BORDER_WIDTH);
    }
  });

  /**
   * ★ **세 상태가 모두 얇다** (2026-09-17 오너 요청 — *"테두리도 모두 얇은 테두리로"*).
   *
   * <p>영토를 국기가 채우게 되면서 선이 하던 일이 줄었다. 굵은 시안 테두리를 국기 위에
   * 그대로 두면 다섯 나라가 시안 윤곽으로 먼저 읽히고 국기가 그 안의 무늬로 밀린다.
   *
   * <p><b>1.2px는 이 요청 이전의 가장 얇은 값(`rest`)이다.</b> 상한을 이 값에 걸어 두면
   * "한 단씩 두꺼워진다"를 지키려고 나중에 값을 올릴 때 예전 굵기로 되돌아가지 못한다 —
   * 그 회귀가 정확히 이 요청이 막으려던 것이다.
   */
  it("★ 세 상태가 모두 얇다 — 가장 두꺼운 선이 1.2px를 넘지 않는다", () => {
    for (const width of Object.values(TARGET_LINE_WIDTH)) {
      expect(width).toBeLessThanOrEqual(1.2);
    }
  });

  /** 가리킴과 고름은 굵기가 가른다. 한 단씩 두꺼워지지 않으면 상태가 보이지 않는다. */
  it("기본 < 가리킴 < 고름 순으로 두꺼워진다", () => {
    expect(targetLineWidth(false, false)).toBeLessThan(targetLineWidth(false, true));
    expect(targetLineWidth(false, true)).toBeLessThan(targetLineWidth(true, false));
  });

  /**
   * ★ 고른 나라를 가리키면 선이 두 번 두꺼워질 수 있다. 고름이 이기게 해 두지 않으면 그
   * 조합에서만 선이 다른 값이 된다 — 캔버스 안이라 눈으로도 잡기 어렵다.
   */
  it("★ 고른 나라를 가리켜도 굵기는 고름 하나가 정한다", () => {
    expect(targetLineWidth(true, true)).toBe(targetLineWidth(true, false));
  });
});

describe("국가 칠하기", () => {
  it("아무것도 강조되지 않으면 다섯 나라가 모두 기본 알파다", () => {
    for (const code of COUNTRY_CODES) {
      expect(countryPaint(code, null, [])).toEqual({ alpha: COUNTRY_FILL_ALPHA.rest, glow: false });
    }
  });

  it("가리킨 나라만 진해지고 번진다", () => {
    expect(countryPaint("kr", "kr", [])).toEqual({ alpha: COUNTRY_FILL_ALPHA.focus, glow: true });
    expect(countryPaint("us", "kr", [])).toEqual({ alpha: COUNTRY_FILL_ALPHA.rest, glow: false });
  });

  it("업종 행 강조 — 목록 안은 진해지고 목록 밖은 흐려진다. 번지지는 않는다", () => {
    // 여럿이 함께 빛나면 어느 것을 가리키는지 알 수 없고, 매 프레임 그만큼 blur를 굽는다.
    expect(countryPaint("kr", null, ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.focus, glow: false });
    expect(countryPaint("us", null, ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.focus, glow: false });
    expect(countryPaint("jp", null, ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.dimmed, glow: false });
  });

  it("★ 목록 밖인데 호버된 나라는 흐려지기만 한다 — 흐림과 번짐이 함께 오지 않는다", () => {
    // 두 신호가 어긋나면 "흐린데 빛나는" 나라가 생긴다(2026-09-14 리뷰). 목록 밖이라는 사실이 먼저다.
    expect(countryPaint("jp", "jp", ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.dimmed, glow: false });
  });

  it("목록 안의 나라를 가리키면 번진다 — 그 하나뿐이다", () => {
    expect(countryPaint("kr", "kr", ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.focus, glow: true });
    expect(countryPaint("us", "kr", ["kr", "us"])).toEqual({ alpha: COUNTRY_FILL_ALPHA.focus, glow: false });
  });

  it("한 번에 번지는 나라는 많아야 하나다 — 매 프레임 굽는 blur의 상한이다", () => {
    for (const hovered of [null, ...COUNTRY_CODES]) {
      const glowing = COUNTRY_CODES.filter((c) => countryPaint(c, hovered, [...COUNTRY_CODES]).glow);
      expect(glowing.length).toBeLessThanOrEqual(1);
    }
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
