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

const VOID = rgb(token("void"));
const VOID_LIT = rgb(token("void-lit"));
const INK = rgb(token("ink"));
const INK_DIM = rgb(token("ink-dim"));
const INK_FAINT = rgb(token("ink-faint"));
const NEON_BLUE = rgb(token("neon-blue"));
const GLASS_RGB = rgb(token("glass"));
/** 기본 사다리가 정한 카드의 알파. 55%·80%와 함께 재는 이유는 아래 "카드가 55%였다면" 단언에 있다. */
const GLASS_ALPHA = alphaOf(token("glass"));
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

/** 국가색을 육지의 밝은 끝에 얹은 색 — 구체에서 가장 밝은 자리다. 알파는 `render.ts`의 상태별 값. */
function country(code: (typeof COUNTRY_CODES)[number], alpha: number): Rgb {
  return over(rgb(token(`country-${code}`)), alpha, landLit());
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
      "void", "void-lit", "ink", "ink-dim", "ink-faint", "glass", "neon-blue",
      "globe", "globe-lit", "globe-shadow", "globe-land", "globe-land-lit",
      "globe-border", "globe-atmosphere", "star",
    ];
    for (const name of names) {
      expect(token(name)).toMatch(/^(#|rgba?\()/);
    }
  });

  it("카드의 알파는 55%가 아니라 85%다 — 스펙 Dark 열과 다른 값이고 그 사유는 아래 단언이 갖는다", () => {
    expect(GLASS_ALPHA).toBe(0.85);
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

  it("경계선도 글자 토큰(`line-faint`)을 빌리지 않는다 — 선이 아니라 결로 보이는 세기다", () => {
    expect(alphaOf(token("globe-border"))).toBeLessThanOrEqual(0.25);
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
  it("가장 어두운 지점이 §2-8에 적어 둔 `#07142d`이다", () => {
    expect(hex(shadowed(sea()))).toBe("#07142d");
  });

  it("바다의 밝은 끝이 §2-8에 적어 둔 `#174d8a`이다", () => {
    expect(hex(seaLit())).toBe("#174d8a");
  });

  it("육지의 어두운 끝이 §2-8에 적어 둔 `#1d5c52`이다", () => {
    expect(hex(land())).toBe("#1d5c52");
  });

  it("육지의 밝은 끝이 §2-8에 적어 둔 `#2a735e`이다", () => {
    expect(hex(landLit())).toBe("#2a735e");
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
  it("카드가 55%였다면 국가색 위에서, 80%였다면 포커스된 한국색 위에서 `ink-dim`이 미달이다 — 85%로 올린 사유", () => {
    expect(contrast(INK_DIM, card(country("kr", COUNTRY_FILL_ALPHA.rest), 0.55))).toBeLessThan(4.5);
    expect(contrast(INK_DIM, card(country("kr", COUNTRY_FILL_ALPHA.focus), 0.8))).toBeLessThan(4.5);
  });

  it("★ 카드 위 `ink-dim`은 겹친 층 전부에서 지난다 — 종말선·바다·육지와 그 밝은 끝", () => {
    for (const under of [shadowed(sea()), sea(), seaLit(), shadowed(land()), land(), landLit()]) {
      expect(contrast(INK_DIM, card(under))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("★ 카드 위 `ink-dim`은 국가색 다섯의 기본·포커스 상태 전부에서 지난다 — 포커스된 한국(4.86)이 가장 빡빡하다", () => {
    // 한국의 국가색(`#e2e8f0`)이 다섯 중 가장 밝다. 포커스(100%)는 호버뿐 아니라 업종 행의 키보드 포커스로도
    // 들어오는 상태라 면제할 수 없다(2026-09-11 2회차 리뷰) — 카드 알파를 85%로 올려 여기서 지나게 했다.
    for (const code of COUNTRY_CODES) {
      for (const alpha of [COUNTRY_FILL_ALPHA.rest, COUNTRY_FILL_ALPHA.focus]) {
        expect(contrast(INK_DIM, card(country(code, alpha)))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("카드 위 `ink-faint`는 국가색 위에서 여전히 미달이다 — §2-6의 '한 단 올림'은 그대로 필요하다", () => {
    // 국가색(기본 72%) 위에서 다섯 다 미달이다(3.8~4.37). 이 단언이 깨지면 §2-6의 규칙이 필요 없어졌다는
    // 뜻이므로 스펙을 먼저 고쳐야 한다.
    for (const code of COUNTRY_CODES) {
      expect(contrast(INK_FAINT, card(country(code, COUNTRY_FILL_ALPHA.rest)))).toBeLessThan(4.5);
    }
  });

  it("지구본이 16%로 깔리는 화면에서는 `ink-faint`도 지난다 — 뉴스 첫 화면만의 문제다", () => {
    const backdrop = over(seaLit(), 0.16, VOID);
    expect(contrast(INK_FAINT, card(backdrop, 0.55))).toBeGreaterThanOrEqual(4.5);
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
