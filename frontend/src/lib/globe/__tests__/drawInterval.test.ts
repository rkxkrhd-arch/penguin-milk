import { describe, expect, it } from "vitest";
import { GLOBE_DRAW_INTERVAL_MS, globeDrawIntervalMs, planGlobeTick } from "../engine";

/**
 * 배경 지구본의 그리기 간격과 누적 (005 FR-028 · `engine.ts`의 `planGlobeTick`).
 *
 * <p>{@link planGlobeTick}을 `fitProjection`·`globeDpr`처럼 순수 함수로 빼 둔 이유는 배선 안의
 * 계산에 테스트가 닿지 않기 때문이다. 은하(`components/shell/GalaxyBackground.tsx`)는 같은
 * 계산이 rAF 콜백 안에 남아 있어 테스트를 넣지 못했다.
 *
 * <p>이 스위트는 배치별 간격, 화면 주사율이 달라도 유지되는 초당 장수, 초과분 이월, 오래 멈춘
 * 탭이 돌아올 때의 한 간격 상한을 지킨다.
 */

const I = GLOBE_DRAW_INTERVAL_MS.backdrop;

/** 한 화면 주사율로 `frames`장 만큼 돌려 본다. */
function run(frames: number, deltaMs: number, intervalMs: number) {
  let pendingMs = 0;
  let draws = 0;
  let dtSum = 0;
  for (let i = 0; i < frames; i += 1) {
    const plan = planGlobeTick(pendingMs + deltaMs, intervalMs);
    pendingMs = plan.pendingMs;
    if (plan.draw) {
      draws += 1;
      dtSum += plan.dtMs;
    }
  }
  return { draws, dtSum, pendingMs };
}

/** 초과분을 버리는 변형 — 이 저장소가 고르지 않은 쪽이다. 몇 장이 되는지 견주려고 둔다. */
function runDiscarding(frames: number, deltaMs: number, intervalMs: number): number {
  let acc = 0;
  let draws = 0;
  for (let i = 0; i < frames; i += 1) {
    acc += deltaMs;
    if (acc < intervalMs) continue;
    acc = 0;
    draws += 1;
  }
  return draws;
}

describe("globeDrawIntervalMs — 배치가 간격을 정한다", () => {
  it("★ backdrop은 초당 24장이다", () => {
    expect(globeDrawIntervalMs("backdrop")).toBe(1000 / 24);
    expect(1000 / globeDrawIntervalMs("backdrop")).toBe(24);
  });

  it("★ stage는 0이다 — 드래그와 정면 회전이 손을 따라와야 한다", () => {
    expect(globeDrawIntervalMs("stage")).toBe(0);
  });

  it("★ 두 배치의 간격이 다르다 — 하나로 합치면 한쪽이 틀린다", () => {
    expect(globeDrawIntervalMs("backdrop")).toBeGreaterThan(globeDrawIntervalMs("stage"));
  });
});

describe("planGlobeTick — 간격에 못 미치면 건너뛴다", () => {
  it("쌓인 시간이 간격보다 적으면 그리지 않는다", () => {
    expect(planGlobeTick(16.7, I).draw).toBe(false);
    expect(planGlobeTick(33.4, I).draw).toBe(false);
  });

  it("★ 건너뛴 시간은 그대로 남는다 — 버리면 자전이 느려진다", () => {
    expect(planGlobeTick(33.4, I).pendingMs).toBe(33.4);
  });

  it("건너뛴 틱은 넘길 시간이 없다", () => {
    expect(planGlobeTick(33.4, I).dtMs).toBe(0);
  });
});

describe("planGlobeTick — 그리는 틱은 건너뛴 몫까지 함께 넘긴다", () => {
  it("★ 세 프레임을 모은 50ms에서 한 간격을 넘긴다 — 프레임 하나치(16.7ms)가 아니다", () => {
    const plan = planGlobeTick(50, I);
    expect(plan.draw).toBe(true);
    expect(plan.dtMs).toBeCloseTo(I, 6);
    expect(plan.dtMs).toBeGreaterThan(1000 / 60);
  });

  it("★ 초과분은 다음 장으로 넘어간다 — 50ms에서 8.33ms가 남는다", () => {
    expect(planGlobeTick(50, I).pendingMs).toBeCloseTo(50 - I, 6);
  });

  it("간격에 정확히 닿으면 그리고 남기지 않는다", () => {
    const plan = planGlobeTick(I, I);
    expect(plan.draw).toBe(true);
    expect(plan.dtMs).toBe(I);
    expect(plan.pendingMs).toBe(0);
  });

  it.each([0, 16.7, 41.7, 50, 120, 5000])(
    "★ %sms를 주면 넘긴 시간과 남긴 시간의 합이 그대로다 — 시간을 버리는 곳이 없다",
    (pending) => {
      const plan = planGlobeTick(pending, I);
      expect(plan.dtMs + plan.pendingMs).toBeCloseTo(pending, 9);
    },
  );
});

describe("planGlobeTick — 60Hz에서 초당 24장", () => {
  it("★ 60프레임을 돌리면 24장이다", () => {
    expect(run(60, 1000 / 60, I).draws).toBe(24);
  });

  it("★ 초과분을 버리면 20장으로 떨어진다 — 그래서 넘긴다", () => {
    expect(runDiscarding(60, 1000 / 60, I)).toBe(20);
  });

  it.each([30, 50, 120, 144])("%sHz 화면에서도 초당 24장이다", (hz) => {
    expect(run(hz, 1000 / hz, I).draws).toBe(24);
  });

  it("★ 1초를 돌리면 step()이 받은 시간의 합도 1초다 — 자전이 느려지지 않는다", () => {
    const { dtSum, pendingMs } = run(60, 1000 / 60, I);
    expect(dtSum + pendingMs).toBeCloseTo(1000, 6);
  });
});

describe("planGlobeTick — stage는 매 프레임 그린다", () => {
  it("★ 60프레임이면 60장이다", () => {
    expect(run(60, 1000 / 60, globeDrawIntervalMs("stage")).draws).toBe(60);
  });

  it("★ 프레임 간격이 그대로 step()에 간다 — 남기는 것이 없다", () => {
    const plan = planGlobeTick(1000 / 60, globeDrawIntervalMs("stage"));
    expect(plan.dtMs).toBe(1000 / 60);
    expect(plan.pendingMs).toBe(0);
  });

  it("배경에서 넘어오며 남아 있던 시간도 그 프레임에 함께 나간다", () => {
    const plan = planGlobeTick(8.3 + 1000 / 60, globeDrawIntervalMs("stage"));
    expect(plan.dtMs).toBeCloseTo(8.3 + 1000 / 60, 6);
    expect(plan.pendingMs).toBe(0);
  });
});

describe("planGlobeTick — 오래 멈췄다 돌아온 탭", () => {
  it("★ 남기는 시간이 한 간격을 넘지 않는다", () => {
    expect(planGlobeTick(5000, I).pendingMs).toBe(I);
  });

  it("★ 밀린 시간은 버리지 않고 그 한 장에 실어 보낸다", () => {
    expect(planGlobeTick(5000, I).dtMs).toBeCloseTo(5000 - I, 6);
  });

  it("★ 돌아온 뒤 1초 동안 몰아 그리지 않는다 — 60프레임에 25장이다", () => {
    let pendingMs = planGlobeTick(5000, I).pendingMs;
    let draws = 0;
    for (let i = 0; i < 60; i += 1) {
      const plan = planGlobeTick(pendingMs + 1000 / 60, I);
      pendingMs = plan.pendingMs;
      if (plan.draw) draws += 1;
    }
    expect(draws).toBe(25);
  });
});

describe("GLOBE_DRAW_INTERVAL_MS — 두 배치의 값", () => {
  it("backdrop 41.67ms · stage 0", () => {
    expect(GLOBE_DRAW_INTERVAL_MS.backdrop).toBeCloseTo(41.667, 3);
    expect(GLOBE_DRAW_INTERVAL_MS.stage).toBe(0);
  });
});
