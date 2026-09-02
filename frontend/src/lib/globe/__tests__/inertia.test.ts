import { describe, expect, it } from "vitest";
import { DRAG_SLOP_PX, TAP_MAX_MS, createInertia, isTap } from "../inertia";

/**
 * 드래그 관성 (T017 · FR-002 · research.md R-03).
 *
 * **틀려도 화면은 그럴듯하다** — 지구본이 돌긴 도는데 120Hz 노트북에서만 절반 만에 멈춘다.
 * 그래서 시간 기반인지를 테스트가 못 박는다.
 */

describe("createInertia", () => {
  it("놓으면 약 800ms 안에 멈춘다", () => {
    const spin = createInertia();
    spin.release(120); // deg/s
    // 60Hz로 1초를 흘린다
    let t = 0;
    for (let i = 0; i < 60; i++) {
      t += 1000 / 60;
      spin.advance(1000 / 60);
    }
    expect(t).toBeGreaterThan(800);
    expect(spin.isSpinning()).toBe(false);
  });

  it("멈추기 전에는 계속 돈다", () => {
    const spin = createInertia();
    spin.release(120);
    spin.advance(100);
    expect(spin.isSpinning()).toBe(true);
    expect(Math.abs(spin.takeDelta())).toBeGreaterThan(0);
  });

  it("감속이 경과 시간 기반이다 — 120Hz에서도 같은 시간이 걸린다", () => {
    // 프레임 수로 상수를 박으면 120Hz에서 절반 시간에 멈춘다.
    const total = (hz: number) => {
      const spin = createInertia();
      spin.release(120);
      const step = 1000 / hz;
      let travelled = 0;
      let elapsed = 0;
      while (spin.isSpinning() && elapsed < 5000) {
        spin.advance(step);
        travelled += Math.abs(spin.takeDelta());
        elapsed += step;
      }
      return { travelled, elapsed };
    };

    const at60 = total(60);
    const at120 = total(120);

    // 멈추는 시각이 같아야 한다 (한 프레임 오차 허용)
    expect(Math.abs(at60.elapsed - at120.elapsed)).toBeLessThan(1000 / 60 + 1);
    // 회전한 총 각도도 같아야 한다 (적분 오차 5% 이내)
    expect(Math.abs(at60.travelled - at120.travelled) / at60.travelled).toBeLessThan(0.05);
  });

  it("새로 드래그하면 이전 관성이 즉시 끊긴다", () => {
    const spin = createInertia();
    spin.release(200);
    spin.advance(50);
    spin.grab();
    expect(spin.isSpinning()).toBe(false);
  });
});

describe("isTap — 드래그와 클릭 판별", () => {
  it("거의 안 움직이고 짧게 누르면 클릭이다", () => {
    expect(isTap({ movedPx: 0, heldMs: 80 })).toBe(true);
    expect(isTap({ movedPx: DRAG_SLOP_PX, heldMs: TAP_MAX_MS })).toBe(true);
  });

  it("많이 움직였으면 드래그다 — 짧게 눌렀어도", () => {
    expect(isTap({ movedPx: DRAG_SLOP_PX + 1, heldMs: 50 })).toBe(false);
  });

  it("오래 눌렀으면 드래그다 — 안 움직였어도", () => {
    // 지구본을 잡아 세워 두는 동작이다. 놓을 때 국가가 선택되면 안 된다.
    expect(isTap({ movedPx: 0, heldMs: TAP_MAX_MS + 1 })).toBe(false);
  });

  it("관성이 도는 중에도 클릭은 산다", () => {
    const spin = createInertia();
    spin.release(200);
    spin.advance(50);
    expect(spin.isSpinning()).toBe(true);
    spin.grab(); // 눌러서 세우고
    expect(isTap({ movedPx: 1, heldMs: 90 })).toBe(true); // 바로 놓으면 클릭
  });
});
