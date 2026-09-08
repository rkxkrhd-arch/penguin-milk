import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { components } from "@/api/schema";
import { VolumeChart } from "../VolumeChart";

type Bar = components["schemas"]["Bar"];

function bar(over: Partial<Bar> & Pick<Bar, "date" | "volume">): Bar {
  return {
    close: 100,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
    ...over,
  };
}

/**
 * ★ 지키는 것: **급증 판정을 화면이 다시 하지 않는다** (002 FR-011 · T007).
 *
 * `volume > volumeAvg20 * 2`를 컴포넌트에서 쓰고 싶어지는 순간이 온다. 그러면 세 가지가
 * 백엔드와 갈라진다 — ① 경계값(정확히 2.0배)을 서버는 포함하고 화면은 뺀다 ② 선행 20거래일이
 * 모자란 구간을 서버는 `false`로 두는데 화면은 `avg20`이 null이라 판정 자체를 못 한다
 * ③ **US2 겹침 캡션이 급증으로 본 날과 차트가 강조하는 날이 달라진다**(SC-005).
 *
 * 그래서 아래 목 데이터는 일부러 어긋나 있다: 배수가 2배가 넘는데 `spike: false`인 봉과,
 * 배수가 1배도 안 되는데 `spike: true`인 봉. **서버 값만 따라야 통과한다.**
 */
describe("VolumeChart — 급증은 서버의 spike만 본다", () => {
  const BARS: Bar[] = [
    // 배수로는 급증인데 서버가 아니라고 했다 → 강조하면 안 된다
    bar({ date: "2026-08-01", volume: 3_000_000, volumeAvg20: 1_000_000, volumeRatio: 3, spike: false }),
    // 배수로는 평범한데 서버가 급증이라고 했다 → 강조해야 한다
    bar({ date: "2026-08-02", volume: 500_000, volumeAvg20: 1_000_000, volumeRatio: 0.5, spike: true }),
    bar({ date: "2026-08-03", volume: 900_000, volumeAvg20: 1_000_000, volumeRatio: 0.9, spike: false }),
  ];

  /**
   * 막대는 봉마다 `<g>` 하나이고 그 **첫 `rect`**다. 두 번째 `rect`가 있으면 급증 캡이고,
   * 범례 스와치는 `<g>` 밖의 작은 svg에 있다. 그래서 `g > rect:first-of-type`이 막대다.
   */
  const barsOf = (c: HTMLElement) => [...c.querySelectorAll("g > rect:first-of-type")];

  it("서버가 spike라고 한 막대만 neon-blue 솔리드로 강조한다", () => {
    const { container } = render(<VolumeChart bars={BARS} />);
    const rects = barsOf(container);

    expect(rects).toHaveLength(3);
    expect(rects[0].getAttribute("class")).toContain("fill-line-faint");
    expect(rects[1].getAttribute("class")).toContain("fill-neon-blue");
    expect(rects[2].getAttribute("class")).toContain("fill-line-faint");
  });

  it("평시 막대는 55%, 급증 막대는 솔리드다 (§2-4)", () => {
    const { container } = render(<VolumeChart bars={BARS} />);
    const rects = barsOf(container);

    expect(rects[0].getAttribute("fill-opacity")).toBe("0.55");
    expect(rects[1].getAttribute("fill-opacity")).toBe("1");
  });

  /**
   * ★ AGENTS.md §6 — **색만으로 의미를 전달하지 않는다.** §2-4가 요구한 그림자를 넣을 수 없어
   * (`preserveAspectRatio="none"`에서 필터가 번진다) 급증 막대는 색만 남을 뻔했다.
   * 캡(모양)과 범례(글자)가 두 번째·세 번째 채널이다 — 지우면 색맹·저시력 사용자가
   * **US2 겹침 캡션이 가리키는 바로 그 날**을 찾을 수 없다(SC-005).
   */
  it("★ 급증 막대에는 캡이 얹히고 평시 막대에는 없다 — 색이 유일한 채널이면 안 된다", () => {
    const { container } = render(<VolumeChart bars={BARS} />);
    const groups = [...container.querySelectorAll("g")];

    expect(groups.map((g) => g.querySelectorAll("rect").length)).toEqual([1, 2, 1]);
  });

  it("★ 급증이 있으면 범례로 말한다", () => {
    render(<VolumeChart bars={BARS} />);
    expect(screen.getByText("급증 · 20일 평균 2배 이상")).toBeInTheDocument();
  });

  it("급증이 없으면 범례에도 없다 — 찾을 수 없는 막대를 찾게 하지 않는다", () => {
    render(<VolumeChart bars={[bar({ date: "2026-08-03", volume: 100 })]} />);
    expect(screen.queryByText(/급증/)).toBeNull();
  });

  /**
   * ★ 첫·마지막 막대가 뷰박스 밖으로 나가면 `<svg>`가 잘라내 **그 두 개만 폭이 절반**이 된다.
   * `xAt`이 0과 `VIEW_W`를 주므로 중심에 그대로 놓으면 반드시 그렇게 된다.
   */
  it("★ 첫·마지막 막대가 잘리지 않는다", () => {
    const { container } = render(<VolumeChart bars={BARS} />);
    const rects = barsOf(container);
    const width = Number(rects[0].getAttribute("width"));

    for (const r of rects) {
      const x = Number(r.getAttribute("x"));
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(1000);
      expect(Number(r.getAttribute("width"))).toBe(width); // 폭이 전부 같다
    }
  });

  /**
   * 도착할 때 아래 축이 사라지면 안 된다 — 스켈레톤이 그린 3줄을 실물도 그린다.
   *
   * ⚠️ `svg[viewBox^=...]` 속성 선택자를 쓰지 않는다. CSS 속성 선택자는 HTML 문서에서 속성
   * **이름**을 소문자로 접어 비교하는데 SVG의 `viewBox`는 카멜케이스라 영영 안 걸린다
   * (jsdom·브라우저 둘 다). `getAttribute`는 정확히 비교한다.
   */
  it("거래량 격자 3줄을 그린다", () => {
    const { container } = render(<VolumeChart bars={BARS} />);
    const svg = [...container.querySelectorAll("svg")].find((s) =>
      s.getAttribute("viewBox")?.startsWith("0 0 1000"),
    )!;
    expect(svg.querySelectorAll(":scope > line")).toHaveLength(3);
  });

  /** 급증 일수도 `spike`에서 센다 — 화면이 배수로 다시 세면 이 숫자가 어긋난다. */
  it("접근 가능한 이름이 서버 기준 급증 일수를 말한다", () => {
    render(<VolumeChart bars={BARS} />);
    expect(screen.getByRole("img", { name: /2배 이상인 날 1일/ })).toBeInTheDocument();
  });

  it("급증이 없으면 없다고 말한다 — 0일이라고 세지 않는다", () => {
    render(<VolumeChart bars={[bar({ date: "2026-08-03", volume: 100 })]} />);
    expect(screen.getByRole("img", { name: /2배 이상인 날 없음/ })).toBeInTheDocument();
  });

  /**
   * 거래량 축은 0에서 시작한다 — 최솟값 기준으로 잡으면 100만 주와 110만 주가 1:10으로 보인다.
   * 가장 작은 막대도 높이가 남아 있어야 그 규칙이 살아 있는 것이다.
   */
  it("작은 거래량 막대도 사라지지 않는다 — 축이 0에서 시작한다", () => {
    const { container } = render(
      <VolumeChart
        bars={[
          bar({ date: "2026-08-01", volume: 1_000_000 }),
          bar({ date: "2026-08-02", volume: 900_000 }),
        ]}
      />,
    );
    const heights = barsOf(container).map((r) => Number(r.getAttribute("height")));

    expect(Math.min(...heights)).toBeGreaterThan(0);
    // 90%짜리 막대가 최대 막대의 절반보다는 커야 한다. 최솟값 기준이면 0에 붙는다.
    expect(Math.min(...heights) / Math.max(...heights)).toBeGreaterThan(0.5);
  });
});

/**
 * 확인 4항목의 거래량 표시 (003 FR-007 · S15P21E103-177).
 *
 * <p>이 표시는 <b>차트 섹션 안에</b> 놓인다. 판정이 `closest`로 가장 가까운 표시를 집으므로
 * 거래량을 만져도 바깥의 차트는 켜지지 않는다 — 그 규칙은 `lib/__tests__/useSawWatch.test.tsx`가
 * 검사하고, 여기서는 표시가 실제로 있는지만 본다. 없으면 확인율이 조용히 0%로 돌아간다.
 */
describe("VolumeChart — 확인 판정 표시", () => {
  it("거래량 확인 표시를 갖는다", () => {
    // `BARS`는 위 describe 안에 있다 — 여기서는 한 봉만 있으면 된다.
    const { container } = render(<VolumeChart bars={[bar({ date: "2026-08-03", volume: 100 })]} />);
    expect(container.querySelector('[data-saw="volume"]')).not.toBeNull();
  });
});
