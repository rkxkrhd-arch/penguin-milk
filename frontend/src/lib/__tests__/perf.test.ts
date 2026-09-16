import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 화면 진입 계측의 **뜻이 흐려지지 않게 하는 가드** (2026-09-16 · S15P21E103-226).
 *
 * <p>`markScreenReady`가 재는 값의 기준점은 navigationStart다. 그래서 <b>그 주소를 직접
 * 열었을 때만 뜻이 있다.</b> 목록과 상세가 한 주소가 되면서(`app/stocks/page.tsx`) 한 번의
 * 문서 로드 안에서 둘 다 그려질 수 있게 됐고, `/stocks`를 열어 훑다가 종목을 고르면
 * `detail:ready`에 <b>훑어본 시간이 통째로</b> 들어간다.
 *
 * <p><b>이것이 눈으로는 안 잡히는 종류라 테스트가 있다.</b> 화면은 멀쩡하고 대시보드의
 * 숫자만 조용히 부풀어 오른다.
 */

/** 계측은 플래그가 켜져 있을 때만 돈다(`enabled()`) — 끈 채로는 아무것도 단언할 수 없다. */
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_PERF", "1");
  performance.clearMeasures();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

const measured = (entry: string) => performance.getEntriesByName(entry, "measure").length > 0;

describe("markScreenReady — `when`이 거짓이면 재지 않는다", () => {
  it("★ 뜻이 없는 순간은 기록하지 않는다", async () => {
    const { markScreenReady, SCREEN_ENTRY } = await import("../perf");

    markScreenReady(SCREEN_ENTRY.detail, false);

    expect(measured(SCREEN_ENTRY.detail)).toBe(false);
  });

  it("뜻이 있는 순간은 기록한다", async () => {
    const { markScreenReady, SCREEN_ENTRY } = await import("../perf");

    markScreenReady(SCREEN_ENTRY.screener, true);

    expect(measured(SCREEN_ENTRY.screener)).toBe(true);
  });

  it("인자를 주지 않으면 잰다 — 다른 화면들의 호출부가 그대로 돈다", async () => {
    const { markScreenReady, SCREEN_ENTRY } = await import("../perf");

    markScreenReady(SCREEN_ENTRY.topic);

    expect(measured(SCREEN_ENTRY.topic)).toBe(true);
  });
});

describe("openedWith — 이 문서를 연 주소", () => {
  /**
   * ★ **모듈이 처음 평가될 때의 주소**를 본다. 나중에 `location`을 읽으면 안 된다 —
   * 화면이 조건을 바꿀 때마다 `replace`로 주소를 갈아 끼우므로(`app/stocks/page.tsx`)
   * 그때 읽은 값은 <b>지금 보고 있는 화면</b>이지 <b>이 문서를 연 주소</b>가 아니다.
   */
  it("연 주소에 그 파라미터가 있었으면 참이다", async () => {
    window.history.replaceState({}, "", "/stocks?company=42");
    const { openedWith } = await import("../perf");

    expect(openedWith("company")).toBe(true);
  });

  it("연 주소에 없었으면 거짓이다", async () => {
    window.history.replaceState({}, "", "/stocks?industry=auto");
    const { openedWith } = await import("../perf");

    expect(openedWith("company")).toBe(false);
  });

  /**
   * ★ **연 뒤에 주소가 바뀌어도 답이 달라지지 않는다.** 목록으로 열어 종목을 고른 사용자가
   * 바로 이 경우이고, 여기서 참을 돌려주면 훑어본 시간까지 포함된 값이 나간다.
   */
  it("연 뒤에 주소가 바뀌어도 처음 주소로 답한다", async () => {
    window.history.replaceState({}, "", "/stocks");
    const { openedWith } = await import("../perf");

    window.history.replaceState({}, "", "/stocks?company=42");

    expect(openedWith("company")).toBe(false);
  });
});
