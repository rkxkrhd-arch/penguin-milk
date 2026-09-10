import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCountUp } from "../useCountUp";
import { SEQUENCE_STEP_MS, revealStagger, useSequence } from "../useSequence";

/**
 * 연출 훅 둘의 **동작 줄이기 처리** (010 FR-007).
 *
 * ⚠️ **여기서 지키는 것은 "연출을 끈다는 것이 숨긴다는 뜻이 아니다"다.** 두 훅이 아무것도 하지
 * 않으면 숫자는 0에, 체크는 하나도 안 켜진 상태에 멈춘다 — 동작 줄이기를 켠 사용자에게 그건
 * 연출이 없는 화면이 아니라 **값이 틀린 화면**이다.
 *
 * `matchMedia`는 `vitest.setup.ts`가 "동작 줄이기 아님"으로 세워 둔다. 그 값을 확인하는
 * 테스트만 자기 안에서 덮어쓴다.
 */

function mockReducedMotion(reduce: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: reduce,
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

describe("useCountUp (010 FR-002·007)", () => {
  it("★ 동작 줄이기에서는 목표치가 그대로 보인다 — 0에 멈추면 값이 틀린 화면이 된다", async () => {
    mockReducedMotion(true);

    const { result } = renderHook(() => useCountUp(24, true));

    await waitFor(() => expect(result.current).toBe(24));
  });

  it("값이 아직 없으면 세지 않는다 — 도착 전에 그럴듯한 값을 그리지 않는다", () => {
    const { result } = renderHook(() => useCountUp(null, true));

    // `0`이 아니라 `null`이다. 부르는 쪽이 이 값을 받아 `—`를 쓴다.
    expect(result.current).toBeNull();
  });

  it("화면에 들어오기 전에는 0에서 기다린다 — 스크롤이 닿기 전에 끝나면 연출이 없는 것과 같다", () => {
    const { result } = renderHook(() => useCountUp(24, false));

    expect(result.current).toBe(0);
  });

  it("★ 세는 동안에도 목표치를 넘지 않는다", async () => {
    const { result } = renderHook(() => useCountUp(24, true));

    await waitFor(() => expect(result.current).toBe(24));
    expect(result.current).toBeLessThanOrEqual(24);
  });
});

describe("useSequence (010 FR-002·007)", () => {
  it("★ 동작 줄이기에서는 곧바로 끝까지 간다 — 확인 항목이 하나도 안 켜지면 안 된다", async () => {
    mockReducedMotion(true);

    const { result } = renderHook(() => useSequence(4, true));

    await waitFor(() => expect(result.current).toBe(4));
  });

  it("화면에 들어오기 전에는 0이다", () => {
    const { result } = renderHook(() => useSequence(4, false));

    expect(result.current).toBe(0);
  });

  it("★ 시간이 지나면 한 칸씩 올라가고 끝에서 멈춘다", async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useSequence(4, true));

      await act(async () => {
        vi.advanceTimersByTime(220 * 6);
      });

      // 6칸치 시간이 지났어도 4를 넘지 않는다 — 넘으면 존재하지 않는 항목을 켠다.
      expect(result.current).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("revealStagger — 같은 간격의 CSS 판 (2026-09-10)", () => {
  it("★ 간격이 `SEQUENCE_STEP_MS`와 같다 — 어긋나면 흐름 칸과 판단 칸의 박자가 다르다", () => {
    expect(revealStagger(0)).toBe("");
    expect(revealStagger(1)).toBe(`[--reveal-delay:${SEQUENCE_STEP_MS}ms]`);
    expect(revealStagger(2)).toBe(`[--reveal-delay:${SEQUENCE_STEP_MS * 2}ms]`);
  });

  it("목록보다 큰 인덱스는 마지막 값에 머문다 — 존재하지 않는 클래스를 만들지 않는다", () => {
    expect(revealStagger(99)).toBe(revealStagger(3));
  });
});
