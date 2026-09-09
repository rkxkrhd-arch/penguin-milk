import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGlobeStore } from "@/lib/globe/store";
import { LandingLoader, __LOADER_TIMING } from "../LandingLoader";

/**
 * 랜딩의 가림막 (010 FR-020).
 *
 * ⚠️ **여기서 지키는 것은 넷이다. 넷 다 어기면 랜딩을 잃는다.**
 *
 * ① **첫 페인트에 있다.** 마운트 뒤에 켜면 가릴 것을 이미 보여 준 뒤다.
 * ② **준비되기 전에 100을 보이지 않는다.** 100을 보인 채로 검정이 남아 있으면 그 숫자는
 *    거짓이고 화면은 멈춘 것으로 읽힌다(`AGENTS.md §3`).
 * ③ **준비되면 걷힌다.** 이것이 이 컴포넌트가 있는 이유다.
 * ④ **준비 신호가 오지 않아도 걷힌다.** 지형 fetch는 실패할 수 있고(`geo.ts`는 조용히
 *    삼킨다), 그때 문을 계속 막으면 **랜딩을 통째로 잃는다.** 지구본이 없어도 아홉 칸은
 *    읽을 수 있다.
 *
 * **가짜 타이머를 쓴다.** 천장이 6초라 진짜 시간으로 재면 테스트 하나가 6초를 쓴다.
 * `requestAnimationFrame`과 `performance`도 함께 가짜로 만들어야 한다 — 세는 루프가 rAF의
 * 타임스탬프와 `performance.now()`를 함께 읽으므로, 한쪽만 가짜면 두 시계가 어긋나 마감
 * 진행률이 음수가 된다.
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

/**
 * `globals.css`의 원문.
 *
 * ⚠️ **`import.meta.url`로 열 수 없다** — vitest가 변환한 모듈의 그 값은 `file:` 스킴이
 * 아니어서 `readFileSync`가 거부한다. vitest의 루트는 설정 파일이 있는 `frontend`이므로
 * 거기서부터의 상대 경로로 읽는다.
 */
function globalsCss(): string {
  return readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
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

beforeEach(() => {
  vi.useFakeTimers({ toFake: [...FAKE] });
  // 지구본은 아직 준비되지 않은 상태에서 시작한다 — 스토어는 모듈 하나라 테스트끼리 샌다.
  useGlobeStore.setState({ renderReady: false });
});

afterEach(() => {
  vi.useRealTimers();
  useGlobeStore.setState({ renderReady: false });
  document.documentElement.style.overflow = "";
  document.documentElement.style.paddingRight = "";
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
     * 이 클래스가 CSS 애니메이션으로 7초 뒤에 스스로 문을 연다(`globals.css`). 지우면
     * 스크립트가 오지 않는 방문자에게 랜딩이 **검은 화면**이 된다 — 나머지 아홉 칸은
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
    expect(screen.getByRole("status")).toHaveTextContent("지구본을 준비하고 있습니다");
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
});

describe("LandingLoader — 준비되면 걷힌다 (010 FR-020 ③)", () => {
  it("★ renderReady가 참이 되면 100을 지나 사라진다", () => {
    render(<LandingLoader />);
    advance(400);
    expect(loaderPresent()).toBe(true);

    act(() => {
      useGlobeStore.getState().markRenderReady();
    });

    // 마감(선형 질주, 최대 500ms) → 걷히는 시간(420ms).
    advance(600);
    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_TO);

    advance(__LOADER_TIMING.LEAVE_MS + 50);
    expect(loaderPresent()).toBe(false);
  });

  it("★ 옅어진 뒤에 사라진다 — 바로 지우면 검정이 툭 걷힌다", () => {
    render(<LandingLoader />);

    act(() => {
      useGlobeStore.getState().markRenderReady();
    });
    advance(600);

    // 아직 있고, 걷히는 애니메이션이 걸려 있다.
    expect(panel().className).toContain("animate-loader-out");
  });

  it("★★ 마운트 시점에 이미 준비돼 있으면 아예 그리지 않는다 — 기다릴 것이 없다", () => {
    /*
     * 랜딩으로 되돌아오는 길이 있다(좌측 레일의 `펭귄밀크 홈` → `/`). `leaveStage`가
     * `renderReady`를 비우지 않으므로 그때 지구본은 이미 준비된 상태다 — **1초짜리 검은
     * 화면을 보여 줄 이유가 없다.** 가림막은 첫 방문의 지연을 가리는 것이고 화면 전환
     * 연출이 아니다.
     */
    useGlobeStore.setState({ renderReady: true });

    render(<LandingLoader />);

    expect(loaderPresent()).toBe(false);
    // 세지 않으므로 문서를 잠그지도 않는다.
    expect(document.documentElement.style.overflow).toBe("");

    // 시간이 흘러도 되살아나지 않는다.
    settleUntilGone(__LOADER_TIMING.LOADER_MAX_MS + 600);
    expect(loaderPresent()).toBe(false);
  });

  it("★ 걷히면 스크롤 잠금을 되돌린다 — 남기면 랜딩을 지난 뒤로 문서가 스크롤되지 않는다", () => {
    render(<LandingLoader />);

    act(() => {
      useGlobeStore.getState().markRenderReady();
    });
    settleUntilGone();

    expect(document.documentElement.style.overflow).toBe("");
    expect(document.documentElement.style.paddingRight).toBe("");
  });

  it("떠나면서도 잠금을 되돌린다 — 세는 중에 화면을 옮기는 경우다", () => {
    const { unmount } = render(<LandingLoader />);
    advance(200);
    expect(document.documentElement.style.overflow).toBe("hidden");

    unmount();

    expect(document.documentElement.style.overflow).toBe("");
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
    const css = globalsCss();
    const seconds = (__LOADER_TIMING.LEAVE_MS / 1000).toFixed(2);

    expect(css).toContain(`animation: loader-out ${seconds}s var(--ease-out-expo) both;`);
  });

  it("★ 안전 밸브가 자바스크립트의 한도보다 늦게 열린다 — 먼저 열리면 세는 중에 걷힌다", () => {
    const css = globalsCss();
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
    act(() => {
      useGlobeStore.getState().markRenderReady();
    });

    expect(shownCount()).toBe(__LOADER_TIMING.COUNT_TO);

    advance(__LOADER_TIMING.LEAVE_MS + 50);
    expect(loaderPresent()).toBe(false);
  });
});
