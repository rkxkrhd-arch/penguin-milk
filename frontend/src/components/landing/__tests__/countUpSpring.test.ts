import { describe, expect, it } from "vitest";
import { countUpSpring } from "../countUpSpring";

/**
 * React Bits `CountUp` 스프링의 곡선 (010 FR-020).
 *
 * ⚠️ **여기서 지키는 것은 셋이다.**
 *
 * ① **숫자가 뒤로 가지 않는다.** 원본의 감쇠식은 감쇠 과다라 목표를 지나치지 않는데, 세 분기
 *    중 하나라도 부호를 틀리면 그 성질이 깨지고 **로딩 숫자가 한 번 내려간다.** 화면에서
 *    그것을 보면 "멈췄나"로 읽힌다.
 *
 * ② **목표를 바꿀 때 이어진다.** `velocityAt()`을 넘기지 않거나 부호가 뒤집히면 숫자가 한 번
 *    멈췄다 다시 출발한다 — `LandingLoader`가 마감으로 갈아타는 자리가 그것이다.
 *
 * ③ **`duration`을 줄여도 빨라지지 않는다.** 이 사실이 `LandingLoader`의 마감을 스프링이
 *    아니라 선형으로 둔 근거 전부다. 만약 이 테스트가 깨진다면(원본 식이 바뀌었다면) 마감을
 *    다시 스프링으로 합칠 수 있다.
 */

/** 반올림한 값이 `value`에 처음 닿는 시각(ms). 못 닿으면 `Infinity`. */
function timeToRead(
  spring: { at(t: number): number },
  value: number,
  limitMs = 20_000,
): number {
  for (let t = 0; t <= limitMs; t += 10) {
    if (Math.round(spring.at(t)) >= value) return t;
  }
  return Infinity;
}

describe("countUpSpring — 원본과 같은 곡선인가", () => {
  it("0에서 출발해 목표에 수렴한다", () => {
    const spring = countUpSpring(0, 100, 2);

    expect(spring.at(0)).toBeCloseTo(0, 6);
    expect(spring.at(30_000)).toBeCloseTo(100, 6);
  });

  it("★ 원본 기본값(duration 2)의 곡선을 그대로 낸다 — 0.5초 46 · 1초 72 · 2초 92", () => {
    const spring = countUpSpring(0, 100, 2);

    /*
     * framer-motion의 해석해를 손으로 푼 값이다(감쇠 40 · 강성 50 · 감쇠비 2.828).
     * 이 셋이 어긋나면 감쇠식이나 각진동수의 단위(`/1000`)가 틀린 것이다 — 후자는 곡선이
     * 1000배 빨라지므로 첫 프레임에 100이 되고, 로딩 숫자가 보이지 않는다.
     */
    expect(Math.round(spring.at(500))).toBe(46);
    expect(Math.round(spring.at(1000))).toBe(72);
    expect(Math.round(spring.at(2000))).toBe(92);
  });

  it("★ 목표를 지나치지 않는다 — 숫자가 뒤로 가면 멈춘 것으로 읽힌다", () => {
    const spring = countUpSpring(0, 99, 2);

    let previous = -1;
    for (let t = 0; t <= 8000; t += 8) {
      const now = spring.at(t);
      expect(now).toBeGreaterThanOrEqual(previous);
      expect(now).toBeLessThanOrEqual(99);
      previous = now;
    }
  });

  it("원본 식으로는 언제나 과다 감쇠다 — 그래서 위의 단조성이 성립한다", () => {
    // `duration`을 어떻게 골라도 감쇠 부족(지나쳤다 되돌아오는) 영역에 들어가지 않는다.
    // 상수항 20이 감쇠를 떠받치므로 감쇠비가 1 아래로 내려갈 수 없다.
    for (const duration of [0.05, 0.5, 1, 2, 5, 20]) {
      const damping = 20 + 40 / duration;
      const stiffness = 100 / duration;
      expect(damping / (2 * Math.sqrt(stiffness))).toBeGreaterThan(1);
    }
  });
});

describe("countUpSpring — 목표를 바꿔 이어 붙이기 (LandingLoader의 마감)", () => {
  it("★ 속도를 넘기면 값과 속도가 이어진다 — 넘기지 않으면 숫자가 한 번 멈춘다", () => {
    const first = countUpSpring(0, 99, 2);
    const handoffAt = 800;
    const value = first.at(handoffAt);
    const velocity = first.velocityAt(handoffAt);

    const second = countUpSpring(value, 100, 2, velocity);

    // 값이 이어진다.
    expect(second.at(0)).toBeCloseTo(value, 6);
    // 속도가 이어진다 — 이 단언이 `velocity`의 부호와 단위(단위/ms)를 함께 잡는다.
    expect(second.velocityAt(0)).toBeCloseTo(velocity, 6);
    expect(velocity).toBeGreaterThan(0);
  });

  it("속도를 넘기지 않으면 이어지지 않는다 — 위 단언이 실제로 무언가를 지킨다", () => {
    const first = countUpSpring(0, 99, 2);
    const value = first.at(800);

    const naive = countUpSpring(value, 100, 2);

    // 값은 이어지지만 속도가 0에서 다시 출발한다.
    expect(naive.at(0)).toBeCloseTo(value, 6);
    expect(naive.velocityAt(0)).toBeCloseTo(0, 4);
    expect(first.velocityAt(800)).toBeGreaterThan(0.01);
  });
});

describe("countUpSpring — duration을 줄여도 빨라지지 않는다", () => {
  /**
   * 쓸 수 있는 `duration`의 범위 (`countUpSpring`의 ⚠️ 표).
   *
   * **0.2 아래는 이 목록에 없다.** 그 아래에서는 원본의 `Math.min(…, 300)`이 목표에 닿기
   * 전에 걸려 곡선이 참값에서 어긋난다 — 거기서 빨라지는 것은 스프링이 아니라 넘침 방어다.
   * 그러니 "더 작은 `duration`을 쓰면 되지 않나"의 답도 아니다.
   */
  const USABLE_DURATIONS = [0.2, 0.35, 0.5, 1, 2, 5];

  it("★ 시간 상수에 400ms 바닥이 있다 — 마감을 선형으로 둔 근거다", () => {
    /*
     * 감쇠 `20 + 40/duration`의 상수항 20이 강성 `100/duration`보다 천천히 줄어들어,
     * `duration`을 줄이면 스프링이 **더 과감쇠**가 된다. 시간 상수는 대략
     * `200 × duration + 400` ms이고 그 바닥이 400ms다.
     *
     * **그래서 준비가 끝난 순간 100까지 스프링으로 달릴 수 없다.** 0에서 100까지 어떤
     * `duration`으로도 2.3초가 넘게 걸린다 — 로딩을 걷는 데 2초를 더 쓰는 것은 가림막이
     * 하려던 일의 반대다(`LandingLoader`의 "마감은 선형 질주다" 문단).
     */
    for (const duration of USABLE_DURATIONS) {
      expect(timeToRead(countUpSpring(0, 100, duration), 100)).toBeGreaterThan(2000);
    }
  });

  it("남은 거리 60을 접는 데도 2초가 넘는다 — 마감이 스프링이면 그만큼 더 기다린다", () => {
    for (const duration of USABLE_DURATIONS) {
      expect(timeToRead(countUpSpring(40, 100, duration), 100)).toBeGreaterThan(2000);
    }
  });

  it("★ 0.2 아래에서는 곡선이 참값이 아니다 — 하한이 있다는 사실을 기록해 둔다", () => {
    /*
     * `duration = 0.1`은 시간 상수가 418ms인데 1.46초에 100을 읽는다. 그 시간 상수로는
     * 불가능한 값이고(참값은 2.22초), 차이를 만든 것은 스프링이 아니라 `Math.min(…, 300)`이다.
     * **여기 기대는 마감은 조용히 틀린 곡선을 쓰게 된다.**
     */
    const distorted = timeToRead(countUpSpring(0, 100, 0.1), 100);
    expect(distorted).toBeLessThan(2000);
    // 위 두 테스트가 지키는 하한(2초)을 이 값이 깨는 것 자체가 어긋남의 증거다.
    expect(distorted).toBeLessThan(timeToRead(countUpSpring(0, 100, 0.2), 100));
  });
});
