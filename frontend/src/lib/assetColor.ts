import { lookup } from "./lookup";

/**
 * 자산 구성 조각의 색 — 업종 여섯 개 + 현금.
 *
 * <p>⚠️ <b>이것은 세 번째 색 축이다.</b> `AGENTS.md §1`·`screens.md §2-2`는 유채색을 의미색
 * (호재·악재·활성)과 국가 식별색 둘로만 허용한다. 2026-09-08 사용자 요청으로 자산 비율을
 * <b>한 줄짜리 누적 막대</b>로 합치면서, 조각을 구분할 수단이 색밖에 남지 않아 생겼다.
 * 값의 출처는 `globals.css`의 `@theme`이고 거기에 같은 경고가 붙어 있다.
 *
 * <p><b>색만으로 의미를 전달하지 않는다</b>(`AGENTS.md §6`) — 막대 아래 색 점 + 업종 이름 +
 * 비율이 항상 함께 선다. 막대 자체는 그 범례의 그림이라 접근성 트리에서 뺀다.
 *
 * <p><b>클래스를 문자열로 조립하지 않는다</b>(§1 — `` `bg-asset-${code}` ``는 Tailwind가 빌드
 * 때 못 보고 색이 통째로 빠진다). 완성된 클래스를 적어 두고 `lookup()`으로 찾는다
 * (`??`를 쓰지 않는 이유는 `lib/lookup`에 있다).
 */
const ASSET_BG: Record<string, string> = {
  semiconductor: "bg-asset-semiconductor",
  auto: "bg-asset-auto",
  oil: "bg-asset-oil",
  finance: "bg-asset-finance",
  telecom: "bg-asset-telecom",
  renewable: "bg-asset-renewable",
  cash: "bg-asset-cash",
};

/** 현금 조각의 키. 업종 코드와 같은 표에 있으므로 계약 enum과 겹치지 않는 말을 쓴다. */
export const CASH_KEY = "cash";

/**
 * 계약이 업종을 늘렸는데 `gen:api`·이 표가 아직 안 따라온 경우 <b>무채색으로 그린다</b>.
 * 색이 빠져 조각이 사라지는 것보다, 이름 없는 회색 조각이 보이는 편이 낫다.
 */
export function assetColorClass(key: string): string {
  return lookup(ASSET_BG, key, "bg-line-faint");
}
