import { describe, expect, it } from "vitest";

import { TOUR_AREA, TOUR_STEPS, TOUR_TOTAL, tourProgress } from "../steps";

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
