/**
 * 랜딩의 화면 목록 — **스냅 한 칸이 한 화면이다** (010 FR-017).
 *
 * <p>인디케이터와 각 절이 <b>같은 배열</b>을 읽는다. 두 곳이 각자 목록을 들면 절을 하나 더할 때
 * 한쪽만 늘어나고, 인디케이터가 가리키는 자리와 실제 화면이 어긋난다 —
 * `components/shell/navItems.ts`가 레일과 탭 바를 한 배열로 묶은 것과 같은 이유다.
 *
 * <h2>★ 나라는 한 칸이다 (2026-09-09 오너 요청 ⑲)</h2>
 * <p>그전에는 다섯 나라가 <b>각자 칸을 갖고</b> 있었다. 열 칸 중 다섯이 같은 종류였으므로
 * <b>인디케이터의 점 절반이 나라</b>였고, 다음 이야기로 가려면 스크롤을 다섯 번 내려야 했다 —
 * <b>단계가 너무 깊다</b>는 판단이다. 나라를 한 칸에 모으고, 나라를 바꾸는 일은 그 칸의 왼쪽
 * 목록을 <b>눌러서</b> 한다(`CountryTour`).
 *
 * <p><b>이 목록이 여섯이지만 하늘은 이 수에 매이지 않는다</b>(2026-09-10). 2026-09-09까지는
 * 하늘의 높이(칸 수 × 100svh)와 곡선(전체 높이의 백분율)이 이 수를 읽어서, 칸을 더하거나 빼면
 * 밤에서 낮으로 넘어가는 자리가 어긋났다. 지금은 하늘이 문서 전체를 덮고 새벽을 <b>바닥에서
 * 위로</b> 잰다(`LandingSky`·`globals.css`의 `landing-sky`) — 마지막 칸 하나만 대낮이고 그 앞은
 * 몇 칸이든 우주다. <b>다만 마지막 칸이 100svh보다 길어지면</b> 그 기준이 어긋나므로, 마지막
 * 칸에 내용을 더할 때는 그 칸이 한 화면에 들어가는지를 본다.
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

/**
 * 나라 칸의 id — `CountryTour`와 인디케이터가 같은 값을 쓴다.
 *
 * <p>나라별 id(`landing-country-kr` …)를 만들던 `countryPageId()`를 대신한다. 칸이 하나이므로
 * 주소도 하나다 — `#landing-country`로 열면 그 칸의 첫 나라가 선택된 상태로 선다.
 */
export const COUNTRY_PAGE_ID = "landing-country";

export const LANDING_PAGES: readonly LandingPage[] = [
  { id: "landing-hero", label: "시작" },
  { id: COUNTRY_PAGE_ID, label: "나라" },
  { id: "landing-flow", label: "뉴스와 종목" },
  { id: "landing-judgement", label: "확인 항목" },
  { id: "landing-ranking", label: "랭킹" },
  { id: "landing-entry", label: "들어가기" },
] as const;
