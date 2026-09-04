import { COUNTRY_ORDER, type CountryCode } from "@/api/news";
import { lookup } from "./lookup";

/**
 * 국가 코드 → 한글 라벨.
 *
 * <p><b>거의 모든 화면은 이 맵을 쓰지 않는다.</b> 국가 이름은 서버가 응답에 담아 보내고
 * (`Country.name` — 001 계약), 결과 행·토픽 배지는 그 값을 그대로 그린다. 이름의 주인은
 * 백엔드 `company/Countries`이고 그 사실은 바뀌지 않는다.
 *
 * <p>그런데 <b>필터 컨트롤은 결과가 오기 전에 그려져야 한다.</b> 006 검색의 국가 칩 6개는
 * 첫 검색 이전에도, 0건일 때도 화면에 있어야 하므로(FR-005) 응답에서 이름을 얻을 수 없다.
 * 그 한 가지 용도 때문에 라벨을 여기 둔다 — <b>선택 컨트롤 전용</b>이다.
 *
 * <p>코드 목록을 직접 나열하지 않고 {@link COUNTRY_ORDER}를 쓰는 이유: 코드가 두 곳에 있으면
 * 국가가 늘 때 한쪽만 늘어난다. 순서까지 그쪽이 정하므로 칩 순서도 지구본과 같아진다.
 * 라벨이 빠진 코드는 `country.test.ts`가 잡는다.
 *
 * `lib/`에 둔 것은 `lib/industry.ts`와 같은 판단이다 — 006 전용이 아니고, 002·005도 국가를
 * 고르는 컨트롤이 생기면 같은 말을 써야 한다(AGENTS.md §10).
 */
export const COUNTRY_LABEL: Record<CountryCode, string> = {
  kr: "대한민국",
  us: "미국",
  cn: "중국",
  jp: "일본",
  de: "독일",
};

/**
 * 라벨을 못 찾으면 코드를 그대로 보여준다 — 빈 칩보다 `br`이 낫다.
 *
 * <p>`??`만으로는 그 계약이 성립하지 않는다. 이유와 사고 기록은 `lib/lookup.ts`에 있다.
 */
export function countryLabel(code: string): string {
  return lookup(COUNTRY_LABEL, code, code);
}

/**
 * 국기 이모지.
 *
 * <p><b>이모지를 아이콘으로 쓰지 않는다는 규칙(`AGENTS.md §6`)의 예외다.</b> `screens.md §2-3`이
 * 국가 식별색을 두면서 *"미국(orange 25°)과 일본(amber 45°)이 인접해 배지 tint 위에서
 * 4.27:1 / 4.25:1로 AA 경계다. <b>국기 이모지와 국가명을 항상 병기해</b> 색은 보조 식별"*로
 * 정했다 — 색이 못 하는 구분을 국기가 맡는 구조라 빼면 대비 근거가 무너진다.
 *
 * <p><b>국가명과 반드시 함께 쓴다.</b> 이모지만 두면 `currentColor`를 무시하는 색 폰트 하나가
 * 유일한 식별 채널이 된다(§6이 금지하는 그 상태다). 이모지에는 `aria-hidden`을 걸고 이름을
 * 텍스트로 남긴다 — 스크린리더는 국기를 읽지 않는다.
 *
 * <p>맵이 <b>네 벌</b>이었다(`ArticleGroup`·`BriefingPanel`·`CountryFallbackList`·
 * `CountryTooltip`). 계약이 국가를 늘리면 네 곳을 다 고쳐야 했고, 빠뜨린 곳은 🏳로 나온다.
 */
const COUNTRY_FLAG: Record<CountryCode, string> = {
  kr: "🇰🇷",
  us: "🇺🇸",
  cn: "🇨🇳",
  jp: "🇯🇵",
  de: "🇩🇪",
};

/** 모르는 코드는 백기다 — 빈 자리를 남기면 줄 정렬이 어긋난다. */
export function countryFlag(code: string): string {
  return lookup(COUNTRY_FLAG, code, "🏳");
}

export { COUNTRY_ORDER, type CountryCode };
