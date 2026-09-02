import { describe, expect, it } from "vitest";
import { FOCUS_MS, createFocus, shortestDelta } from "../focus";

/**
 * 국가 정면 회전 (T046 · FR-006 · research.md R-03).
 *
 * **600ms와 "짧은 쪽으로 감기"는 눈으로 판정이 안 된다.** 반대로 한 바퀴 도는 것과
 * 짧게 도는 것은 둘 다 "돌긴 돈다"로 보인다. 그래서 단위 테스트가 필요하다.
 */

describe("shortestDelta — 경도를 짧은 쪽으로 감는다", () => {
  it("170° → -170°는 +20°다 (-340°가 아니다)", () => {
    // 정규화가 없으면 지구본이 반대로 거의 한 바퀴 돈다.
    expect(shortestDelta(170, -170)).toBeCloseTo(20, 5);
  });

  it("-170° → 170°는 -20°다", () => {
    expect(shortestDelta(-170, 170)).toBeCloseTo(-20, 5);
  });

  it("가까운 거리는 그대로다", () => {
    expect(shortestDelta(10, 40)).toBeCloseTo(30, 5);
    expect(shortestDelta(40, 10)).toBeCloseTo(-30, 5);
  });

  it("정확히 180°는 한쪽으로만 간다 — 진동하지 않는다", () => {
    expect(Math.abs(shortestDelta(0, 180))).toBeCloseTo(180, 5);
  });
});

describe("createFocus", () => {
  /** 목표까지 시간을 흘린다. */
  function run(focus: ReturnType<typeof createFocus>, ms: number, step = 1000 / 60) {
    let elapsed = 0;
    while (elapsed < ms) {
      focus.advance(step);
      elapsed += step;
    }
    return elapsed;
  }

  it("클릭한 국가가 정면에 온다 — rotate는 [-lon, -lat]다", () => {
    const focus = createFocus([0, 0]);
    focus.to([127, 37]); // 서울 근처
    run(focus, FOCUS_MS + 50);

    const [lambda, phi] = focus.rotation();
    expect(lambda).toBeCloseTo(-127, 1);
    expect(phi).toBeCloseTo(-37, 1);
    expect(focus.isAnimating()).toBe(false);
  });

  it("약 600ms에 끝난다", () => {
    const focus = createFocus([0, 0]);
    focus.to([100, 20]);

    run(focus, FOCUS_MS - 50);
    expect(focus.isAnimating()).toBe(true);

    run(focus, 100);
    expect(focus.isAnimating()).toBe(false);
  });

  it("경도를 짧은 쪽으로 감는다 — 반대로 한 바퀴 돌지 않는다", () => {
    // 현재 정면이 경도 170. 목표 정면은 -170이라 동쪽으로 20°만 가면 된다.
    const focus = createFocus([-170, 0]); // rotate=-170 → 정면 경도 170
    focus.to([-170, 0]); // 목표 정면 경도 -170 → rotate = 170

    // **총 이동 거리로 잰다.** 프레임당 변화량으로 재면 easing이 앞이 가팔라서
    // 임계값이 커브에 종속된다 — 커브를 바꾸면 이 테스트가 의미 없이 깨진다.
    let travelled = 0;
    let prev = focus.rotation()[0];
    for (let t = 0; t < FOCUS_MS + 50; t += 1000 / 60) {
      focus.advance(1000 / 60);
      const now = focus.rotation()[0];
      travelled += Math.abs(now - prev);
      prev = now;
    }

    // 짧은 쪽이면 20°, 반대로 감으면 340°다. 둘은 눈으로도 코드로도 확실히 다르다.
    expect(travelled).toBeCloseTo(20, 0);
  });

  it("진행 중 새 목표가 오면 현재 각도에서 새로 시작한다", () => {
    const focus = createFocus([0, 0]);
    focus.to([100, 0]);
    run(focus, 200); // 절반쯤
    const mid = focus.rotation()[0];

    focus.to([20, 0]); // 새 목표
    run(focus, FOCUS_MS + 50);

    // 마지막 목표만 반영된다. 중간 목표(100)에 멈추면 안 된다.
    expect(focus.rotation()[0]).toBeCloseTo(-20, 1);
    expect(mid).not.toBeCloseTo(-100, 1); // 중간이었지 도착이 아니었다
  });

  it("되돌리면 클릭 전 회전으로 돌아간다 — 패널을 닫는 동작", () => {
    const focus = createFocus([-30, -10]);
    focus.to([100, 20]);
    run(focus, FOCUS_MS + 50);
    expect(focus.rotation()[0]).toBeCloseTo(-100, 1);

    focus.restore();
    run(focus, FOCUS_MS + 50);
    expect(focus.rotation()[0]).toBeCloseTo(-30, 1);
    expect(focus.rotation()[1]).toBeCloseTo(-10, 1);
  });
});
