import { COUNTRY_ORDER } from "@/api/news";
import { countryLabel } from "@/lib/country";

/**
 * 랜딩의 화면 목록 — **스냅 한 칸이 한 화면이다** (010 FR-017).
 *
 * <p>인디케이터와 각 절이 <b>같은 배열</b>을 읽는다. 두 곳이 각자 목록을 들면 절을 하나 더할 때
 * 한쪽만 늘어나고, 인디케이터가 가리키는 자리와 실제 화면이 어긋난다 —
 * `components/shell/navItems.ts`가 레일과 탭 바를 한 배열로 묶은 것과 같은 이유다.
 *
 * <p><b>나라는 다섯 칸이다.</b> 한 칸에 다섯 나라를 모으면 스크롤이 지구본을 돌릴 여지가
 * 사라진다 — 칸을 넘길 때마다 그 나라가 정면으로 오는 것이 이 화면의 연출이다(FR-004).
 * 목록을 `COUNTRY_ORDER`에서 만드는 이유도 같다: 나라가 늘면 칸도 함께 늘어야 한다.
 *
 * <p>`id`는 인디케이터의 링크 목적지이고 `#`으로 직접 열 수도 있다. 그래서 사람이 읽을 수 있는
 * 값으로 둔다.
 *
 * <p>⚠️ <b>`label`은 짧아야 한다.</b> 인디케이터는 위치를 알리는 표시이고 그 칸을 요약하는
 * 자리가 아니다. 그리고 <b>가장 긴 라벨이 칸의 오른쪽에 비워야 하는 폭을 정한다</b> —
 * 이름표가 화면 오른쪽에서 왼쪽으로 뻗으므로, 길어지면 칸의 내용을 덮는다
 * (`StickySection`의 `lg:pr-40`이 그 폭이다). 여섯 글자를 넘기지 않는다.
 */
export interface LandingPage {
  readonly id: string;
  /** 인디케이터가 읽는 이름. 보조 기술에는 항상, 눈에는 지금 칸에서만 보인다. */
  readonly label: string;
}

export const LANDING_PAGES: readonly LandingPage[] = [
  { id: "landing-hero", label: "시작" },
  ...COUNTRY_ORDER.map((code) => ({ id: `landing-country-${code}`, label: countryLabel(code) })),
  { id: "landing-flow", label: "뉴스와 종목" },
  { id: "landing-judgement", label: "확인 항목" },
  { id: "landing-ranking", label: "랭킹" },
  { id: "landing-entry", label: "들어가기" },
] as const;

/** 나라 칸의 id — 국가 절과 인디케이터가 같은 규칙을 쓴다. */
export function countryPageId(code: string): string {
  return `landing-country-${code}`;
}
