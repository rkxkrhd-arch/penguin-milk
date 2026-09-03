import { describe, expect, it } from "vitest";
import { toProjectionPoint, type CanvasBox } from "../point";

/**
 * 패널이 열려 캔버스가 확대·이동된 상태의 좌표 되돌리기 (2026-09-02 회귀).
 *
 * **국가를 선택해 패널이 열리면 선택 영역이 또 어긋났다.** 캔버스에 CSS transform이
 * 걸리는데 히트 테스트는 변환 전 컨테이너를 기준으로 재고 있었다.
 */

/** 620px 캔버스가 그대로 있는 상태. */
const IDENTITY: CanvasBox = {
  rect: { left: 100, top: 50, width: 620, height: 620 },
  layoutWidth: 620,
  layoutHeight: 620,
};

/**
 * 패널이 열린 상태 — `scale(1.35) translate(-26%, 4%)`.
 * 브라우저는 scale을 먼저 적용하므로 화면 폭이 620 × 1.35 = 837이 되고,
 * translate는 **변환 전 크기 기준**(-26% of 620 = -161.2)에 scale이 곱해진다.
 */
const PANEL_OPEN: CanvasBox = {
  rect: {
    left: 100 + (620 - 837) / 2 + -161.2 * 1.35,
    top: 50 + (620 - 837) / 2 + 24.8 * 1.35,
    width: 837,
    height: 837,
  },
  layoutWidth: 620,
  layoutHeight: 620,
};

describe("toProjectionPoint", () => {
  it("변환이 없으면 컨테이너 기준 좌표 그대로다", () => {
    expect(toProjectionPoint(IDENTITY, 100 + 310, 50 + 310)).toEqual([310, 310]);
  });

  it("★ 확대·이동된 상태에서도 구 중심을 정확히 찾는다", () => {
    // 화면상 캔버스 중앙 = 지구본 중심. 투영 좌표계로는 (310, 310)이어야 한다.
    const cx = PANEL_OPEN.rect.left + PANEL_OPEN.rect.width / 2;
    const cy = PANEL_OPEN.rect.top + PANEL_OPEN.rect.height / 2;

    const [x, y] = toProjectionPoint(PANEL_OPEN, cx, cy)!;

    expect(x).toBeCloseTo(310, 6);
    expect(y).toBeCloseTo(310, 6);
  });

  it("변환 전 좌표를 그대로 쓰면 어긋난다 — 이 테스트가 지키는 것", () => {
    const cx = PANEL_OPEN.rect.left + PANEL_OPEN.rect.width / 2;
    const cy = PANEL_OPEN.rect.top + PANEL_OPEN.rect.height / 2;

    // 예전 코드: 변환이 안 걸린 컨테이너(IDENTITY.rect) 기준으로 뺐다.
    const naiveX = cx - IDENTITY.rect.left;
    const naiveY = cy - IDENTITY.rect.top;

    // 구 반지름(약 308px)에 견줘 무시할 수 없는 거리만큼 밀린다.
    const off = Math.hypot(naiveX - 310, naiveY - 310);
    expect(off).toBeGreaterThan(100);
  });

  it("확대된 상태에서 드래그 이동량도 저절로 줄어든다 — 별도 보정이 필요 없다", () => {
    // 화면에서 135px 끌면 투영 좌표계로는 100px이다. 되돌린 좌표로 dx를 재면
    // 확대 상태에서 1.35배 빨리 도는 문제가 생기지 않는다.
    const [x0] = toProjectionPoint(PANEL_OPEN, PANEL_OPEN.rect.left, 0)!;
    const [x1] = toProjectionPoint(PANEL_OPEN, PANEL_OPEN.rect.left + 135, 0)!;

    expect(x1 - x0).toBeCloseTo(100, 6);
  });

  it("화면 사각형이 0이면 null — 레이아웃 전에는 판정하지 않는다", () => {
    expect(
      toProjectionPoint({ ...IDENTITY, rect: { ...IDENTITY.rect, width: 0 } }, 0, 0),
    ).toBeNull();
  });
});
