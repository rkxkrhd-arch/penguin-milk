import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGlobeStore } from "@/lib/globe/store";
import { LandingLoader, __LOADER_PENGUIN, __LOADER_TIMING } from "../LandingLoader";
import { NONE_PAINTED, usePaintGates } from "../paintGates";

/**
 * 랜딩의 가림막 (010 FR-020).
 *
 * ⚠️ **여기서 지키는 것은 다섯이다. 어기면 랜딩을 잃는다.**
 *
 * ① **첫 페인트에 있다.** 마운트 뒤에 켜면 가릴 것을 이미 보여 준 뒤다.
 * ② **준비되기 전에 100을 보이지 않는다.** 100을 보인 채로 검정이 남아 있으면 그 숫자는
 *    거짓이고 화면은 멈춘 것으로 읽힌다(`AGENTS.md §3`).
 * ③ **준비되면 걷힌다.** 이것이 이 컴포넌트가 있는 이유다.
 * ④ **준비 신호가 오지 않아도 걷힌다.** 지형 fetch는 실패할 수 있고(`geo.ts`는 조용히
 *    삼킨다), 그때 문을 계속 막으면 **랜딩을 통째로 잃는다.** 지구본이 없어도 나머지 칸은
 *    읽을 수 있다.
 * ⑤ **지구본 하나가 아니라 첫 화면의 층 셋을 기다린다**(2026-09-10 오너 요청 ㉒ ·
 *    `paintGates.ts`). 지구본만 보고 걷히면 오로라가 뒤늦게 들어오고 워드마크가 글꼴이 오며
 *    눈앞에서 바뀐다 — 가림막이 가리려던 일이 그대로 일어난다.
 *
 * **가짜 타이머를 쓴다.** 천장이 6초라 진짜 시간으로 재면 테스트 하나가 6초를 쓴다.
 * `requestAnimationFrame`과 `performance`도 함께 가짜로 만들어야 한다 — 세는 루프가 rAF의
 * 타임스탬프와 `performance.now()`를 함께 읽으므로, 한쪽만 가짜면 두 시계가 어긋나 마감
 * 진행률이 음수가 된다.
 *
 * **글꼴 층은 jsdom에서 저절로 열린다.** `document.fonts`가 없으면 기다릴 신호가 없어 곧바로
 * 그려진 것으로 친다(`trackFontsPainted`). 글꼴을 기다리는 경로는 아래에서 `document.fonts`를
 * 직접 만들어 본다.
 */

const FAKE = [
  "setTimeout",
  "clearTimeout",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "performance",
  "Date",
] as const;

/** 화면에 보이는 숫자. `aria-hidden`이라 접근성 쿼리로는 잡히지 않는다. */
function shownCount(): number {
  const el = document.querySelector("[data-landing-loader] .num");
  return Number(el?.textContent);
}

function loaderPresent(): boolean {
  return document.querySelector("[data-landing-loader]") !== null;
}

/**
 * 검정 판 — 겉 상자의 유일한 `div` 자식이다.
 *
 * 겉과 안이 나뉜 이유는 애니메이션이 둘이기 때문이다(안전 밸브와 걷히는 연출). 겉에는
 * `noscript`도 함께 있으므로 `firstElementChild`로 잡지 않는다.
 */
function panel(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-landing-loader] > div")!;
}

/** 펭귄. `aria-hidden`이라 접근성 쿼리로는 잡히지 않는다. */
function penguin(): HTMLImageElement {
  return document.querySelector<HTMLImageElement>("[data-landing-loader] img")!;
}

/**
 * `landing.css`의 원문 — 가림막의 두 애니메이션(`loader-out`·`loader-bail`)이 거기 있다
 * (2026-09-10에 `globals.css`에서 옮겼다).
 *
 * ⚠️ **`import.meta.url`로 열 수 없다** — vitest가 변환한 모듈의 그 값은 `file:` 스킴이
 * 아니어서 `readFileSync`가 거부한다. vitest의 루트는 설정 파일이 있는 `frontend`이므로
 * 거기서부터의 상대 경로로 읽는다.
 */
function landingCss(): string {
  return readFileSync(resolve(process.cwd(), "src/app/landing.css"), "utf8");
}

/** 프레임을 흘린다. rAF와 타이머가 같은 가짜 시계를 쓴다. */
function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/**
 * 마감(선형 질주)과 걷히는 시간을 **차례로** 흘려 가림막이 사라지기까지 간다.
 *
 * ⚠️ **한 번에 흘리면 사라지지 않는다.** 마감이 끝나며 부르는 `setPhase("leaving")`의 후속
 * effect — 걷히는 타이머를 거는 일 — 는 `act()`가 끝날 때 비로소 돈다. 시계를 한 번에 밀면
 * 그 타이머는 **이미 지나간 시각에 등록되어** 다시 밀어 주기 전까지 발동하지 않는다.
 * 실제 브라우저에서는 시계가 스스로 가므로 이런 일이 없다.
 */
function settleUntilGone(finishMs = 600) {
  advance(finishMs);
  advance(__LOADER_TIMING.LEAVE_MS + 50);
}

/** 지구본이 준비됐다 — 2026-09-09까지는 이것 하나가 걷히는 조건이었다. */
function globeReady() {
  act(() => {
    useGlobeStore.getState().markRenderReady();
  });
}

/** 오로라가 첫 프레임을 그렸다(또는 그릴 수 없음을 알았다). `HeroAurora`가 부르는 것과 같다. */
function auroraPainted() {
  act(() => {
    usePaintGates.getState().markPainted("aurora");
  });
}

/** 첫 화면의 층이 전부 그려졌다. 글꼴은 jsdom에서 저절로 열린다(위 파일 주석). */
function everythingPainted() {
  globeReady();
  auroraPainted();
}

/**
 * `document.fonts`를 **아직 풀리지 않은** 상태로 만든다. jsdom에는 이 API가 없으므로 지우면
 * 원래대로 돌아간다.
 */
function pendingFonts() {
  let settle!: () => void;
  const ready = new Promise<void>((resolveReady) => {
    settle = resolveReady;
  });
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready } });
  return {
    /** 글꼴이 다 왔다. 프로미스 반응은 마이크로태스크라 가짜 타이머와 무관하게 `await`로 흘린다. */
    async arrive() {
      await act(async () => {
        settle();
        await Promise.resolve();
      });
    },
    restore() {
      delete (document as { fonts?: unknown }).fonts;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKE] });
  // 아무 층도 그려지지 않은 상태에서 시작한다 — 스토어는 모듈 하나라 테스트끼리 샌다.
  useGlobeStore.setState({ renderReady: false });
  usePaintGates.setState({ painted: NONE_PAINTED });
});

afterEach(() => {
  vi.useRealTimers();
  useGlobeStore.setState({ renderReady: false });
  usePaintGates.setState({ painted: NONE_PAINTED });
  const root = document.documentElement;
  root.style.overflow = "";
  root.style.paddingRight = "";
  root.style.removeProperty("scrollbar-width");
  root.removeAttribute("data-hide-scrollbar");
});

describe("LandingLoader — 첫 페인트 (010 FR-020 ①)", () => {
  it("★ 렌더된 그 순간부터 검정과 숫자가 있다 — 마운트 뒤에 켜면 이미 늦다", () => {
    render(<LandingLoader />);

    const loader = document.querySelector("[data-landing-loader]");
    expect(loader).not.toBeNull();
    // 서버 렌더된 HTML에 그대로 들어가는 값이다.
    expect(shownCount()).toBe(0);
    expect(panel().className).toContain("bg-night");
  });

  it("전체화면 층에 선다 — 다이얼로그(40)·컷인(45) 위여야 한다 (screens.md §3)", () => {
    render(<LandingLoader />);

    expect(document.querySelector("[data-landing-loader]")!.className).toContain("z-50");
  });

  it("★ 자바스크립트가 걷어 주지 못하는 경우의 안전 밸브를 달고 있다", () => {
    render(<LandingLoader />);

    /*
     * 이 클래스가 CSS 애니메이션으로 7초 뒤에 스스로 문을 연다(`landing.css`). 지우면
     * 스크립트가 오지 않는 방문자에게 랜딩이 **검은 화면**이 된다 — 나머지 칸은
     * 스크립트가 없어도 읽을 수 있는 화면이다.
     */
    expect(document.querySelector("[data-landing-loader]")!.className).toContain(
      "animate-loader-bail",
    );
  });

  it("★ 스크립트를 끈 브라우저에서는 첫 페인트에 지운다 (010 SC-001)", () => {
    render(<LandingLoader />);

    /*
     * 걷는 일을 자바스크립트가 하므로 이 규칙이 없으면 스크립트를 끈 방문자에게 랜딩이
     * **검은 화면**이 된다. 7초 뒤에 열리는 `animate-loader-bail`은 "번들이 오지 않는
     * 경우"의 밸브이고, SC-001은 기다림 없이 보이는 것을 요구한다.
     */
    const noscript = document.querySelector("[data-landing-loader] noscript");
    expect(noscript).not.toBeNull();
    expect(noscript!.textContent).toContain("[data-landing-loader]{display:none}");
  });

  it("읽을 문구가 있는 살아 있는 영역이다 — 숫자는 aria-hidden이다 (AGENTS.md §6)", () => {
    render(<LandingLoader />);

    // 초당 60번 바뀌는 값을 live 영역에 두면 보조 기술이 그것을 계속 읽는다.
    // 문구는 "지구본"이 아니라 "화면"이다 — 기다리는 것이 지구본 하나가 아니다(요청 ㉒).
    expect(screen.getByRole("status")).toHaveTextContent("화면을 준비하고 있습니다");
    expect(document.querySelector("[data-landing-loader] .num")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });
});

describe("LandingLoader — 준비되기 전 (010 FR-020 ②)", () => {
  it("숫자가 올라간다 — React Bits 스프링의 곡선이다", () => {
    render(<LandingLoader />);

    advance(500);
    // 0.5초에 46 근처다(`countUpSpring.test`가 곡선 자체를 잰다). 프레임 경계 때문에
    // 정확한 값이 아니라 구간으로 본다.
    expect(shownCount()).toBeGreaterThan(30);
    expect(shownCount()).toBeLessThan(60);
  });

  it("★★ 아무리 기다려도 100을 보이지 않는다 — 100을 보인 뒤에도 검정이면 거짓말이다", () => {
    render(<LandingLoader />);

    // 스프링이 천장에 닿는 4.1초를 지나 천장의 한도(6초) 직전까지 흘린다.
    advance(__LOADER_TIMING.LOADER_MAX_MS - 100);

    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_CEILING);
    expect(shownCount()).toBeLessThan(__LOADER_TIMING.COUNT_TO);
    expect(loaderPresent()).toBe(true);
  });

  it("★ 문서 스크롤을 잠근다 — 걷혔을 때 다섯째 칸에 서 있으면 소개가 처음부터 재생되지 않는다", () => {
    render(<LandingLoader />);

    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("★ 스크롤 막대는 잠그기 전, 첫 렌더부터 이미 감춰져 있다", () => {
    /*
     * 순서가 중요하다 — 감추는 것을 잠그는 동안이 아니라 **마운트하는 순간**부터 해 두어야
     * `gutter`(막대 자리를 메우는 여백)를 잴 때 이미 막대가 없어 0으로 나온다. 나중에
     * 감추면(걷힌 뒤에) 그사이 잠그던 동안 만들어 둔 여백을 지우는 순간 폭이 넓어진다
     * (2026-09-10 오너가 본 증상 — 사이드바처럼 있다가 사라지는 여백).
     */
    render(<LandingLoader />);

    const root = document.documentElement;
    expect(root.style.getPropertyValue("scrollbar-width")).toBe("none");
    expect(root.getAttribute("data-hide-scrollbar")).toBe("true");
  });

  it("★ 막대가 이미 감춰진 폭에서는 잠글 때 여백을 만들지 않는다", () => {
    /*
     * `gutter`는 `window.innerWidth − clientWidth`다. jsdom은 레이아웃을 안 돌려
     * `clientWidth`가 늘 0이므로 실제 막대가 있는 것처럼 계산되는데, 이 화면에서는 그 전에
     * 이미 막대를 감춰 뒀으므로 **둘이 같아야 정확한 값**이다 — 그 상태를 흉내 낸다.
     * `clientWidth`가 실제와 같으면 `gutter`가 0이 되어 여백 자체를 만들지 않는다.
     */
    const root = document.documentElement;
    const restore = Object.getOwnPropertyDescriptor(root, "clientWidth");
    Object.defineProperty(root, "clientWidth", { configurable: true, value: window.innerWidth });

    try {
      render(<LandingLoader />);
      expect(root.style.overflow).toBe("hidden");
      expect(root.style.paddingRight).toBe("");
    } finally {
      if (restore) Object.defineProperty(root, "clientWidth", restore);
    }
  });
});

describe("LandingLoader — 준비되면 걷힌다 (010 FR-020 ③)", () => {
  it("★ 층이 전부 그려지면 100을 지나 사라진다", () => {
    render(<LandingLoader />);
    advance(400);
    expect(loaderPresent()).toBe(true);

    everythingPainted();

    // 마감(선형 질주, 최대 500ms) → 걷히는 시간(420ms).
    advance(600);
    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_TO);

    advance(__LOADER_TIMING.LEAVE_MS + 50);
    expect(loaderPresent()).toBe(false);
  });

  it("★ 옅어진 뒤에 사라진다 — 바로 지우면 검정이 툭 걷힌다", () => {
    render(<LandingLoader />);

    everythingPainted();
    advance(600);

    // 아직 있고, 걷히는 애니메이션이 걸려 있다.
    expect(panel().className).toContain("animate-loader-out");
  });

  it("★★ 마운트 시점에 지구본이 준비돼 있으면 아예 그리지 않는다 — 기다릴 것이 없다", () => {
    /*
     * 랜딩으로 되돌아오는 길이 있다(좌측 레일의 `펭귄밀크 홈` → `/`). `leaveStage`가
     * `renderReady`를 비우지 않으므로 그때 지구본은 이미 준비된 상태다 — **1초짜리 검은
     * 화면을 보여 줄 이유가 없다.** 가림막은 첫 방문의 지연을 가리는 것이고 화면 전환
     * 연출이 아니다.
     *
     * ⚠️ **오로라·글꼴은 이 판정에 들어가지 않는다.** `/news`를 먼저 열었다 돌아오면 오로라는
     * 한 번도 그려진 적이 없는데(그 화면에는 오로라가 없다), 그것을 조건에 넣으면 되돌아올
     * 때마다 가림막이 선다. 가릴지는 지구본 하나로 정하고, 가리기로 했을 때만 셋을 기다린다.
     */
    useGlobeStore.setState({ renderReady: true });
    // 오로라는 그려진 적이 없다.
    expect(usePaintGates.getState().painted.aurora).toBe(false);

    render(<LandingLoader />);

    expect(loaderPresent()).toBe(false);
    // 세지 않으므로 문서를 잠그지도 않는다.
    expect(document.documentElement.style.overflow).toBe("");
    /*
     * 그래도 스크롤 막대는 감춘다 — 기다릴 것이 없다고 해서 이 화면이 랜딩이 아닌 것은
     * 아니다. 감추는 이펙트는 `locked`와 무관하게 마운트하는 순간 무조건 돈다.
     */
    expect(document.documentElement.getAttribute("data-hide-scrollbar")).toBe("true");

    // 시간이 흘러도 되살아나지 않는다.
    settleUntilGone(__LOADER_TIMING.LOADER_MAX_MS + 600);
    expect(loaderPresent()).toBe(false);
  });

  it("★ 걷히면 스크롤 잠금을 되돌린다 — 남기면 랜딩을 지난 뒤로 문서가 스크롤되지 않는다", () => {
    render(<LandingLoader />);

    everythingPainted();
    settleUntilGone();

    expect(document.documentElement.style.overflow).toBe("");
    expect(document.documentElement.style.paddingRight).toBe("");
  });

  it("★ 걷힌 뒤에도 막대는 계속 감춰져 있다 — 잠금 해제가 이 감추기를 건드리지 않는다", () => {
    render(<LandingLoader />);

    everythingPainted();
    settleUntilGone();

    const root = document.documentElement;
    expect(root.style.overflow).toBe("");
    // 잠그는 동안 만든 여백이 있었다면 이 시점에 남아 있으면 안 된다 — 폭이 넓어져 보인다.
    expect(root.style.paddingRight).toBe("");
    expect(root.style.getPropertyValue("scrollbar-width")).toBe("none");
    expect(root.getAttribute("data-hide-scrollbar")).toBe("true");
  });

  it("떠나면서도 잠금을 되돌린다 — 세는 중에 화면을 옮기는 경우다", () => {
    const { unmount } = render(<LandingLoader />);
    advance(200);
    expect(document.documentElement.style.overflow).toBe("hidden");

    unmount();

    expect(document.documentElement.style.overflow).toBe("");
  });

  it("★ 랜딩을 떠나면 막대 감추기도 되돌린다 — 남기면 다른 22개 화면의 막대가 사라진 채로 굳는다", () => {
    const { unmount } = render(<LandingLoader />);

    everythingPainted();
    settleUntilGone();
    expect(document.documentElement.getAttribute("data-hide-scrollbar")).toBe("true");

    unmount();

    const root = document.documentElement;
    expect(root.getAttribute("data-hide-scrollbar")).toBeNull();
    expect(root.style.getPropertyValue("scrollbar-width")).toBe("");
  });
});

describe("LandingLoader — 층 셋을 다 기다린다 (010 FR-020 ⑤ · 요청 ㉒)", () => {
  it("★★ 지구본이 준비돼도 오로라가 그려지기 전에는 걷히지 않는다", () => {
    render(<LandingLoader />);

    globeReady();
    settleUntilGone();

    /*
     * 2026-09-09까지의 조건이었다면 여기서 이미 사라졌다. 지금은 오로라가 `ogl`을 받아
     * 첫 프레임을 그릴 때까지 검정이 남는다 — 걷힌 뒤에 오로라가 700ms에 걸쳐 들어오면
     * 하늘이 비어 있다가 채워지는 것이 보인다.
     */
    expect(loaderPresent()).toBe(true);
    expect(shownCount()).toBeLessThan(__LOADER_TIMING.COUNT_TO);

    auroraPainted();
    settleUntilGone();
    expect(loaderPresent()).toBe(false);
  });

  it("★ 순서는 상관없다 — 오로라가 먼저 그려지고 지구본이 나중에 와도 걷힌다", () => {
    render(<LandingLoader />);

    auroraPainted();
    settleUntilGone();
    expect(loaderPresent()).toBe(true);

    globeReady();
    settleUntilGone();
    expect(loaderPresent()).toBe(false);
  });

  it("★★ 글꼴이 오기 전에는 걷히지 않는다 — 걷힌 뒤에 워드마크가 바뀌면 안 된다", async () => {
    const fonts = pendingFonts();
    try {
      render(<LandingLoader />);

      everythingPainted();
      settleUntilGone();
      // 지구본도 오로라도 그려졌지만 Pretendard가 아직이다(`font-display: swap`).
      expect(loaderPresent()).toBe(true);

      await fonts.arrive();
      settleUntilGone();
      expect(loaderPresent()).toBe(false);
    } finally {
      fonts.restore();
    }
  });

  it("글꼴 API가 없는 환경에서는 글꼴을 기다리지 않는다 — 오지 않을 신호다", () => {
    // jsdom이 그 환경이다. 여기서 막히면 지구본·오로라만으로 걷히는 위의 테스트가 전부 깨진다.
    expect(document.fonts).toBeUndefined();

    render(<LandingLoader />);

    expect(usePaintGates.getState().painted.fonts).toBe(true);
  });

  it("★ 층 하나가 끝내 알리지 않아도 한도에 문이 열린다 — 붙잡아 두면 랜딩을 통째로 잃는다", () => {
    render(<LandingLoader />);

    globeReady();
    // 오로라는 알리지 않는다 — `ogl` 청크가 오지 않고 실패 콜백도 오지 않는 최악의 경우다.
    settleUntilGone(__LOADER_TIMING.LOADER_MAX_MS + 600);

    expect(loaderPresent()).toBe(false);
  });
});

describe("LandingLoader — 신호가 오지 않는 경우 (010 FR-020 ④)", () => {
  it("★★ 지형을 못 받아도 문이 열린다 — 막아 두면 랜딩을 통째로 잃는다", () => {
    render(<LandingLoader />);

    // `markRenderReady`를 아무도 부르지 않는다. `geo.ts`의 fetch 실패가 이 경로다.
    settleUntilGone(__LOADER_TIMING.LOADER_MAX_MS + 600);

    expect(loaderPresent()).toBe(false);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("한도에 닿아 걷힐 때도 100까지 센다 — 99에서 사라지면 실패로 보인다", () => {
    render(<LandingLoader />);

    advance(__LOADER_TIMING.LOADER_MAX_MS + 300);

    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_TO);
  });
});

describe("LandingLoader — 펭귄 (요청 ㉒ — 숫자가 부리 사이에 온다)", () => {
  it("★ 숫자와 펭귄이 한 기준점을 나눈다 — 크기 단계는 그 기준점이 갖고 둘이 물려받는다", () => {
    render(<LandingLoader />);

    const img = penguin();
    const count = document.querySelector("[data-landing-loader] .num")!;
    expect(img).not.toBeNull();

    /*
     * 펭귄을 화면에 놓고 숫자를 맞추는 것이 아니라 **숫자의 상자에 펭귄을 맞춘다.** 그래서
     * 둘은 같은 상자 안에 있고, 그 상자가 랜딩의 "큰 숫자" 단계를 갖는다 — 사진은 `em`으로
     * 키를 받고 숫자는 크기를 물려받으므로, 사다리가 어느 폭에서 바뀌어도 함께 바뀐다.
     */
    const anchor = img.parentElement!;
    expect(count.parentElement).toBe(anchor);
    expect(anchor.className).toContain("text-5xl");
    expect(anchor.className).toContain("sm:text-6xl");
    // 숫자가 자기 크기를 따로 들면 사진과 어긋난다.
    expect(count.className).not.toContain("text-5xl");
  });

  it("★ 부리 안쪽이 숫자의 중심에 온다 — 실측한 값이 JSX의 리터럴과 같다", () => {
    render(<LandingLoader />);
    const img = penguin();

    /*
     * `left-1/2 top-1/2`가 사진의 왼쪽 위를 상자 가운데에 두고, `translate`가 사진 자신의
     * 폭·높이 백분율만큼 되돌려 부리 안쪽을 그 자리에 놓는다. Tailwind 리터럴은 상수를 못
     * 받으므로 같은 수가 두 곳에 있다 — `LEAVE_MS`와 같은 드리프트를 여기서 잡는다.
     */
    const { HEIGHT_EM, BEAK_GAP } = __LOADER_PENGUIN;
    expect(img.className).toContain("left-1/2");
    expect(img.className).toContain("top-1/2");
    expect(img.className).toContain(`h-[${HEIGHT_EM}em]`);
    expect(img.className).toContain(`-translate-x-[${BEAK_GAP.x}%]`);
    expect(img.className).toContain(`-translate-y-[${BEAK_GAP.y}%]`);
    // 전역 리셋의 `max-width: 100%`가 숫자 폭 기준으로 사진을 찌그러뜨리는 것을 막는다.
    expect(img.className).toContain("max-w-none");
  });

  it("장식이다 — 낭독도 클릭도 가져가지 않는다 (AGENTS.md §6·§7)", () => {
    render(<LandingLoader />);
    const img = penguin();

    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("aria-hidden", "true");
    expect(img.className).toContain("pointer-events-none");
    // 읽히는 것은 여전히 문구 한 줄뿐이다.
    expect(screen.getByRole("status")).toHaveTextContent("화면을 준비하고 있습니다");
  });

  it("★ 첫 페인트의 것이라 우선순위를 올리고 1x·2x를 함께 준다", () => {
    render(<LandingLoader />);
    const img = penguin();

    // 서버 렌더된 HTML에 있으므로 프리로드 스캐너가 발견한다 — 늦게 오면 숫자만 세다가 튀어나온다.
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.getAttribute("srcset")).toContain(`${__LOADER_PENGUIN.SRC} 1x`);
    expect(img.getAttribute("srcset")).toContain(`${__LOADER_PENGUIN.SRC_2X} 2x`);
  });

  it("★ 사진 파일이 public에 있다 — 주소만 있고 파일이 없으면 부리 없이 숫자만 남는다", () => {
    for (const src of [__LOADER_PENGUIN.SRC, __LOADER_PENGUIN.SRC_2X]) {
      expect(existsSync(resolve(process.cwd(), "public", `.${src}`))).toBe(true);
    }
  });

  it("★★ 보이는 일을 자바스크립트에 맡기지 않는다 — 가림막이 덮는 시간이 곧 하이드레이션을 기다리는 시간이다", () => {
    render(<LandingLoader />);
    const img = penguin();

    /*
     * ⚠️ 한때 `opacity-0`으로 두고 `onLoad`가 `data-ready`를 붙이면 옅어지며 들어오게 했는데,
     * **그 표시는 하이드레이션 뒤에야 붙는다.** 실측에서 1.5초까지 숫자만 있는 검은 화면이었고
     * 펭귄은 그 뒤에 튀어나왔다(2026-09-10 헤드리스 측정) — 가림막을 서버 렌더된 HTML에 넣은
     * 이유와 정면으로 어긋난다. 그림이 없는 `<img>`는 어차피 아무것도 그리지 않는다.
     */
    expect(img.className).not.toContain("opacity-0");
    expect(img.className).not.toContain("data-[ready");
    expect(img).not.toHaveAttribute("onload");
  });
});

describe("LandingLoader — 두 곳에 있는 같은 수", () => {
  it("★ 걷히는 시간이 CSS의 `animate-loader-out`과 같다 — 어긋나면 검정이 툭 걷힌다", () => {
    /*
     * Tailwind 유틸의 길이는 리터럴이어야 해서 `LEAVE_MS`를 CSS와 공유할 수 없다. 그래서
     * 같은 수가 두 곳에 있고, 이 테스트가 그 드리프트를 잡는다(`BriefingPanel.test`가 패널
     * 폭을 같은 방식으로 잡는 것과 같은 이유).
     *
     * **CSS가 더 짧으면** 다 옅어진 상자가 그만큼 더 남고, **더 길면** 옅어지는 중에
     * 요소가 사라져 검정이 툭 걷힌다.
     */
    const css = landingCss();
    const seconds = (__LOADER_TIMING.LEAVE_MS / 1000).toFixed(2);

    expect(css).toContain(`animation: loader-out ${seconds}s var(--ease-out-expo) both;`);
  });

  it("★ 안전 밸브가 자바스크립트의 한도보다 늦게 열린다 — 먼저 열리면 세는 중에 걷힌다", () => {
    const css = landingCss();
    const bail = /animation: loader-bail (\d+(?:\.\d+)?)s linear both;/.exec(css);

    expect(bail).not.toBeNull();
    // 자바스크립트는 늦어도 `LOADER_MAX_MS`에 마감을 걸고 그 뒤 `LEAVE_MS`에 요소를 지운다.
    const jsWorstMs = __LOADER_TIMING.LOADER_MAX_MS + __LOADER_TIMING.LEAVE_MS;
    expect(Number(bail![1]) * 1000).toBeGreaterThan(jsWorstMs);
  });
});

describe("LandingLoader — 동작 줄이기 (010 FR-007)", () => {
  function reduceMotion() {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("★ 가림막은 남는다 — 이것은 연출이 아니라 문이다", () => {
    reduceMotion();

    render(<LandingLoader />);
    advance(1000);

    expect(loaderPresent()).toBe(true);
    // 세지 않고 천장에 서 있는다. 0에 멈추면 값이 틀린 화면이다(`useCountUp`과 같은 판단).
    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_CEILING);
  });

  it("★ 준비되면 100이 되고 걷힌다", () => {
    reduceMotion();

    render(<LandingLoader />);
    everythingPainted();

    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_TO);

    advance(__LOADER_TIMING.LEAVE_MS + 50);
    expect(loaderPresent()).toBe(false);
  });
});
