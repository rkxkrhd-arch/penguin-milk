import type { components } from "@/api/schema";

export type Industry = components["schemas"]["Industry"];

/**
 * 업종 코드 → 한글 라벨. 계약 `Industry` enum 6개와 1:1이다
 * (`001-foundation/contracts/openapi.yaml` — *"반도체·자동차·석유·금융·통신·재생에너지"*).
 *
 * **화면에서 이 말을 다시 타이핑하지 않는다.** S5 헤더 업종 칩(FR-008)·S6 업종 탭(FR-002)·
 * S1 업종별 토픽 카드가 **같은 업종을 같은 말로** 불러야 한다. 두 벌이 되면 한쪽만 고쳐지고
 * 사용자는 `재생에너지`와 `재생 에너지`를 다른 업종으로 읽는다.
 *
 * `lib/`에 둔 이유는 002 전용이 아니어서다 — 라벨의 출처는 001이 소유한 계약 enum이고,
 * 005 지구본 카드도 같은 값을 쓴다(AGENTS.md §10).
 */
export const INDUSTRY_LABEL: Record<Industry, string> = {
  semiconductor: "반도체",
  auto: "자동차",
  oil: "석유",
  finance: "금융",
  telecom: "통신",
  renewable: "재생에너지",
};

/**
 * 라벨을 못 찾으면 코드를 그대로 보여준다. 계약이 업종을 늘렸는데 `gen:api`를 안 돌린
 * 상태에서도 화면이 `undefined`를 그리지 않게 하려는 것이다 — 빈 칩보다 `biotech`가 낫다.
 *
 * **`??`만으로는 그 계약이 성립하지 않는다.** `INDUSTRY_LABEL["constructor"]`는
 * `Object.prototype`을 타고 올라가 **함수**를 돌려주고, 함수는 nullish가 아니라 `??`가 발동하지
 * 않는다. 그러면 `<span>{industryLabel("constructor")}</span>`이 함수를 자식으로 받아
 * React가 조용히 버리고 **빈 칩**이 남는다 — 이 주석이 막겠다고 한 바로 그 상태다.
 * `toString`·`valueOf`·`__proto__`도 같다. 그래서 자기 키인지부터 본다.
 */
export function industryLabel(industry: string): string {
  return Object.hasOwn(INDUSTRY_LABEL, industry)
    ? INDUSTRY_LABEL[industry as Industry]
    : industry;
}
