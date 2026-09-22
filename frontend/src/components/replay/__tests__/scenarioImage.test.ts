import { describe, expect, it } from "vitest";
import type { ScenarioPreset } from "@/api/replay";
import { scenarioImage } from "../scenarioImage";

/**
 * 프리셋 → 사진 (009 FR-019 · S42).
 *
 * 계약에 사진을 가리키는 필드가 없어 화면이 골라야 한다. 무엇으로 고르는지가 이 테스트다 —
 * 제목의 말이 먼저이고, 안 걸리면 구간이다.
 */

function preset(over: Partial<ScenarioPreset>): ScenarioPreset {
  return {
    id: 1,
    title: "코로나 침체",
    blurb: "한 줄",
    startOn: "2020-02-03",
    endOn: "2020-04-26",
    weeks: 12,
    ...over,
  };
}

describe("scenarioImage", () => {
  it("운영 프리셋 셋이 각자 다른 사진을 받는다", () => {
    expect(scenarioImage(preset({ title: "코로나 침체" }))?.src).toContain("covid");
    expect(
      scenarioImage(preset({ title: "러우전쟁 충격", startOn: "2022-02-07", endOn: "2022-05-01" }))
        ?.src,
    ).toContain("ukraine");
    expect(
      scenarioImage(preset({ title: "SVB 파산", startOn: "2023-02-20", endOn: "2023-04-14" }))?.src,
    ).toContain("svb");
  });

  /**
   * ★ 구간으로도 걸리는 프리셋으로는 제목 경로를 잴 수 없다 — 운영 프리셋 셋은 제목과 구간이
   * 둘 다 맞아서, 제목 판정을 통째로 부숴도 위 테스트가 그대로 통과한다(2026-09-22에 실제로
   * 부숴 봤다). 그래서 **구간이 어긋난 프리셋**으로 그 경로만 따로 잰다.
   */
  it("★ 구간이 사건과 어긋나도 제목이 말하면 그 사진이다", () => {
    const moved = preset({ title: "코로나 침체", startOn: "2019-01-07", endOn: "2019-03-31" });

    expect(scenarioImage(moved)?.src).toContain("covid");
  });

  it("★ 제목과 구간이 서로 다른 사건을 가리키면 제목이 이긴다", () => {
    const covidTitleInSvbWindow = preset({
      title: "코로나 침체",
      startOn: "2023-02-20",
      endOn: "2023-04-14",
    });

    expect(scenarioImage(covidTitleInSvbWindow)?.src).toContain("covid");
  });

  it("제목이 사건을 말하지 않아도 구간이 같으면 그 사건의 사진이다", () => {
    const fed = preset({
      title: "연준 금리 인상 시작",
      startOn: "2022-02-28",
      endOn: "2022-05-20",
    });

    expect(scenarioImage(fed)?.src).toContain("ukraine");
  });

  it("★ 모르는 사건에는 사진을 붙이지 않는다 — 아무 사진이나 세우면 카드가 거짓말을 한다", () => {
    const unknown = preset({ title: "최근 12주", startOn: "2026-07-06", endOn: "2026-09-27" });

    expect(scenarioImage(unknown)).toBeNull();
  });

  it("1x와 2x가 짝으로 온다 — 한쪽만 주면 `srcSet`이 반쪽이 된다", () => {
    const image = scenarioImage(preset({}));

    expect(image).toEqual({ src: "/replay/covid-1x.webp", src2x: "/replay/covid-2x.webp" });
  });
});
