import type { components } from "@/api/schema";
import { lookup } from "./lookup";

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
 *
 * **색은 옆 파일이 갖는다** — `lib/industryColor.ts`. 말과 색을 한 파일에 합치지 않은 것은
 * 색이 `globals.css`의 토큰에 매여 있고(대비·ΔE를 그쪽 테스트가 잰다) 라벨은 계약 enum에
 * 매여 있어서다. 업종이 늘면 **두 파일을 함께** 고친다.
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
 * **`??`만으로는 그 계약이 성립하지 않는다** — `INDUSTRY_LABEL["constructor"]`가 함수를
 * 돌려주고 함수는 nullish가 아니다. 이유와 사고 기록은 `lib/lookup.ts`에 있다.
 */
export function industryLabel(industry: string): string {
  return lookup(INDUSTRY_LABEL, industry, industry);
}

/**
 * `?industry=` 진입값을 업종으로 바꾼다 — 링크를 싣는 쪽은 `lib/routes.ts`의
 * `screenerHref`·`industryNewsHref`이고, 받는 쪽은 S6 스크리너와 S4 검색이다.
 *
 * <p>계약 enum에 없으면 <b>필터 없이(또는 기본 업종으로) 연다.</b> 그대로 서버에 넘기면
 * 400이 되어 <b>조회 자체가</b> 실패하는데, 링크 하나가 낡았다고 목록을 잃는 것은 나쁜
 * 거래다 — 업종은 좁히는 조건이고 없으면 기본값에서 다시 고르면 된다.
 *
 * <p><b>`INDUSTRY_LABEL[raw] !== undefined`로 검사하지 않는다.</b> `?industry=constructor`가
 * `Object.prototype`의 함수를 얻어 통과하고, 그 값이 그대로 쿼리에 실린다(`lib/lookup.ts`).
 * `Object.hasOwn`이 통과시킨 키만 계약의 `Industry`라 단언이 성립한다.
 *
 * <p>006 `lib/search.ts`에 있던 것을 여기로 옮겼다(2026-09-08) — S6이 같은 파라미터를 받기
 * 시작하면서 <b>업종 어휘를 아는 자리</b>가 라벨 맵 옆으로 모이는 것이 맞아졌다. 검색 전용
 * 헬퍼로 두면 스크리너가 006의 데이터 계층을 import하게 된다.
 */
export function industryOrNull(raw: string | null): Industry | null {
  return raw !== null && Object.hasOwn(INDUSTRY_LABEL, raw) ? (raw as Industry) : null;
}
