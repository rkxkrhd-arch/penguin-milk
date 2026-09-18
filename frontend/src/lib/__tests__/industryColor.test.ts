import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COUNTRY_FILL_ALPHA } from "../globe/light";
import { channels } from "../globe/palette";
import { INDUSTRY_LABEL } from "../industry";
import { CASH_KEY, industryFillClass, industryTextClass, industryTintClass } from "../industryColor";

/**
 * 업종 포인트 컬러 — **세 번째 색 축의 조건을 실행 가능한 단언으로 바꾼다.**
 *
 * <p>2026-09-16에 이 축이 `asset-*`(채움 전용 색)에서 `industry-*`(글자도 되는 밝은 색)로
 * 넓어졌다. 값을 고른 근거는 `globals.css`의 토큰 주석에 문장으로 있고, <b>여기서는 그 문장을
 * 숫자로 붙잡는다</b> — 다음에 누가 색 하나를 "더 예쁘게" 바꿀 때 무엇이 깨지는지 알려면
 * 문장이 아니라 빨간 테스트가 필요하다.
 *
 * <p><b>색은 `globals.css`에서 읽는다.</b> 토큰 값을 여기 베껴 두면 CSS만 고쳐도 통과한다 —
 * `globe/__tests__/light.test.ts`가 2026-09-11 리뷰에서 같은 지적을 받고 택한 방식이고,
 * 합성·휘도·ΔE 계산도 그 파일과 같은 규칙이다.
 */
const THEME = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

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

const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb =>
  [0, 1, 2].map((i) => top[i] * alpha + bottom[i] * (1 - alpha)) as Rgb;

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

/**
 * CIE L*a*b* (D65). <b>RGB 채널 거리로 "색이 닮았다"를 재지 않는다</b> — 그 값은 사람 눈과
 * 어긋나서, 눈에 또렷이 다른 초록 둘이 가깝게 나오고 구별 안 되는 보라 둘이 멀게 나온다.
 */
function lab([r, g, b]: Rgb): Rgb {
  const linear = (value: number) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** 색상환의 각(0~360, 빨강이 0°). 붉은 계열을 가려내는 데만 쓴다 — 닮음은 ΔE가 잰다. */
function hue([r, g, b]: Rgb): number {
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (max === min) return 0;
  const d = max - min;
  const angle =
    max === r ? ((g - b) / d) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return (angle + 360) % 360;
}

/** CIE76 색차. 10 남짓이면 "다른 색으로 보인다", 30을 넘으면 계열이 갈린다. */
function deltaE(a: Rgb, b: Rgb): number {
  const [A, B] = [lab(a), lab(b)];
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

const INDUSTRIES = Object.keys(INDUSTRY_LABEL);
const SEMANTIC = ["neon-blue", "neon-pink", "neon-emerald"];
const COUNTRIES = ["kr", "us", "cn", "jp", "de"];

const VOID = rgb(token("void"));
const GLASS = rgb(token("glass"));

/**
 * 카드의 알파 — **무대(`stage`) 값이다.**
 *
 * <p>2026-09-17에 알파가 화면을 따르게 되었다(`globals.css`의 `--glass-alpha`). 이 파일이
 * 재는 자리는 <b>뉴스 첫 화면의 지구본 위</b>이므로 무대 값으로 잰다 — 배경 값(더 얇다)으로
 * 재면 실제보다 어두운 카드를 재게 되어 통과해서는 안 될 것이 통과한다.
 *
 * <p>`--color-glass`가 `rgb(24 26 32 / var(--glass-alpha))`라 토큰에서 숫자를 읽을 수 없어
 * 규칙 쪽에서 읽는다. `globe/__tests__/light.test.ts`의 같은 이름 함수와 한 쌍이다.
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

const GLASS_ALPHA = glassAlpha("stage");
const industry = (code: string) => rgb(token(`industry-${code}`));

/*
 * 뉴스 첫 화면의 카드가 앉는 바닥 — **바다 한 겹이 아니다.** 지구본은 바다 → 하이라이트 →
 * 육지 → 국가색 순으로 얹고(`globe/render.ts`), 카드는 그 위에 `glass` 85%로 얹힌다.
 * 업종 배지·업종 라벨이 서는 자리가 전부 이 목록 안에 있다.
 */
const seaLit = rgb(token("globe-lit"));
const landLit = rgb(token("globe-land-lit"));
const card = (under: Rgb) => over(GLASS, GLASS_ALPHA, under);

/**
 * 배지가 <b>실제로 칠하는 바닥</b> — 표면 위에 자기 색 10%(`industryTintClass`)가 한 겹 더 깔린다.
 *
 * <p>★ <b>이 합성을 빼먹으면 테스트가 초록인데 화면이 AA 미달이다.</b> 2026-09-16 리뷰가 잡았다:
 * tint는 어두운 바닥의 휘도를 올리므로 <b>대비를 깎는다</b>(통신 5.20 → 4.43, 반도체 5.56 → 4.68).
 * 표면만 재던 동안 통신 배지가 미달인 채로 통과했고, 그래서 값을 두 개 다시 잡았다.
 * `globe/__tests__/light.test.ts`가 `over(NEON_BLUE, 0.1, VOID_LIT)`로 하는 것과 같은 계산이다.
 */
const tinted = (color: Rgb, surface: Rgb) => over(color, TINT_ALPHA, surface);

/** `industryTintClass`가 내는 `/10`. 국가 배지와 같은 농도다(`screens.md §2-8`). */
const TINT_ALPHA = 0.1;

const SURFACES: [string, Rgb][] = [
  ["void", VOID],
  ["void 위 카드", card(VOID)],
  ["바다 밝은 끝 위 카드", card(seaLit)],
  ["육지 밝은 끝 위 카드", card(landLit)],
  ...COUNTRIES.map(
    (code) =>
      [
        `${code} 100% 위 카드`,
        card(over(rgb(token(`country-${code}`)), COUNTRY_FILL_ALPHA.focus, landLit)),
      ] as [string, Rgb],
  ),
];

describe("토큰은 CSS에서 읽는다", () => {
  it("업종 여섯과 현금이 `globals.css`에 리터럴로 있다", () => {
    for (const code of INDUSTRIES) expect(token(`industry-${code}`)).toMatch(/^#/);
    expect(token("cash")).toMatch(/^#/);
  });

  it("★ `asset-*`은 사라졌다 — 같은 축의 이름이 둘이면 화면마다 다른 색이 된다", () => {
    expect(THEME).not.toMatch(/--color-asset-[a-z]+:/);
  });
});

/*
 * ── 대비 — 헌법 II(4.5:1)를 업종색에 적용한다.
 *
 * **채움이 아니라 글자가 기준이다.** 옛 `asset-*`은 누적 막대의 조각으로만 쓰여 `void` 위
 * 1.6~2.3:1로도 됐다. 업종 배지와 업종 라벨이 이 색으로 글자를 쓰게 된 순간부터 그 값들은
 * 쓸 수 없다 — 이 묶음이 어두운 값으로 되돌아가는 것을 막는다.
 */
describe("업종색은 글자로 쓸 수 있다", () => {
  /**
   * 하한에 못 미친 짝만 모은다. **반올림으로 견주지 않는다** — `x.toFixed(0)`을 양쪽에 걸면
   * ΔE 29.5가 "30 이상"을 통과한다(2026-09-16 리뷰). 목록으로 모으면 어느 짝이 몇인지도 남는다.
   */
  function below(pairs: [string, number][], floor: number): string[] {
    return pairs.filter(([, value]) => value < floor).map(([name, value]) => `${name}: ${value.toFixed(2)}`);
  }

  it("★ 여섯 업종이 뉴스 첫 화면의 모든 표면에서 4.5:1을 넘는다", () => {
    const pairs: [string, number][] = [];
    for (const code of INDUSTRIES) {
      for (const [name, surface] of SURFACES) {
        pairs.push([`${code}/${name}`, contrast(industry(code), surface)]);
      }
    }
    expect(below(pairs, 4.5)).toEqual([]);
  });

  /*
   * ★ **배지는 자기 색 10% 위에 선다.** 위 단언은 맨 표면을 재므로 배지를 지키지 못한다 —
   * 정작 이 축을 가장 많이 쓰는 자리가 배지다(`news/badges`·`PriceHeader`·`HoldingsSection`).
   */
  it("★ 배지 tint(자기 색 10%)를 합성해도 4.5:1을 넘는다", () => {
    const pairs: [string, number][] = [];
    for (const code of INDUSTRIES) {
      for (const [name, surface] of SURFACES) {
        const color = industry(code);
        pairs.push([`${code}/${name}+tint`, contrast(color, tinted(color, surface))]);
      }
    }
    expect(below(pairs, 4.5)).toEqual([]);
  });

  /*
   * 가장 빡빡한 자리를 따로 적어 둔다 — **한국이 100%로 켜진 위의 카드**다. 다섯 국가색 중
   * 가장 밝고(2026-09-16 딥 네이비 체계에서 흰색 `#e2e8f0`에서 노랑 `#facc15`로 바뀌었는데
   * **여전히 가장 밝다**), 호버뿐 아니라 업종 행의 키보드 포커스로도 그 상태가 된다
   * (`IndustryStatCard`의 `onFocus` → `highlight`). "호버 중에만"은 면제 사유가 못 된다.
   *
   * ⚠️ **2026-09-17에 이 기준이 하루 안에 두 번 움직였다. 그 경위를 남겨 둔다.**
   *
   * <p><b>내렸다가(4.8 → 4.5) 되돌렸다(4.5 → 4.8).</b> 오너가 카드 뒤로 우주가 비쳐야 한다고 해서
   * `glass` 알파를 90%에서 85%로 내렸더니, 카드가 얇아진 만큼 아래의 노랑이 올라와 여섯 배지가
   * 전부 한 단씩 내려왔다 — 반도체 4.53 · 통신 4.54 · 자동차 4.69 · 금융 4.78. AA는 넘지만
   * 쿠션이 없어져서, 그때는 <b>여유를 파는 선택</b>으로 기준을 4.5까지 내렸다.
   *
   * <p><b>그날 오후 표면 사다리가 남색에서 검정으로 옮겨 가며 그 빚이 저절로 갚아졌다.</b>
   * 카드 색이 `#18223a`에서 `#181a20`으로 어두워지자 같은 자리가 <b>4.95~6.34</b>가 되었다.
   * 그래서 기준을 원래 자리로 되돌린다 — <b>빌린 여유는 갚을 수 있게 되면 갚는다.</b> 기준을
   * 낮춘 채로 두면 다음 사람은 그것이 원래 기준인 줄 안다.
   *
   * <p><b>다음에 이 줄이 빨개지면 답은 "기준을 내린다"가 아니다.</b> 바닥이 밝아졌다는 뜻이므로
   * (국가색·육지·카드 알파·표면 어느 쪽이든) 무엇이 밝아졌는지를 먼저 찾는다. 4.5까지는 내릴
   * 자리가 있지만 그 아래는 헌법 II 위반이라 없다.
   */
  it("가장 밝은 바닥(한국 100% 위 카드)에서 tint까지 얹어도 여유가 남는다", () => {
    const worst = card(over(rgb(token("country-kr")), COUNTRY_FILL_ALPHA.focus, landLit));
    const pairs: [string, number][] = [];
    for (const code of INDUSTRIES) {
      const color = industry(code);
      pairs.push([code, contrast(color, tinted(color, worst))]);
    }
    expect(below(pairs, 4.8)).toEqual([]);
  });

  /*
   * 현금은 **채움 전용**이라 이 요구를 지지 않는다. 대신 그 사실이 흐려지지 않게 단언으로
   * 못 박는다 — 누가 현금 이름을 `text-cash`로 칠하려 하면 이 줄이 먼저 눈에 띈다.
   */
  it("현금은 글자로 쓰지 않는다 — 밝히지 않았고 `industryTextClass`도 색을 주지 않는다", () => {
    expect(contrast(rgb(token("cash")), VOID)).toBeLessThan(4.5);
    expect(industryTextClass(CASH_KEY)).toBe("text-ink-dim");
  });
});

/*
 * ── 색끼리의 거리 — **분류가 판단으로 읽히지 않게 한다.**
 *
 * `TodayHeadlineCard` 1행은 국가·업종·방향 배지가 나란히 선다. 업종색이 에메랄드(호재)나
 * 진홍(악재)을 닮으면 "어느 업종인가"가 "좋은 소식인가"로 읽힌다 — `AGENTS.md §1`이 금지하는
 * 거짓말이다. 아래 숫자는 지금 팔레트의 실측이고, 여유가 아니라 **하한**이다.
 */
describe("축이 섞이지 않는다", () => {
  it("★ 업종색은 의미색 셋과 ΔE 30 이상 떨어져 있다", () => {
    const tight: string[] = [];
    for (const code of INDUSTRIES) {
      for (const name of SEMANTIC) {
        const d = deltaE(industry(code), rgb(token(name)));
        if (d < 30) tight.push(`${code}↔${name}: ${d.toFixed(1)}`);
      }
    }
    expect(tight).toEqual([]);
  });

  /*
   * **붉은 계열을 넣지 않는다**(2026-09-08부터의 규칙). 손익 막대가 아닌데 붉은 조각이 크면
   * "손실이 크다"로 읽힌다. `neon-pink`(악재)와의 거리로 재면 위 단언과 겹치므로, 여기서는
   * **색상환에서 빨강(0°)까지의 각**으로 본다 — 빨강은 주식 화면 전체에서 하락의 색이다.
   *
   * <p>2026-09-16 딥 네이비 체계에서 <b>악재색 자체가 붉은색이 되었다</b>(`#f472d0` 분홍 →
   * `#d36565`). 그전에는 이 각도 단언이 위 ΔE 단언과 다른 것을 재고 있었는데, 이제는 같은
   * 방향을 두 방식으로 잰다 — 그래도 남겨 둔다. ΔE는 <b>그 한 값</b>과의 거리이고 이 각은
   * <b>빨강 구간 전체</b>를 막는다.
   *
   * <p>가장 가까운 것이 자동차(`#f2a86b`, 27°)다. 주황은 빨강의 이웃이라 여유가 얇고,
   * 더 붉히면 이 줄이 빨개진다.
   */
  it("업종색에 붉은 계열이 없다 — 색상환에서 빨강과 20° 이상 떨어져 있다", () => {
    const tight: string[] = [];
    for (const code of INDUSTRIES) {
      const angle = Math.min(hue(industry(code)), 360 - hue(industry(code)));
      if (angle < 20) tight.push(`${code}: ${angle.toFixed(1)}°`);
    }
    expect(tight).toEqual([]);
  });

  /*
   * 여섯이 한자리에 모이는 곳은 **자산 누적 막대**뿐이다(`ui/Meter`의 `AssetMix`). 조각이
   * 서로 붙어 있으므로 거기서 갈리지 않으면 조각 경계가 사라진다. 옛 팔레트의 최솟값은
   * 28.4였고(반도체↔금융), 지금은 그보다 넓다.
   */
  it("업종끼리 ΔE 29 이상 — 누적 막대에서 조각이 갈린다", () => {
    const tight: string[] = [];
    for (let i = 0; i < INDUSTRIES.length; i += 1) {
      for (let j = i + 1; j < INDUSTRIES.length; j += 1) {
        const [a, b] = [INDUSTRIES[i], INDUSTRIES[j]];
        const d = deltaE(industry(a), industry(b));
        if (d < 29) tight.push(`${a}↔${b}: ${d.toFixed(1)}`);
      }
    }
    expect(tight).toEqual([]);
  });

  /*
   * ⚠️ **국가색과는 가까운 짝이 남는다** — 가장 가까운 둘이 <b>자동차↔미국</b>과
   * <b>석유↔한국</b>이다(둘 다 난색끼리). 밝은 구간을 의미색 셋과 국가색 다섯이 이미 차지해
   * 색상환에 자리가 모자랐다. 그래서 이 하한은 낮고, **그 자리를 메우는 것은 색이 아니라
   * 이름이다** — 업종 배지도 국가 배지도 자기 이름을 글자로 갖는다(`AGENTS.md §6`).
   *
   * <p>⚠️ <b>모양으로 갈린다고 적지 않는다.</b> 한때 "국가는 `rounded`, 업종은 `pill`"이라고
   * 써 두었는데 사실이 아니다 — `PriceHeader`·`HoldingsSection`은 업종 배지를 `rounded`로
   * 그리고, `SearchResults`는 배지 모양이 아예 없는 맨 글자다(2026-09-16 리뷰).
   *
   * 단언을 두는 이유는 "더 나빠지지 않게"다 — 업종색을 국가색 쪽으로 더 밀면 빨개진다.
   */
  it("국가색과 ΔE 20 이상 — 좁은 하한이고, 나머지는 이름이 맡는다", () => {
    const tight: string[] = [];
    for (const code of INDUSTRIES) {
      for (const country of COUNTRIES) {
        const d = deltaE(industry(code), rgb(token(`country-${country}`)));
        if (d < 20) tight.push(`${code}↔${country}: ${d.toFixed(1)}`);
      }
    }
    expect(tight).toEqual([]);
  });
});

/**
 * ── 채움 축 (2026-09-18 오너 요청 — *"묵직하게"*).
 *
 * <p><b>왜 축이 둘이 되었나.</b> 글자용 여섯은 4.5:1을 지켜야 해서 어두운 바닥에서 밝을 수밖에
 * 없고, 그 밝기를 1%만 내려도 `자동차↔석유`(ΔE 29.13, 하한 29)가 먼저 무너진다. 채움 위에는
 * 글자가 앉지 않으므로 그 제약이 없다 — 그래서 채움만 내렸다.
 *
 * <p>여기서 붙잡는 것은 <b>내리면서 잃지 않기로 한 둘</b>이다. 문장은 `globals.css`에 있고
 * 이 파일은 숫자를 단언한다.
 */
describe("업종 채움 — 내려도 잃지 않는 둘", () => {
  const fill = (code: string) => rgb(token(`industry-fill-${code}`));

  /** 미달인 짝만 남긴다 — 위 대비 블록의 같은 이름 함수와 한 쌍이다(그쪽은 그 블록의 지역 함수다). */
  const below = (pairs: [string, number][], floor: number) =>
    pairs.filter(([, v]) => v < floor).map(([name, v]) => `${name}: ${v.toFixed(2)}`);

  /** 막대 트랙 — 카드 위 `bg-line-faint/25`. `Meter`·`IndustryRatioBar`가 같은 값을 쓴다. */
  const TRACK = over(rgb(token("line-faint")), 0.25, card(VOID));

  it("여섯 채움 토큰이 `globals.css`에 리터럴로 있다", () => {
    for (const code of INDUSTRIES) expect(token(`industry-fill-${code}`)).toMatch(/^#[0-9a-f]{6}$/i);
  });

  /**
   * ★ **채움은 글자보다 어둡다.** 이 방향이 뒤집히면 "묵직하게"가 조용히 사라지는데, 두 토큰이
   * 따로 있으니 누가 한쪽만 고쳐도 아무 테스트가 말해 주지 않는다.
   */
  it("★ 여섯 모두 글자용보다 어둡다 — 절반 가까이 내린 값이다", () => {
    for (const code of INDUSTRIES) {
      const dark = luminance(fill(code));
      const bright = luminance(industry(code));
      expect(dark, `${code}`).toBeLessThan(bright);
      // 휘도를 선형 공간에서 ×0.5 한 값이라 여유를 두고 0.7배 아래여야 한다.
      expect(dark, `${code}`).toBeLessThan(bright * 0.7);
    }
  });

  /**
   * ★ **조각끼리 갈린다 — 하한이 글자용(29)보다 좁은 20이다.**
   *
   * <p>좁혀도 되는 이유는 채움이 혼자 업종을 말하지 않기 때문이다 — 막대 아래 범례가 색과
   * 이름을 짝지어 주고 조각의 읽음말이 업종과 건수를 갖는다. <b>그 둘이 없는 자리에 이 색을
   * 쓰면 이 하한이 근거를 잃는다.</b>
   */
  it("★ 채움끼리 ΔE 20 이상 — 누적 막대에서 조각이 갈린다", () => {
    const pairs: [string, number][] = [];
    for (let a = 0; a < INDUSTRIES.length; a += 1) {
      for (let b = a + 1; b < INDUSTRIES.length; b += 1) {
        pairs.push([`${INDUSTRIES[a]}↔${INDUSTRIES[b]}`, deltaE(fill(INDUSTRIES[a]!), fill(INDUSTRIES[b]!))]);
      }
    }
    expect(below(pairs, 20)).toEqual([]);
  });

  /**
   * ★ **막대가 트랙에 녹지 않는다.** 여기가 깨지면 조각이 있는 자리와 없는 자리가 구분되지
   * 않아 <b>비율 막대가 비율을 말하지 못한다.</b> 실측하면 휘도를 65%까지 내릴 때 3 아래로
   * 떨어진다 — 그것이 더 내리지 않은 이유다.
   */
  it("★ 여섯 채움이 막대 트랙과 3:1 이상 갈린다", () => {
    const pairs: [string, number][] = INDUSTRIES.map((code) => [code, contrast(fill(code), TRACK)]);
    expect(below(pairs, 3)).toEqual([]);
  });
});

/*
 * ── 표 — **클래스를 문자열로 조립하지 않는다**(`AGENTS.md §1`).
 *
 * `` `bg-industry-${code}` ``는 Tailwind가 빌드 때 못 보고 색이 통째로 빠진다. 세 표가 계약
 * enum을 따라오는지, 그리고 `MAP[key] ?? fallback`의 함정(`lib/lookup`)을 지나는지를 본다.
 */
describe("클래스 표", () => {
  /**
   * ★ **채움은 글자와 다른 토큰을 쓴다**(2026-09-18 — `industry-fill-*`).
   *
   * <p>배지의 tint는 <b>글자용</b>을 쓴다 — 같은 요소 안에서 면과 글자가 한 색의 농담이어야
   * 하고, 그 면에는 글자가 앉으므로 어두워지면 대비 근거(위 tint 합성 단언)가 흔들린다.
   */
  it("★ 채움은 `industry-fill-*`, 글자·배지는 `industry-*`다", () => {
    for (const code of INDUSTRIES) {
      expect(industryFillClass(code)).toBe(`bg-industry-fill-${code}`);
      expect(industryTextClass(code)).toBe(`text-industry-${code}`);
      expect(industryTintClass(code)).toBe(`bg-industry-${code}/10 text-industry-${code}`);
    }
  });

  it("현금은 채움만 갖는다 — 업종이 아니라 아직 아무 데도 안 들어간 몫이다", () => {
    expect(industryFillClass(CASH_KEY)).toBe("bg-cash");
  });

  /*
   * 계약이 업종을 늘렸는데 표가 안 따라온 경우다. **색이 빠져 요소가 사라지는 것보다
   * 무채색으로라도 보이는 편이 낫다** — 채움은 회색 조각, 글자는 2급, 배지는 분류 무채색.
   */
  it("모르는 업종은 무채색으로 떨어진다", () => {
    expect(industryFillClass("biotech")).toBe("bg-line-faint");
    expect(industryTextClass("biotech")).toBe("text-ink-dim");
    expect(industryTintClass("biotech")).toBe("bg-void-2 text-ink-dim");
  });

  /*
   * ★ `MAP[key] ?? fallback`을 쓰지 않는 이유(`lib/lookup.ts`). 객체 리터럴은
   * `Object.prototype`을 상속해 `MAP["constructor"]`가 **함수**를 돌려주고, 함수는 nullish가
   * 아니라 `??`가 발동하지 않는다 — 클래스 자리에 함수가 들어가 색이 통째로 안 붙는다.
   */
  it("★ `constructor`가 와도 상속된 함수가 아니라 폴백이 나온다", () => {
    expect(industryFillClass("constructor")).toBe("bg-line-faint");
    expect(industryTextClass("constructor")).toBe("text-ink-dim");
    expect(industryTintClass("constructor")).toBe("bg-void-2 text-ink-dim");
  });
});
