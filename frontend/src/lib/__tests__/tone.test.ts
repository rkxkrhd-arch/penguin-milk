import { describe, expect, it } from "vitest";

import { pctTone, signTone } from "../tone";

/**
 * 의미색 (`screens.md §2-2` · `AGENTS.md §1`).
 *
 * <p>손익·등락을 그리는 아홉 자리가 이 두 함수로 모였다. 여기가 갈리면 화면들이 함께 갈린다.
 */

const UP = "text-neon-emerald";
const DOWN = "text-neon-pink";
const FLAT = "text-ink-dim";

describe("signTone — 방향이 있는 값의 색", () => {
  it("★ 0에는 의미색을 칠하지 않는다 — 초록이면 사용자가 이익으로 읽는다", () => {
    expect(signTone(0)).toBe(FLAT);
    // -0은 0이다. `Object.is`로 갈리면 같은 값이 두 색을 갖는다.
    expect(signTone(-0)).toBe(FLAT);
  });

  it("양수는 상승색, 음수는 하락색이다", () => {
    expect(signTone(1)).toBe(UP);
    expect(signTone(10_240_000)).toBe(UP);
    expect(signTone(-1)).toBe(DOWN);
    expect(signTone(-10_240_000)).toBe(DOWN);
  });
});

describe("pctTone — 퍼센트는 보이는 값으로 판정한다", () => {
  /**
   * ★ 이 함수가 존재하는 이유다.
   *
   * <p>원본값으로 색을 정하면 `-0.004`가 <b>`-0.00%`라고 쓰인 채 분홍</b>으로 칠해진다.
   * 사용자는 "0%인데 왜 손실 색이지"를 보게 된다. 색·부호·글자가 같은 숫자 하나에서 나와야
   * 한다(`lib/format.roundedPct`).
   */
  it("★ 반올림하면 0이 되는 값에는 의미색을 칠하지 않는다", () => {
    expect(pctTone(-0.004)).toBe(FLAT);
    expect(pctTone(0.004)).toBe(FLAT);
    // 경계 바로 바깥은 색이 붙는다 — 그래야 `-0.01%`라고 쓰인 값이 무채색이 되지 않는다.
    expect(pctTone(-0.01)).toBe(DOWN);
    expect(pctTone(0.01)).toBe(UP);
  });

  it("★ 자릿수를 바꾸면 판정 경계도 함께 움직인다", () => {
    // 표기와 판정이 같은 자릿수를 써야 한다. `formatSignedPct`에 넘긴 값과 같아야 하는 이유다.
    expect(pctTone(0.04, 2)).toBe(UP);
    expect(pctTone(0.04, 1)).toBe(FLAT);
    expect(pctTone(0.4, 1)).toBe(UP);
    expect(pctTone(0.4, 0)).toBe(FLAT);
  });

  it("보통 값은 부호를 그대로 따른다", () => {
    expect(pctTone(2.05)).toBe(UP);
    expect(pctTone(-1.47)).toBe(DOWN);
    expect(pctTone(0)).toBe(FLAT);
  });
});
