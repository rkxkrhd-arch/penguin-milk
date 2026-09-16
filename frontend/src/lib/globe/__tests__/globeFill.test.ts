import { describe, expect, it } from "vitest";
import { geoOrthographic } from "d3-geo";
import {
  clampPhi,
  degPerPx,
  fitProjection,
  GLOBE_FILL,
  GLOBE_FILL_FOCUSED,
  panelWidth,
  PHI_LIMIT,
  shouldAutoSpin,
} from "../engine";

/**
 * 지구본 크기와 자유 회전 (005 FR-002·035).
 *
 * ⚠️ **크기는 모든 화면에서 같아야 한다.** 화면을 옮길 때마다 지구본이 커졌다 작아지면
 * 같은 세계 안에 있다는 감각이 깨진다(005 FR-028이 배경 지구본을 두는 이유다).
 * 예외는 **뉴스 화면에서 나라를 골랐을 때 하나뿐**이다.
 */

describe("GLOBE_FILL — 기본은 위아래 여백을 남긴다", () => {
  it("기본값이 1보다 작다 — 꽉 채우면 여백이 사라진다", () => {
    expect(GLOBE_FILL).toBeLessThan(1);
    // 화면 높이의 75~80%가 오너가 정한 폭이다(2026-09-15) — 좌우 열과 겹치지 않는 크기.
    expect(GLOBE_FILL).toBeGreaterThanOrEqual(0.75);
    expect(GLOBE_FILL).toBeLessThanOrEqual(0.8);
  });

  it("★ 1440×900에서 위아래 여백이 생긴다", () => {
    const cssH = 900;
    const p = fitProjection(geoOrthographic(), 1376, cssH, 0, GLOBE_FILL);
    const diameter = p.scale() * 2;

    // 꽉 채우면 지름이 896이라 위아래 2px씩만 남는다. 여백이 한 자리 수여서는 안 된다.
    expect(diameter).toBeLessThan(cssH - 100);
    expect((cssH - diameter) / 2).toBeGreaterThan(50);
  });

  /**
   * ★ **나라를 골라도 지구본 크기가 그대로다** (2026-09-15 오너 요청).
   *
   * 2026-09-03~09-15에는 패널이 열리면 남는 영역을 꽉 채웠다(1.0). 그때는 좌우 카드가 함께
   * 사라져 지구본과 패널만 남았기 때문이다. 이제 셋 다 남으므로 커질 자리가 없고, 고르기
   * 전후로 크기가 같아야 지구본이 제자리에 있는 것처럼 보인다.
   */
  it("★ 나라를 골라도 채움 비율이 같다 — 좌우 열이 그대로 남는다", () => {
    expect(GLOBE_FILL_FOCUSED).toBe(GLOBE_FILL);

    const cssW = 1376;
    const cssH = 900;
    const inset = panelWidth(cssW);
    const open = fitProjection(geoOrthographic(), cssW, cssH, inset, GLOBE_FILL_FOCUSED);
    const free = cssW - inset;
    expect(open.scale()).toBeCloseTo((Math.min(free, cssH) * GLOBE_FILL_FOCUSED) / 2 - 2, 6);
  });

  it("배경이든 무대든 같은 비율이면 같은 크기다 — 화면을 옮겨도 지구본이 튀지 않는다", () => {
    const a = fitProjection(geoOrthographic(), 1376, 900, 0, GLOBE_FILL);
    const b = fitProjection(geoOrthographic(), 1376, 900, 0, GLOBE_FILL);
    expect(a.scale()).toBe(b.scale());
  });
});

describe("clampPhi — 위아래 회전은 극에서 선다", () => {
  it("범위 안은 그대로 둔다", () => {
    expect(clampPhi(0)).toBe(0);
    expect(clampPhi(45)).toBe(45);
    expect(clampPhi(-45)).toBe(-45);
  });

  it("★ 극을 넘어가지 않는다 — 넘으면 지구본이 뒤집혀 방향 감각을 잃는다", () => {
    expect(clampPhi(PHI_LIMIT + 30)).toBe(PHI_LIMIT);
    expect(clampPhi(-PHI_LIMIT - 30)).toBe(-PHI_LIMIT);
    expect(clampPhi(1000)).toBe(PHI_LIMIT);
  });
});

describe("degPerPx — 회전 속도는 지구본 크기에서 나온다 (005 FR-002)", () => {
  it("★ 커서 아래의 지점이 손을 따라온다 — 1px이 호 길이 1px에 해당한다", () => {
    for (const radius of [167, 351, 387, 448]) {
      const arc = (degPerPx(radius) * Math.PI) / 180 * radius; // rad × r = 호 길이
      expect(arc).toBeCloseTo(1, 6);
    }
  });

  it("지구본이 커지면 픽셀당 각도가 줄어든다 — 상수로 박으면 커질 때 빨라진다", () => {
    expect(degPerPx(448)).toBeLessThan(degPerPx(351));
  });

  it("예전 상수(0.28)보다 느리다 — 1440×900 기본 크기 기준", () => {
    const radius = (Math.min(1376, 900) * GLOBE_FILL) / 2 - 2;
    expect(degPerPx(radius)).toBeLessThan(0.28);
  });

  it("반지름이 0이면 0이다 — 지형이 오기 전에 나누기가 터지지 않는다", () => {
    expect(degPerPx(0)).toBe(0);
  });
});

/**
 * 자동 자전을 멈추는 조건 (005 FR-028).
 *
 * ⚠️ **커서가 나라 위에 있을 때 멈추는 것이 핵심이다.** 여기서 계속 돌면 툴팁이 가리키는
 * 나라가 커서 아래에서 빠져나간다 — 호버는 포인터가 움직일 때만 다시 계산되기 때문이다.
 */
describe("shouldAutoSpin — 언제 자전하는가 (005 FR-028)", () => {
  const idle = { selectedCountry: null, grabbing: false, hoveredCountry: null };

  it("아무 일도 없으면 돈다 — 뉴스 화면에서도 마찬가지다", () => {
    expect(shouldAutoSpin(idle)).toBe(true);
  });

  it("나라를 골랐으면 멈춘다 — 고른 나라가 화면 밖으로 흘러가면 안 된다", () => {
    expect(shouldAutoSpin({ ...idle, selectedCountry: "us" })).toBe(false);
  });

  it("누르고 있으면 멈춘다", () => {
    expect(shouldAutoSpin({ ...idle, grabbing: true })).toBe(false);
  });

  it("★ 커서가 나라 위에 있으면 멈춘다 — 툴팁이 가리키는 나라가 빠져나가면 안 된다", () => {
    expect(shouldAutoSpin({ ...idle, hoveredCountry: "de" })).toBe(false);
  });

  it("★ 랜딩이 나라를 비추고 있으면 멈춘다 — 카드가 가리키는 나라가 흘러가면 안 된다 (010 FR-004)", () => {
    expect(shouldAutoSpin({ ...idle, spotlightCountry: "kr" })).toBe(false);
  });

  it("비추기가 끝나면 다시 돈다", () => {
    expect(shouldAutoSpin({ ...idle, spotlightCountry: null })).toBe(true);
  });
});
