import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { channels } from "../globe/palette";

/**
 * 색 토큰의 대비 — **헌법 II와 `AGENTS.md §1`을 실행 가능한 단언으로 바꾼다.**
 *
 * <p><b>왜 생겼나 (2026-09-17).</b> `screens.md §2-9`가 대비표를 손으로 들고 있었는데, 그 표는
 * 2026-09-11 다크 전환 때의 값이다. 그 뒤 2026-09-15·16의 딥 네이비 개편이 기반 토큰을 전부
 * 옮겼고 표는 따라오지 않았다. 그래서 <b>악재색이 카드 위에서 4.43:1</b>인 채로 반년 가까이
 * 지나갔다 — 표에는 6.83:1이라고 적혀 있었다.
 *
 * <p><b>왜 기존 테스트가 못 잡았나.</b> `globe/__tests__/light.test.ts`는 <b>지구본 위에 얹힌</b>
 * 카드만 잰다. 지구본이 없는 22개 화면의 맨 표면과 <b>채움색 위의 글자</b>는 아무도 보고 있지
 * 않았다. 이 파일이 그 빈자리를 맡는다 — 지구본이 들어가는 자리는 여전히 `light.test.ts`가 갖고,
 * 여기서는 되풀이하지 않는다.
 *
 * <p><b>색은 `globals.css`에서 읽는다.</b> 값을 여기 베껴 두면 CSS만 고쳐도 통과한다 —
 * `light.test.ts`가 2026-09-11 리뷰에서 같은 지적을 받고 택한 방식이고, 합성·휘도 계산도 그
 * 파일과 같은 규칙이다. <b>토큰을 고치면 이 테스트가 빨개지는 것이 목적이다.</b>
 */
const THEME = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

/** `@theme`의 `--color-<name>` 값. 별칭(`var(...)`)은 풀지 않으므로 기본 사다리의 이름만 쓴다. */
function token(name: string): string {
  const match = THEME.match(new RegExp(`--color-${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`globals.css에 --color-${name} 토큰이 없다`);
  return match[1].trim();
}

type Rgb = [number, number, number];

const rgb = (value: string): Rgb => channels(value).slice(0, 3) as Rgb;

/**
 * 토큰 값에 적힌 알파. **카드(`glass`)에는 쓰지 않는다** — 그 알파는 토큰이 아니라
 * `--glass-alpha`가 갖는다(아래 {@link glassAlpha}). 테두리처럼 값이 토큰 안에 있는 것만 쓴다.
 */
const alphaOf = (value: string) => channels(value)[3];

/**
 * 카드의 알파 — **이 파일은 배경(`backdrop`) 값을 쓴다.**
 *
 * <p>2026-09-17에 알파가 화면을 따르게 되었다(`globals.css`의 `--glass-alpha`). 여기서 재는
 * 것은 <b>지구본이 배경으로 깔리거나 없는 22개 화면</b>의 표면이다. 지구본이 100%로 깔린
 * 뉴스 첫 화면은 `globe/__tests__/light.test.ts`가 무대 값으로 따로 잰다.
 *
 * <p>둘을 갈라 두지 않으면 한쪽이 반드시 틀린 값으로 통과한다 — 배경 값으로 무대를 재면
 * 미달을 놓치고, 무대 값으로 배경을 재면 쓸 수 있는 투명함을 못 쓴다.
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

/** 알파 합성. 위에 얹는 색과 그 알파, 그리고 아래 색을 받는다. */
const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb =>
  [0, 1, 2].map((i) => top[i] * alpha + bottom[i] * (1 - alpha)) as Rgb;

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

const VOID = rgb(token("void"));

/**
 * 글자가 실제로 앉는 네 표면.
 *
 * <p><b>`glass`는 합성한 값이다.</b> 토큰은 반투명이라 그 자체로는 대비를 잴 수 없고, 바닥 위에
 * 얹혀야 색이 된다. 지구본이 없는 화면에서 그 바닥은 `void`다 — 지구본이 깔린 자리는
 * `light.test.ts`가 겹친 층까지 따로 잰다.
 */
const SURFACES: Record<string, Rgb> = {
  void: VOID,
  "void-2": rgb(token("void-2")),
  "void-lit": rgb(token("void-lit")),
  glass: over(rgb(token("glass")), glassAlpha("backdrop"), VOID),
};

/** 텍스트 3단 (`AGENTS.md §1`). 3급까지 네 표면 전부에서 AA를 넘어야 한다. */
const TEXT = ["ink", "ink-dim", "ink-faint"] as const;

/** 의미색 셋. **글자로 쓰인다** — 손익·등락률이 이 색이므로 텍스트와 같은 잣대를 받는다. */
const MEANING = ["neon-blue", "neon-pink", "neon-emerald"] as const;

/** 채움색. 이 위에 얹히는 글자는 `on-accent` 하나다(`screens.md §2-2`). */
const FILLS = ["neon-blue", "neon-pink", "neon-emerald", "beak"] as const;

const AA = 4.5;

describe("텍스트 3단 — 네 표면 어디서나 AA", () => {
  for (const name of TEXT) {
    it(`\`${name}\`이 void · void-2 · void-lit · glass에서 4.5:1을 넘는다`, () => {
      const color = rgb(token(name));
      const tight: string[] = [];
      for (const [surface, bed] of Object.entries(SURFACES)) {
        const ratio = contrast(color, bed);
        if (ratio < AA) tight.push(`${surface}: ${ratio.toFixed(2)}`);
      }
      expect(tight, `${name}이 AA 미달인 표면`).toEqual([]);
    });
  }
});

describe("의미색 셋 — 글자로 쓰이므로 텍스트와 같은 잣대다", () => {
  /*
   * <b>이 묶음이 2026-09-17에 악재색을 잡았다.</b> `signTone()`이 손실·하락에 주는
   * `text-neon-pink`는 카드 위 숫자다 — 지갑·포트폴리오·랭킹이 전부 그 자리다. 딥 네이비
   * 개편이 악재색을 자홍(`#f472d0`)에서 붉은색으로 옮기면서 휘도가 내려갔고, 카드 위에서
   * 4.43:1이 되었다. 표에는 6.83:1이라고 적혀 있어 아무도 몰랐다.
   *
   * <b>"비텍스트라 예외"가 통하지 않는 자리다.</b> 의미색은 값 자체를 말하는 글자에 붙는다.
   */
  for (const name of MEANING) {
    it(`\`${name}\`이 네 표면에서 4.5:1을 넘는다 — 값을 말하는 글자다`, () => {
      const color = rgb(token(name));
      const tight: string[] = [];
      for (const [surface, bed] of Object.entries(SURFACES)) {
        const ratio = contrast(color, bed);
        if (ratio < AA) tight.push(`${surface}: ${ratio.toFixed(2)}`);
      }
      expect(tight, `${name}이 AA 미달인 표면`).toEqual([]);
    });
  }
});

describe("채움색 위의 글자는 `on-accent`다", () => {
  /*
   * <b>다크에서 글자가 뒤집혔다</b>(`screens.md §2-2`). 라이트의 `neon-blue`(`#1462cf`)는 어두워
   * 흰 글자였는데, 다크의 채움은 밝아서 흰 글자가 2점대다. 그래서 `--color-on-accent`를 두고
   * `Button`·`Chip`·내비의 활성 상태가 그것을 쓴다.
   *
   * <b>흰 글자가 미달인 것까지 함께 단언한다.</b> 값이 아니라 결정을 지키기 위해서다 — 누가
   * "흰 글자가 더 또렷하다"며 되돌리면 여기가 빨개져야 한다.
   */
  const ON_ACCENT = rgb(token("on-accent"));
  const WHITE: Rgb = [255, 255, 255];

  for (const name of FILLS) {
    it(`\`${name}\` 채움 위에서 \`on-accent\`가 4.5:1을 넘는다`, () => {
      expect(contrast(ON_ACCENT, rgb(token(name)))).toBeGreaterThanOrEqual(AA);
    });
  }

  it("흰 글자는 네 채움 어디서도 미달이다 — `text-white`로 되돌리지 않는 근거", () => {
    const passing = FILLS.filter((name) => contrast(WHITE, rgb(token(name))) >= AA);
    expect(passing, "흰 글자가 통과하는 채움이 생겼다면 §2-2를 다시 본다").toEqual([]);
  });
});

describe("표면 사다리는 한 계열 위에서 한 단씩 밝아진다", () => {
  /*
   * <b>2026-09-15 오너 요청</b> — *"화면 전체가 동일한 dark design system 안에 있는 것처럼"*.
   * 그전까지 이 값들은 거의 중성 회색이라 지구본만 파랗고 레일과 카드는 검정·회색으로 따로
   * 놀았다. 네 값을 같은 남색 축에 올리고 명도만 한 단씩 올린 것이 그 답이다.
   *
   * <b>문장으로 두면 다음 사람이 회색을 한 칸 끼워 넣는다.</b> 그래서 숫자로 붙잡는다.
   */
  const LADDER = ["void", "void-lit", "rail", "void-2"] as const;

  it("네 표면이 어두운 것부터 순서대로 밝아진다", () => {
    const steps = LADDER.map((name) => ({ name, y: luminance(rgb(token(name))) }));
    const sorted = [...steps].sort((a, b) => a.y - b.y).map((s) => s.name);
    expect(sorted).toEqual([...LADDER]);
  });

  /*
   * <b>2026-09-17에 표면이 검정으로 갔지만 이 단언은 남는다.</b> 오너 요청은 *"고급스러운 검정"*
   * 이었고 값은 채도 8~10%까지 내려왔는데, <b>축까지 버리지는 않았다</b> — 채도를 0으로 두면
   * 2026-09-15에 되돌렸던 자리로 정확히 돌아간다(*"지구본만 파랗고 레일과 카드는 따로 논다"*).
   *
   * <p>그래서 이 테스트가 재는 것은 "얼마나 파란가"가 아니라 <b>"축 위에 있는가"</b>다. 눈에
   * 검정으로 보이는 것과 채널이 중성인 것은 다른 문제이고, 화면에서 갈리는 것은 후자다.
   */
  it("넷 다 파랑이 우세하다 — 채도를 0으로 내리면 지구본만 따로 논다", () => {
    const neutral = LADDER.filter((name) => {
      const [r, g, b] = rgb(token(name));
      return !(b > g && g >= r);
    });
    expect(neutral, "축을 벗어난 표면").toEqual([]);
  });
});

describe("카드의 기본은 50%다 — 뉴스 첫 화면만 예외", () => {
  /*
   * <b>2026-09-17 오너 결정</b> — 카드 형태의 컴포넌트는 전부 50%다. 처음에는 주식 화면에만
   * 주는 장치(`useGlassAlpha("sheer")`)였는데, 그 화면이 나은 것으로 확인되어 기본으로 올렸다.
   *
   * <p><b>글자는 얇아질수록 오히려 편해진다.</b> 바탕이 검정이라 카드가 투명해지면 카드가
   * 어두워지고, 밝은 글자와의 대비는 오른다. 그래서 여기서 지키는 것은 글자가 아니라
   * <b>카드가 카드로 보이는가</b>다. 그 일은 테두리와 윗변의 빛이 한다(아래 묶음).
   *
   * <p>재는 바닥을 <b>배경 지구본 위</b>로 잡는다. 22개 화면에 지구본이 36%로 깔리므로 카드
   * 아래가 맨 바탕이 아니다 — 맨 바탕으로 재면 실제보다 어두운 카드를 재게 된다.
   */
  const land = over(rgb(token("globe-land")), 1, rgb(token("globe")));
  const landLit = over(rgb(token("globe-land-lit")), 1, land);
  const backdropGlobe = over(landLit, 0.36, VOID);
  const card50 = over(rgb(token("glass")), glassAlpha("backdrop"), backdropGlobe);

  it("기본이 50%다 — 카드 형태의 컴포넌트가 쓰는 값이다", () => {
    expect(glassAlpha("backdrop")).toBe(0.5);
  });

  /*
   * 순서가 규칙이다. <b>뒤가 밝을수록 카드가 두꺼워야 한다</b> — 뒤집히면 둘을 바꿔 적은 것이다.
   */
  it("무대가 기본보다 두껍다 — 뉴스 첫 화면은 지구본이 100%로 깔린다", () => {
    expect(glassAlpha("stage")).toBeGreaterThan(glassAlpha("backdrop"));
  });

  /*
   * <b>레일도 같은 알파를 쓴다</b> (2026-09-17 오너 지적 — *"지금 거래소는 50% 반투명 아니야?"*).
   *
   * <p>색은 레일이 자기 것을 갖지만(표면 사다리에서 카드보다 한 단 어둡다) <b>얼마나 비치는가는
   * 화면의 성질</b>이다. 따로 두었더니 주식 화면에서 카드는 50%인데 레일만 75%로 남아 한 화면에
   * 투명도가 둘이 되었다.
   *
   * <p>⚠️ <b>레일에 알파를 고정하면 둘 중 하나를 잃는다.</b> 50%로 고정하면 뉴스 첫 화면에서
   * 3급이 3.56:1로 미달하고, 75%로 고정하면 주식 화면에서 카드와 어긋난다.
   */
  it("레일이 카드와 같은 알파를 쓴다 — 한 화면에 투명도가 둘이 되지 않는다", () => {
    expect(token("rail")).toContain("var(--glass-alpha)");
  });

  it("레일 위에서도 3급이 지난다 — 22개 화면의 바닥은 배경 지구본이다", () => {
    const railOnGlobe = over(rgb(token("rail")), glassAlpha("backdrop"), backdropGlobe);
    expect(contrast(rgb(token("ink-faint")), railOnGlobe)).toBeGreaterThanOrEqual(AA);
  });

  it("50%에서도 텍스트 3단과 의미색이 배경 지구본 위에서 AA를 넘는다", () => {
    const tight: string[] = [];
    for (const name of [...TEXT, ...MEANING]) {
      const ratio = contrast(rgb(token(name)), card50);
      if (ratio < AA) tight.push(`${name}: ${ratio.toFixed(2)}`);
    }
    expect(tight, "얇은 카드 위에서 AA 미달").toEqual([]);
  });

  /*
   * ⚠️ <b>여기가 이 값의 진짜 한계다.</b> 50%에서 카드 면은 바탕과 1.06:1로 <b>면만으로는
   * 카드가 어디서 시작하는지 알 수 없다.</b> 그래도 되는 이유는 테두리가 1.4.11의 3:1을
   * 넘기 때문이고, 그 단언이 아래 묶음에 있다. <b>둘은 한 쌍이다</b> — 테두리를 흐리게
   * 하면서 이 값을 더 내리면 카드가 통째로 사라진다.
   */
  it("얇은 카드는 면으로 경계를 만들지 못한다 — 그 일은 선과 빛이 한다", () => {
    const onVoid = over(rgb(token("glass")), glassAlpha("backdrop"), VOID);
    // 면은 아무 일도 하지 않는다 — 카드의 존재는 전적으로 아래 둘에 달려 있다.
    expect(contrast(onVoid, VOID)).toBeLessThan(1.1);

    const edge = over(rgb(token("glass-border")), alphaOf(token("glass-border")), onVoid);
    const sheen = over(rgb(token("glass-sheen")), alphaOf(token("glass-sheen")), onVoid);
    // 둘 다 살아 있어야 한다. 한쪽만 남기면 카드가 흘러내리거나(선만) 아래가 사라진다(빛만).
    expect(contrast(edge, onVoid)).toBeGreaterThan(1.15);
    expect(contrast(sheen, onVoid)).toBeGreaterThan(contrast(edge, onVoid));
  });
});

describe("카드의 경계는 선이 아니라 빛이 만든다", () => {
  /*
   * <b>이 묶음은 하루에 두 번 방향이 뒤집혔다. 그 경위가 이 테스트의 내용이다.</b>
   *
   * <p><b>① 안 보였다.</b> 오너가 *"외곽선 + 반투명 blur"*를 요청해 테두리를 흰빛으로 바꿨는데
   * 화면은 그대로였다. 테두리는 바탕이 아니라 <b>카드 표면 위에</b> 얹힌다는 것을 놓쳐서다 —
   * 이전 남색 1.6:1, 새로 얹은 흰빛 28%도 1.81:1이었다.
   *
   * <p><b>② 너무 또렷했다.</b> 1.4.11(비텍스트 3:1)을 근거로 52%까지 올렸더니 *"너무 뚜렷해서
   * 별로다"*가 돌아왔다. 특히 주식 화면 — 채움이 50%라 면이 안 보이고 <b>선만 남아 카드가
   * 선으로 그은 사각형</b>이 되었다.
   *
   * <p>⚠️ <b>1.4.11을 근거로 삼은 것이 틀렸다.</b> 그 기준은 조작에 필요한 UI 컴포넌트를
   * 식별하는 정보에 걸린다. 카드는 묶어 주는 그릇이고, 3:1을 져야 하는 것은 그 안의
   * 버튼·입력이다. 접근성 하한이 아니라 <b>디자인 판단</b>이었던 것을 기준으로 착각했다.
   *
   * <p><b>그래서 재는 것을 바꿨다.</b> "선이 얼마나 진한가"가 아니라 <b>"카드가 카드로
   * 읽히는가"</b>다 — 선은 옅게(14%) 두고 <b>윗변의 빛</b>이 존재감을 맡는다. 방향이 있는 빛은
   * 균일한 테보다 덜 딱딱하면서 면을 세운다. 지구본이 좌상단 광원 하나로 칠해지는 것과 같은
   * 규칙이다(`globe/light.ts`).
   */
  it("선은 옅고 빛이 그보다 진하다 — 존재감의 주인이 바뀌었다", () => {
    const surface = SURFACES.glass;
    const edge = over(rgb(token("glass-border")), alphaOf(token("glass-border")), surface);
    const sheen = over(rgb(token("glass-sheen")), alphaOf(token("glass-sheen")), surface);

    // 선이 빛보다 진해지면 다시 "그은 사각형"이다 — ②로 돌아간다.
    expect(contrast(sheen, surface)).toBeGreaterThan(contrast(edge, surface));
    // 그렇다고 선을 지우지는 않는다. 아래·옆이 사라지면 카드가 흘러내린다.
    expect(alphaOf(token("glass-border"))).toBeGreaterThan(0);
  });

  /*
   * <b>①로 돌아가지 않기 위한 하한이다.</b> "안 보인다"고 한 그 값(카드 위 1.6:1)은 선과 빛을
   * 합쳐도 넘지 못할 세기였다. 지금은 빛이 그 역할을 하므로 <b>빛에 하한을 건다.</b>
   */
  it("윗변의 빛은 `① 안 보인다`의 세기를 넘는다", () => {
    const surface = SURFACES.glass;
    const sheen = over(rgb(token("glass-sheen")), alphaOf(token("glass-sheen")), surface);
    expect(contrast(sheen, surface)).toBeGreaterThanOrEqual(1.6);
  });
});

describe("`line-faint`는 비텍스트 전용이다", () => {
  /*
   * 구분선·스켈레톤·차트 보조선이 쓴다. 1.4.11의 3:1은 <b>UI 컴포넌트와 그래픽 객체</b>가
   * 대상이고 장식 구분선은 해당하지 않으므로(`screens.md §2-9`) 여기서는 <b>글자로 쓰이지
   * 않는다는 것</b>만 지킨다 — 이 색이 AA를 넘을 일은 없으니, 넘지 못한다는 사실을 적어 두어
   * 누가 글자에 쓰려 할 때 근거가 되게 한다.
   */
  it("네 표면 어디서도 글자로 쓸 만큼의 대비가 없다", () => {
    const color = rgb(token("line-faint"));
    const passing = Object.entries(SURFACES).filter(([, bed]) => contrast(color, bed) >= AA);
    expect(passing.map(([name]) => name), "글자로 쓸 수 있게 밝아졌다면 역할을 다시 정한다").toEqual([]);
  });
});
