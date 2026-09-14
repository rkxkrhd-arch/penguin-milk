import { describe, expect, it } from "vitest";

import { TOUR_STEPS, TOUR_TOTAL, tourProgress } from "../steps";

/**
 * 진행 표시가 세는 것 (S15P21E103-217 · 001 FR-043a).
 *
 * <p><b>묻는 자리(`gate`)를 세면 두 군데가 한꺼번에 어긋난다.</b> 시작하지도 않은 사람이
 * `1 / 7`을 보고, 첫 단계가 `2 / 7`이 된다. 둘 다 화면은 멀쩡해 보이므로 눈으로는 잡히지
 * 않는다.
 */
describe("tourProgress", () => {
  it("묻는 자리에서는 표시할 것이 없다", () => {
    const gate = TOUR_STEPS.findIndex((s) => s.gate === true);

    expect(gate).toBeGreaterThanOrEqual(0);
    expect(tourProgress(gate)).toBeNull();
  });

  it("묻는 자리 다음이 1이다", () => {
    const first = TOUR_STEPS.findIndex((s) => s.gate !== true);

    // `index + 1`로 두면 여기가 2가 된다 — 앞에 묻는 자리가 끼어 있기 때문이다.
    expect(tourProgress(first)).toBe(1);
  });

  it("마지막 단계가 총 개수와 맞는다", () => {
    expect(tourProgress(TOUR_STEPS.length - 1)).toBe(TOUR_TOTAL);
  });

  it("범위 밖은 표시할 것이 없다", () => {
    expect(tourProgress(TOUR_STEPS.length)).toBeNull();
  });
});

describe("TOUR_TOTAL", () => {
  it("묻는 자리를 빼고 센다", () => {
    const gates = TOUR_STEPS.filter((s) => s.gate === true).length;

    expect(TOUR_TOTAL).toBe(TOUR_STEPS.length - gates);
  });
});
