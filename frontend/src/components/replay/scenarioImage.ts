import type { ScenarioPreset } from "@/api/replay";

/**
 * 시나리오 카드 한 장이 쓰는 사건 사진 한 쌍.
 *
 * 원본은 `public/replay/`의 440px·880px WebP다. 화면에서 크기를 추측해 한 장을 고르지 않고
 * `srcSet`에 1x·2x를 함께 넘겨 브라우저가 픽셀 밀도에 맞는 쪽을 고르게 한다.
 */
export type ScenarioImage = {
  readonly src: string;
  readonly src2x: string;
};

type ScenarioEvent = ScenarioImage & {
  /** 계약에 사건 ID가 없으므로 제목이 직접 말하는 사건을 먼저 찾는다. 소문자로 비교한다. */
  readonly words: readonly string[];
  /** 제목만으로 모르는 프리셋을 놓치지 않도록 사건 창과 겹치는지도 본다. */
  readonly from: string;
  readonly to: string;
};

/**
 * 카드에 쓸 수 있다고 확인한 사건만 둔다(009 FR-019 · S42).
 *
 * `/api/replay/presets` 계약에는 사진이나 사건을 가리키는 필드가 없다. 그래서 화면이 제목과
 * 구간을 사진에 연결한다. 모든 프리셋에 기본 사진을 두지 않는다 — 모르는 사건에 그럴듯한 사진을
 * 세우면 카드가 실제 사건을 설명하는 것처럼 거짓말하게 된다.
 */
const EVENTS: readonly ScenarioEvent[] = [
  {
    words: ["코로나", "팬데믹", "covid"],
    from: "2020-01-01",
    to: "2020-07-31",
    src: "/replay/covid-1x.webp",
    src2x: "/replay/covid-2x.webp",
  },
  {
    words: ["러우", "우크라", "전쟁"],
    from: "2022-01-01",
    to: "2022-08-31",
    src: "/replay/ukraine-1x.webp",
    src2x: "/replay/ukraine-2x.webp",
  },
  {
    words: ["svb", "실리콘밸리", "은행"],
    from: "2023-01-01",
    to: "2023-07-31",
    src: "/replay/svb-1x.webp",
    src2x: "/replay/svb-2x.webp",
  },
];

/**
 * 프리셋이 말하는 사건 사진을 고른다(009 FR-019 · S42).
 *
 * ### 제목이 먼저이고, 구간은 fallback이다
 *
 * 제목에 사건 이름이 있으면 그 뜻을 우선한다. 제목끼리 겹치지 않아도 이 순서를 지켜야 제목과
 * 구간이 서로 다른 사건을 가리킬 때 엉뚱한 사진으로 덮지 않는다. 제목에 사건이 없을 때만 기간이
 * 사건 창과 겹치는지 본다 — 목업의 `연준 금리 인상 시작`(2022-02-28~05-20)은 제목만 보면 사진이
 * 없지만 실제 구간은 러우전쟁과 겹친다.
 *
 * ### 두 경로를 따로 잰다
 *
 * 운영 프리셋 셋은 제목과 구간이 모두 맞아서 구간 fallback이 제목 판정 고장을 가릴 수 있다.
 * 2026-09-22에 제목 판정을 일부러 부숴도 테스트가 통과했고, 그래서
 * `components/replay/__tests__/scenarioImage.test.ts`는 구간이 어긋난 프리셋으로 제목 경로만
 * 따로 잰다.
 * 어느 쪽에도 걸리지 않으면 `null`이다 — 호출부가 사진 없이 기존 카드 표면을 남긴다.
 */
export function scenarioImage(preset: ScenarioPreset): ScenarioImage | null {
  const title = preset.title.toLowerCase();

  const byWord = EVENTS.find((event) => event.words.some((word) => title.includes(word)));
  if (byWord) return { src: byWord.src, src2x: byWord.src2x };

  const byWindow = EVENTS.find(
    (event) => preset.startOn <= event.to && preset.endOn >= event.from,
  );
  return byWindow ? { src: byWindow.src, src2x: byWindow.src2x } : null;
}
