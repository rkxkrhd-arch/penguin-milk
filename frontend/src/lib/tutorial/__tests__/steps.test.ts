import { describe, expect, it } from "vitest";

import { TOUR_AREA, TOUR_STEPS, tourProgress, tourSteps, tourTotal } from "../steps";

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
    expect(tourProgress(TOUR_STEPS.length - 1)).toBe(tourTotal(TOUR_STEPS));
  });

  it("범위 밖은 표시할 것이 없다", () => {
    expect(tourProgress(TOUR_STEPS.length)).toBeNull();
  });
});

describe("tourTotal", () => {
  it("묻는 자리를 빼고 센다", () => {
    const gates = TOUR_STEPS.filter((s) => s.gate === true).length;

    expect(tourTotal(TOUR_STEPS)).toBe(TOUR_STEPS.length - gates);
  });

  /** 비로그인 방문자가 닿을 수 없는 단계를 분모에 세면 `6 / 7`에서 끝나는 안내가 된다. */
  it("★ 로그인하지 않으면 분모가 그만큼 줄어든다", () => {
    const gated = TOUR_STEPS.filter((s) => s.requiresAuth === true).length;

    expect(gated).toBeGreaterThan(0);
    expect(tourTotal(tourSteps(false))).toBe(tourTotal(tourSteps(true)) - gated);
  });
});

/**
 * 로그인 여부로 갈리는 단계 목록 (001 FR-043b).
 *
 * <p><b>거르면 꼬리만 잘려야 한다.</b> 과거 모의투자 단계가 배열 중간에 끼면 로그인한 사람과
 * 아닌 사람의 같은 `index`가 서로 다른 단계를 가리킨다 — 오버레이는 인덱스 하나로 두 경우를
 * 다루므로, 그 순간 안내가 엉뚱한 곳을 강조하고 <b>화면은 멀쩡해 보인다.</b>
 */
describe("tourSteps", () => {
  it("★ 걸러도 앞쪽 인덱스는 그대로다", () => {
    const open = tourSteps(false);

    expect(open.length).toBeLessThan(TOUR_STEPS.length);
    open.forEach((step, i) => expect(step).toBe(TOUR_STEPS[i]));
  });

  it("★ 로그인이 필요한 단계는 뒤쪽에 몰려 있다", () => {
    const first = TOUR_STEPS.findIndex((s) => s.requiresAuth === true);

    expect(first).toBeGreaterThanOrEqual(0);
    expect(TOUR_STEPS.slice(first).every((s) => s.requiresAuth === true)).toBe(true);
  });

  it("로그인하면 정의된 것을 다 돈다", () => {
    expect(tourSteps(true)).toBe(TOUR_STEPS);
  });
});

/**
 * 과거 모의투자 구역 (001 FR-043b).
 *
 * <p>접두사로 보면 주차 화면과 채점표까지 이 구역이 되어, 구간을 고르고 넘어간 사람 위로
 * 마지막 단계가 다시 켜진다.
 */
describe("TOUR_AREA — 과거 모의투자 구역", () => {
  const at = (pathname: string) => TOUR_AREA.replay(pathname, new URLSearchParams());

  it("★ 시나리오 목록만 이 구역이다", () => {
    expect(at("/replay")).toBe(true);
  });

  it("★ 주차 화면과 채점표는 이 구역이 아니다", () => {
    expect(at("/replay/42")).toBe(false);
    expect(at("/replay/runs/abc")).toBe(false);
  });
});

/**
 * 어느 구역인가 (2026-09-16).
 *
 * <p><b>종목 상세 판정이 경로에서 `?company=`로 옮겨 갔다.</b> 목록과 상세가 한 주소를 쓰게
 * 되면서 `/stocks/`라는 신호가 사라졌기 때문이다(`app/stocks/page.tsx`).
 *
 * <p>여기가 깨지면 <b>둘러보기 4·5단계(참고 지표·주문 패널)가 조용히 사라진다</b> —
 * 오버레이는 "이 화면이 그 구역이 아니다"로 보고 뒷 단계로 건너뛰므로, 안내가 3단계에서
 * 랭킹으로 점프한다. 화면은 멀쩡해 보이고 단계만 빠진다.
 */
describe("TOUR_AREA — 종목 구역", () => {
  const at = (pathname: string, query = "") =>
    TOUR_AREA.stock(pathname, new URLSearchParams(query));

  it("★ 종목을 고른 주소가 종목 구역이다", () => {
    expect(at("/stocks", "company=42")).toBe(true);
    expect(at("/stocks", "industry=auto&sort=per&company=7")).toBe(true);
  });

  /** 목록은 `stock`이 아니다 — 4·5단계가 가리킬 지표·주문 패널이 그 화면에 없다. */
  it("★ 고르지 않은 목록은 종목 구역이 아니다", () => {
    expect(at("/stocks")).toBe(false);
    expect(at("/stocks", "industry=auto")).toBe(false);
  });

  /** 알아볼 수 없는 값은 화면이 목록으로 여는 것과 **같은 판정**이어야 한다. */
  it("★ 정규화되지 않은 종목 표기는 목록으로 본다", () => {
    expect(at("/stocks", "company=007")).toBe(false);
    expect(at("/stocks", "company=abc")).toBe(false);
  });

  it("다른 화면에 종목이 실려 와도 종목 구역이 아니다", () => {
    expect(at("/search", "company=42")).toBe(false);
    expect(at("/news", "company=42")).toBe(false);
  });
});
