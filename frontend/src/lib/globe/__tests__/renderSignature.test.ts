import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CountryCode } from "@/api/news";
import {
  destroyGlobeEngine,
  globeRenderSignature,
  initGlobeEngine,
  type GlobeRenderInputs,
} from "../engine";
import { useGlobeStore } from "../store";
import { renderGlobe } from "../render";

/**
 * 같은 그림이면 다시 그리지 않는다 (005 FR-028 · `engine.ts`의 `globeRenderSignature`).
 *
 * <p><b>가드가 틀리는 방향은 둘이고 무게가 다르다.</b> 필요 없는 한 장을 더 그리는 것은
 * 그전과 같은 비용이지만, 필요한 한 장을 건너뛰면 화면이 낡은 그림이거나 빈 캔버스인 채로
 * 남는다. 그래서 이 스위트는 "바뀌면 서명도 바뀐다" 쪽을 값마다 하나씩 단언한다.
 *
 * <p>맨 뒤의 스위트는 순수 함수가 아니라 엔진을 실제로 돌린다 — 백킹 스토어가 바뀐 프레임에서
 * `renderGlobe`까지 실제로 불리는지는 `step()` 안의 호출 순서가 정하는 일이라, 서명만 재서는
 * 알 수 없다.
 */

vi.mock("../render", () => ({
  renderGlobe: vi.fn(),
  invalidateGradients: vi.fn(),
}));

/**
 * 지형 조회를 손으로 끝낸다.
 *
 * <p>실제 `loadGlobeGeo()`는 idle을 기다렸다 `fetch`를 거는데, jsdom에서는 언제 실패로
 * 끝나는지가 실행마다 달라 <b>준비 신호(010 FR-020)를 재는 테스트가 흔들린다.</b> 기본은
 * 영원히 안 끝나는 프로미스라 `geoSettled`가 거짓으로 남고, 필요한 테스트만 {@link settleGeo}로
 * 끝낸다.
 */
const geo = vi.hoisted(() => {
  const state: { fail: (() => void) | null } = { fail: null };
  return {
    state,
    load: () =>
      new Promise<never>((_resolve, reject) => {
        state.fail = () => reject(new Error("지형 없음"));
      }),
  };
});

vi.mock("../geo", () => ({ loadGlobeGeo: geo.load }));

/** 조회를 실패로 끝내고 `.catch`·`.finally`가 돌 때까지 기다린다. */
async function settleGeo(): Promise<void> {
  geo.state.fail?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** 1440×900 화면에서 패널이 닫힌 배경 지구본에 가까운 값이다. */
const BASE: GlobeRenderInputs = {
  lambda: 12.5,
  phi: -4,
  translateX: 720,
  translateY: 450,
  scale: 387,
  hovered: null,
  selected: null,
  highlights: [],
  hasGeo: true,
  palette: 0,
  flags: 0,
  backingW: 1440,
  backingH: 900,
};

function sig(patch: Partial<GlobeRenderInputs> = {}): string {
  return globeRenderSignature({ ...BASE, ...patch });
}

describe("globeRenderSignature — 아무것도 안 바뀌면 같다", () => {
  it("★ 같은 값을 두 번 넣으면 같은 서명이다 — 이것이 건너뛰는 근거다", () => {
    expect(sig()).toBe(sig());
  });

  it("객체가 달라도 값이 같으면 같다 — 매 프레임 새 객체가 들어온다", () => {
    expect(sig({ highlights: ["kr"] })).toBe(sig({ highlights: ["kr"] }));
  });
});

describe("globeRenderSignature — 투영이 바뀌면 바뀐다", () => {
  it("★ 회전이 0.0001도만 바뀌어도 다른 서명이다 — 반올림하지 않는다", () => {
    expect(sig({ lambda: BASE.lambda + 0.0001 })).not.toBe(sig());
    expect(sig({ phi: BASE.phi + 0.0001 })).not.toBe(sig());
  });

  it("★ 소수 열두째 자리까지 살아 있다 — 정면 회전과 관성의 꼬리가 그만큼 잘다", () => {
    expect(sig({ lambda: BASE.lambda + 1e-12 })).not.toBe(sig());
  });

  it("중심이 옮겨 앉으면 바뀐다 — 패널·나라 칸이 오른쪽을 비운다", () => {
    expect(sig({ translateX: BASE.translateX + 0.25 })).not.toBe(sig());
    expect(sig({ translateY: BASE.translateY + 0.25 })).not.toBe(sig());
  });

  it("반지름이 바뀌면 바뀐다 — 나라를 고르면 지구본이 커진다(005 FR-035)", () => {
    expect(sig({ scale: BASE.scale + 0.001 })).not.toBe(sig());
  });
});

describe("globeRenderSignature — 강조 상태가 바뀌면 바뀐다", () => {
  it("★ 호버가 들어오고 나가면 바뀐다", () => {
    expect(sig({ hovered: "kr" })).not.toBe(sig());
    expect(sig({ hovered: "kr" })).not.toBe(sig({ hovered: "us" }));
  });

  it("★ 고른 나라가 바뀌면 바뀐다", () => {
    expect(sig({ selected: "kr" })).not.toBe(sig());
    expect(sig({ selected: "kr" })).not.toBe(sig({ selected: "jp" }));
  });

  it("★ 강조 목록이 바뀌면 바뀐다 (005 FR-023 · 010 FR-004)", () => {
    expect(sig({ highlights: ["kr"] })).not.toBe(sig());
    expect(sig({ highlights: ["kr", "us"] })).not.toBe(sig({ highlights: ["kr"] }));
  });

  /**
   * <b>순서가 다르면 다른 서명이 되는 것이 의도다.</b> `renderGlobe`는 이 목록을 소속 검사로만
   * 쓰므로(`light.ts`의 `countryPaint` — 목록 밖은 `COUNTRY_FILL_ALPHA.dimmed`다) 순서를
   * 바꿔도 그림은 같다. 그래도 정렬하지 않는 이유는 틀리는 방향이다 — 여기서 갈리면
   * <b>필요 없는 한 장을 더 그릴 뿐</b>이고,
   * 정렬은 매 프레임 드는 비용이다. 스토어는 배열을 통째로 갈아 끼우므로(`store.ts`의
   * `highlight`) 같은 나라가 순서만 바뀌어 들어오는 경로도 실제로는 없다.
   */
  it("순서만 달라도 다른 서명이다 — 한 장 더 그리는 쪽으로만 틀린다", () => {
    expect(sig({ highlights: ["kr", "us"] })).not.toBe(sig({ highlights: ["us", "kr"] }));
  });

  it("★ 나라 코드가 칸을 넘어 새지 않는다 — 호버와 선택은 자리가 다르다", () => {
    expect(sig({ hovered: "kr", selected: null })).not.toBe(
      sig({ hovered: null, selected: "kr" }),
    );
  });

  it("★ 없음(`-`)과 강조 목록 비어 있음이 섞이지 않는다", () => {
    expect(sig({ hovered: null, highlights: ["kr"] })).not.toBe(
      sig({ hovered: "kr", highlights: [] }),
    );
  });
});

describe("globeRenderSignature — 바깥에서 도착하는 것들", () => {
  it("★ 지형이 도착하면 바뀐다 — 구체만 그려진 화면이 대륙으로 바뀐다", () => {
    expect(sig({ hasGeo: false })).not.toBe(sig({ hasGeo: true }));
  });

  it("★ 팔레트 판이 오르면 바뀐다 — 테마가 바뀌면 색을 다시 굽는다", () => {
    expect(sig({ palette: 1 })).not.toBe(sig({ palette: 0 }));
  });

  /**
   * ★ 이것이 없으면 <b>정지 상태에서 국기가 영영 그려지지 않는다.</b> 이미지는 비동기로
   * 도착하는데(`flags.ts`의 `loadGlobeFlags`) 도착만으로는 투영도 강조도 바뀌지 않는다.
   */
  it("★ 국기 판이 오르면 바뀐다 — 늦게 온 국기가 그려진다", () => {
    expect(sig({ flags: 1 })).not.toBe(sig({ flags: 0 }));
    expect(sig({ flags: 5 })).not.toBe(sig({ flags: 4 }));
  });
});

describe("globeRenderSignature — 캔버스 백킹 스토어", () => {
  /**
   * ★ <b>`resizeToHost`가 `canvas.width`에 쓰는 순간 캔버스가 지워진다.</b> 그 프레임을
   * 건너뛰면 빈 캔버스가 화면에 남는다. 창 크기·패널 폭이 바뀐 경우는 `translate`·`scale`도
   * 함께 움직이지만, <b>DPR만 바뀌는 경로는 그렇지 않다</b> — 투영이 CSS 픽셀 기준이라
   * (`engine.ts`의 `fitProjection`) 이 두 값 말고는 달라지는 것이 하나도 없다.
   */
  it("★ 투영이 그대로여도 백킹 크기가 바뀌면 다른 서명이다 (DPR만 바뀐 프레임)", () => {
    const dpr1 = sig({ backingW: 1440, backingH: 900 });
    const dpr2 = sig({ backingW: 2880, backingH: 1800 });
    expect(dpr2).not.toBe(dpr1);
  });

  it("가로만 바뀌어도 바뀐다", () => {
    expect(sig({ backingW: BASE.backingW + 1 })).not.toBe(sig());
  });

  it("세로만 바뀌어도 바뀐다", () => {
    expect(sig({ backingH: BASE.backingH + 1 })).not.toBe(sig());
  });

  it("★ 가로와 세로가 자리를 바꿔도 구분된다", () => {
    expect(sig({ backingW: 900, backingH: 1440 })).not.toBe(
      sig({ backingW: 1440, backingH: 900 }),
    );
  });
});

/**
 * 값 하나를 바꿀 때마다 서명이 바뀌는지 한 번에 훑는다 — 필드를 더하고 이 함수에
 * 넣는 것을 잊으면 여기서 잡힌다.
 */
describe("globeRenderSignature — 모든 입력이 서명에 들어 있다", () => {
  const CHANGES: [keyof GlobeRenderInputs, Partial<GlobeRenderInputs>][] = [
    ["lambda", { lambda: 99 }],
    ["phi", { phi: 9 }],
    ["translateX", { translateX: 1 }],
    ["translateY", { translateY: 1 }],
    ["scale", { scale: 1 }],
    ["hovered", { hovered: "cn" as CountryCode }],
    ["selected", { selected: "cn" as CountryCode }],
    ["highlights", { highlights: ["de"] }],
    ["hasGeo", { hasGeo: false }],
    ["palette", { palette: 7 }],
    ["flags", { flags: 7 }],
    ["backingW", { backingW: 1 }],
    ["backingH", { backingH: 1 }],
  ];

  it.each(CHANGES)("★ %s가 바뀌면 서명이 바뀐다", (_field, patch) => {
    expect(sig(patch)).not.toBe(sig());
  });

  it("★ 열세 개를 전부 덮는다 — 필드를 더하면 이 수도 함께 는다", () => {
    expect(CHANGES).toHaveLength(Object.keys(BASE).length);
  });
});

/**
 * 엔진을 실제로 돌려 본다.
 *
 * <p>여기서만 알 수 있는 것이 둘이다 — ① 백킹 스토어가 바뀐 프레임에서 `renderGlobe`가
 * 실제로 다시 불리는가(빈 캔버스가 남지 않는가), ② 건너뛰는 프레임에서도 `markRenderReady`
 * 분기를 지나가는가(010 FR-020의 가림막이 열리는가).
 */
describe("step() — 그림이 그대로면 건너뛴다", () => {
  const drawn = vi.mocked(renderGlobe);
  const host = { w: 1440, h: 900 };
  let dpr = 1;
  let queue: FrameRequestCallback[] = [];
  let ts = 0;

  /**
   * 한 프레임 돌린다.
   *
   * <p>지금 예약된 콜백만 비운다 — 다음 프레임 예약이 그 콜백 안에서 다시 쌓이므로 큐를
   * 돌면서 비우면 멈추지 않는다.
   */
  function frame(): void {
    ts += 100;
    const due = queue;
    queue = [];
    for (const cb of due) cb(ts);
  }

  /**
   * 첫 그림이 나올 때까지 돌린다 — <b>두 프레임이 든다.</b>
   *
   * <p>`tick`이 `engine.lastTs`를 <b>0이면 거짓</b>으로 읽어(`engine.ts`) 첫 프레임의 간격을
   * 0으로 두고, `step()`은 `dtMs <= 0`이면 곧바로 돌아온다.
   */
  function firstPaint(): void {
    frame();
    frame();
  }

  beforeEach(() => {
    drawn.mockClear();
    host.w = 1440;
    host.h = 900;
    dpr = 1;
    ts = 0;
    queue = [];
    geo.state.fail = null;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      queue.push(cb);
      return queue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      get: () => dpr,
    });

    const slot = document.createElement("div");
    slot.id = "globe-backdrop";
    // jsdom은 레이아웃을 계산하지 않아 `clientWidth`가 늘 0이다 — 0이면 `step()`이 곧바로 돌아온다.
    Object.defineProperty(slot, "clientWidth", { configurable: true, get: () => host.w });
    Object.defineProperty(slot, "clientHeight", { configurable: true, get: () => host.h });
    document.body.appendChild(slot);

    /*
     * `stage`로 둔다. 배경(`backdrop`)은 24fps로 묶여 있어 프레임 수를 세기 번거롭고,
     * DPR 상한이 1이라(`GLOBE_DPR_CAP`) DPR이 바뀌는 경로 자체를 볼 수 없다.
     */
    useGlobeStore.setState({ renderReady: false });
    useGlobeStore.getState().enterStage();
    initGlobeEngine();
  });

  afterEach(() => {
    destroyGlobeEngine();
    // `leaveStage`가 호버·선택까지 비운다 — 다음 테스트가 앞 테스트의 나라를 물려받지 않는다.
    useGlobeStore.getState().leaveStage();
    useGlobeStore.setState({ renderReady: false });
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("★ 첫 프레임은 반드시 그린다 — 직전 서명이 없다", () => {
    firstPaint();
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("★ 아무것도 바뀌지 않으면 그리지 않는다 (호버로 자전이 멈춘 화면)", () => {
    // 커서가 나라 위에 있으면 `shouldAutoSpin`이 거짓이라 지구본이 완전히 멈춘다(005 FR-028).
    useGlobeStore.getState().hover("kr");
    firstPaint();
    expect(drawn).toHaveBeenCalledTimes(1);

    drawn.mockClear();
    frame();
    frame();
    frame();
    expect(drawn).not.toHaveBeenCalled();
  });

  it("★ 가드가 없던 때와 견준다 — 자전이 도는 동안에는 프레임마다 그린다", () => {
    firstPaint();
    drawn.mockClear();
    frame();
    frame();
    expect(drawn).toHaveBeenCalledTimes(2);
  });

  it("★ 호버가 바뀌면 멈춘 상태에서도 다시 그린다", () => {
    useGlobeStore.getState().hover("kr");
    firstPaint();
    drawn.mockClear();

    frame();
    expect(drawn).not.toHaveBeenCalled();

    useGlobeStore.getState().hover("us");
    frame();
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  /**
   * ★ <b>요구사항 2의 회귀다.</b> DPR만 바뀌면 투영은 CSS 픽셀 기준이라 그대로이고
   * 백킹 스토어만 커진다. 서명에서 백킹 크기를 빼면 이 프레임이 건너뛰어지는데,
   * `resizeToHost`가 `canvas.width`에 쓰면서 캔버스를 이미 지운 뒤라
   * <b>화면에 빈 캔버스가 남는다.</b>
   */
  it("★ DPR만 바뀐 프레임도 다시 그린다 — 지워진 캔버스가 남지 않는다", () => {
    useGlobeStore.getState().hover("kr");
    firstPaint();
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.width).toBe(1440);
    drawn.mockClear();

    frame();
    expect(drawn).not.toHaveBeenCalled();

    dpr = 2;
    frame();
    // 캔버스가 실제로 지워졌다는 증거다 — 백킹 스토어에 값을 쓰면 그림이 날아간다.
    expect(canvas.width).toBe(2880);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it("★ 상자 크기가 바뀐 프레임도 다시 그린다", () => {
    useGlobeStore.getState().hover("kr");
    firstPaint();
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    drawn.mockClear();

    frame();
    expect(drawn).not.toHaveBeenCalled();

    host.w = 1200;
    frame();
    expect(canvas.width).toBe(1200);
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  /**
   * ★ <b>건너뛰는 분기가 이 신호를 먹으면 랜딩 가림막이 열리지 않는 문이 된다</b>(010 FR-020).
   * 지형 조회가 끝나는 시점에 화면이 멈춰 있을 수 있으므로, 준비 신호는 그리기와 별개로
   * 매 프레임 판정해야 한다.
   */
  it("★ 건너뛴 프레임에서도 준비 신호를 알린다", async () => {
    useGlobeStore.getState().hover("kr");
    firstPaint();
    drawn.mockClear();
    expect(useGlobeStore.getState().renderReady).toBe(false);

    // 성공이든 실패든 `geoSettled`만 참이면 된다(`engine.ts`의 `geoSettled` 주석).
    await settleGeo();

    frame();
    expect(drawn).not.toHaveBeenCalled();
    expect(useGlobeStore.getState().renderReady).toBe(true);
  });
});
