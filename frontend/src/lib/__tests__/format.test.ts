import { describe, expect, it } from "vitest";
import { formatIndustryAverage, formatMetric } from "@/lib/format";

/**
 * 지표 7종 표기 — 1차 참고 지표 스트립(S5)과 과거 모의투자 주차 재무(009 ③)가 **같은 함수**를
 * 쓴다(002 FR-018~023a · `screens.md S5`).
 *
 * 각자 구현하던 동안 주차 화면이 비율 지표에 100을 곱하지 않아 `+17%`를 `+0.17%`로 그렸고,
 * 현금흐름 업종 평균은 양수 비율을 부호 하나로 눌러 언제나 `+`였다(S15P21E103-275).
 * 재무 팩트가 없어 그 칸이 비어 있던 동안에는 드러날 수 없던 어긋남이다.
 */

describe("formatMetric", () => {
  it("비율 넷은 0~1 소수를 퍼센트로 바꾼다 — 성장률에만 부호를 붙인다", () => {
    // 성장률: 올랐다는 방향이 정보다
    expect(formatMetric("revenue_yoy", 0.168)).toBe("+17%");
    expect(formatMetric("op_yoy", -0.252)).toBe("-25%");
    // 수준 지표: `영익률 +28%`는 "28%p 올랐다"로 읽혀 다른 말이 된다
    expect(formatMetric("op_margin", 0.264)).toBe("26%");
    expect(formatMetric("debt_ratio", 0.42)).toBe("42%");
  });

  it("배수 둘은 소수 1자리이고 PER 음수는 `적자`다", () => {
    expect(formatMetric("per", 58.24)).toBe("58.2");
    expect(formatMetric("pbr", 12.44)).toBe("12.4");
    expect(formatMetric("per", -12.6)).toBe("적자");
  });

  it("현금흐름은 부호만 쓰고 그 음수 부호는 `−`(U+2212)다", () => {
    expect(formatMetric("ocf_sign", 1)).toBe("+");
    // `—`(U+2014, 값 없음)와 다른 글자다. 섞이면 "자료 없음"과 "마이너스"가 같아 보인다
    expect(formatMetric("ocf_sign", -1)).toBe("−");
  });
});

describe("formatIndustryAverage", () => {
  it("현금흐름은 양수 비율을 분수로 편다 — 부호 하나로 누르지 않는다", () => {
    expect(formatIndustryAverage("ocf_sign", 0.75, 4)).toBe("업종 3/4 +");
    expect(formatIndustryAverage("ocf_sign", 0.1, 10)).toBe("업종 1/10 +");
  });

  it("나머지는 값과 같은 규칙으로 쓴다", () => {
    expect(formatIndustryAverage("revenue_yoy", 0.042, 5)).toBe("업종 +4%");
    expect(formatIndustryAverage("op_margin", 0.198, 5)).toBe("업종 20%");
    expect(formatIndustryAverage("per", 41.34, 4)).toBe("업종 41.3");
  });
});
