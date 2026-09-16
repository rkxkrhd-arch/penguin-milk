import { lookup } from "./lookup";

/**
 * 업종 포인트 컬러 — **업종을 가리키는 UI는 전부 여기서 색을 받는다.**
 *
 * <p>⚠️ <b>이것은 세 번째 색 축이다.</b> `AGENTS.md §1`·`screens.md §2-2`는 유채색을 의미색
 * (호재·악재·활성)과 국가 식별색 둘로만 허용한다. 2026-09-08 자산 비율을 <b>한 줄짜리 누적
 * 막대</b>로 합치면서 조각을 구분할 수단이 색밖에 남지 않아 `asset-*`이라는 이름으로 생겼고,
 * 2026-09-16 사용자 요청으로 <b>업종 배지·업종 막대·업종 라벨</b>까지 같은 값을 쓰게 되면서
 * 이름이 `industry-*`가 되었다. 값과 고른 근거는 `globals.css`의 `@theme` 주석에 있다.
 *
 * <h2>왜 파일이 하나인가</h2>
 * <p>업종색이 화면마다 갈리면 <b>같은 업종이 화면마다 다른 색</b>이 된다 — 라벨이 그랬고
 * (`lib/industry.ts`), 국가 tint가 `/10`과 `/15`로 갈렸던 것과 같은 사고다. 색을 쓰는 모양이
 * 셋(채움·글자·tint)이라 표도 셋이지만 <b>토큰은 하나</b>이고, 업종이 늘면 세 표에 한 줄씩
 * 더한다.
 *
 * <h2>클래스를 문자열로 조립하지 않는다</h2>
 * <p>`` `bg-industry-${code}` ``는 Tailwind가 빌드 때 못 보고 <b>색이 통째로 빠진다</b>
 * (`AGENTS.md §1`). 완성된 클래스를 적어 두고 `lookup()`으로 찾는다 — `??`를 쓰지 않는
 * 이유는 `lib/lookup.ts`에 있다(`MAP["constructor"]`가 함수를 돌려준다).
 *
 * <h2>색만으로 의미를 전달하지 않는다</h2>
 * <p>`AGENTS.md §6` — 업종색이 서는 자리에는 <b>업종 이름이 항상 글자로 함께</b> 있다.
 * 배지는 라벨이 곧 내용이고, 누적 막대는 아래 범례가 이름과 비율을 준다. 막대 자체는
 * 그 범례의 그림이라 접근성 트리에서 뺀다.
 */

/** 채움 — 누적 막대 조각 · 범례 점 · 비율 막대. 계약 `Industry` enum 6개 + 현금. */
const INDUSTRY_FILL: Record<string, string> = {
  semiconductor: "bg-industry-semiconductor",
  auto: "bg-industry-auto",
  oil: "bg-industry-oil",
  finance: "bg-industry-finance",
  telecom: "bg-industry-telecom",
  renewable: "bg-industry-renewable",
  cash: "bg-cash",
};

/**
 * 글자 — 목록의 업종 라벨처럼 <b>표면 없이 글자만 서는 자리</b>.
 *
 * <p>현금은 없다. `--color-cash`는 채움 전용이고(`globals.css`) 글자로 쓰면 `void` 위
 * 2.39:1로 미달이다 — 현금 이름은 `text-ink-dim`이 맡는다.
 */
const INDUSTRY_TEXT: Record<string, string> = {
  semiconductor: "text-industry-semiconductor",
  auto: "text-industry-auto",
  oil: "text-industry-oil",
  finance: "text-industry-finance",
  telecom: "text-industry-telecom",
  renewable: "text-industry-renewable",
};

/**
 * 배지 — **tint 10% + 같은 색 글자**. 농도는 국가 배지와 같다(`screens.md §2-8`).
 *
 * <p>국가 배지가 `/10`과 `/15`로 갈려 같은 나라가 화면마다 다른 농도로 나왔던 일이 있다
 * (`ui/Badge`). 업종은 처음부터 한 값으로 둔다.
 */
const INDUSTRY_TINT: Record<string, string> = {
  semiconductor: "bg-industry-semiconductor/10 text-industry-semiconductor",
  auto: "bg-industry-auto/10 text-industry-auto",
  oil: "bg-industry-oil/10 text-industry-oil",
  finance: "bg-industry-finance/10 text-industry-finance",
  telecom: "bg-industry-telecom/10 text-industry-telecom",
  renewable: "bg-industry-renewable/10 text-industry-renewable",
};

/** 현금 조각의 키. 업종 코드와 같은 표에 있으므로 계약 enum과 겹치지 않는 말을 쓴다. */
export const CASH_KEY = "cash";

/**
 * 계약이 업종을 늘렸는데 `gen:api`·이 표가 아직 안 따라온 경우 <b>무채색으로 그린다</b>.
 * 색이 빠져 조각이 사라지는 것보다, 이름 없는 회색 조각이 보이는 편이 낫다.
 */
export function industryFillClass(key: string): string {
  return lookup(INDUSTRY_FILL, key, "bg-line-faint");
}

/**
 * 모르는 업종의 글자는 <b>2급 그대로</b> 둔다 — 색이 빠져 글자가 사라지는 일은 없어야 한다.
 * 현금(`cash`)도 이 갈래로 떨어진다(위 `INDUSTRY_TEXT` 주석).
 */
export function industryTextClass(key: string): string {
  return lookup(INDUSTRY_TEXT, key, "text-ink-dim");
}

/**
 * 모르는 업종의 배지는 <b>분류 배지의 기본 무채색</b>이다 — `ui/Badge`의 `neutral`과 같은 값을
 * 적어 둔다. 토큰이 아니라 클래스를 돌려주는 자리라 그 톤을 참조할 수 없다.
 */
export function industryTintClass(key: string): string {
  return lookup(INDUSTRY_TINT, key, "bg-void-2 text-ink-dim");
}
