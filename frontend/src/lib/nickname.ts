"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { components, paths } from "@/api/schema";
import { qk } from "./queryKeys";
// 디바운스는 유저 검색(랭킹)과 함께 쓴다 — 지연 시간이 갈리지 않게 한 곳에 둔다.
import { useDebounced } from "./useDebounced";

type Availability =
  paths["/api/users/nickname-available"]["get"]["responses"]["200"]["content"]["application/json"];
type AuthStatus = components["schemas"]["AuthStatus"];

/**
 * 계약 `Nickname`의 pattern 그대로 — 2~16자 한글·영문·숫자·밑줄.
 *
 * <p>서버가 같은 정규식으로 다시 본다(`Constants.NICKNAME_PATTERN`). 여기 있는 이유는
 * <b>안내를 앞당기기 위해서</b>다: 한 글자만 넣은 상태로 서버를 부르면 매 글자가 왕복이 되고,
 * 그 왕복의 답은 이미 로컬에서 알 수 있는 것이다.
 *
 * <p>`_`와 16자 상한은 MVP 경품 이벤트가 요구한 것이다(2026-09-08 오너 결정) —
 * {@link EVENT_NICKNAME_PATTERN} 참고.
 */
export const NICKNAME_PATTERN = /^[가-힣A-Za-z0-9_]{2,16}$/;

/** 계약 `Nickname`의 길이 상한 — 입력의 `maxLength`가 이 값을 쓴다. */
export const NICKNAME_MAX_LENGTH = 16;

/**
 * MVP 경품 이벤트 참여 형식 — `[지역]_[반]_[이름]` (예: `부울경_4반_우재현`).
 *
 * <p><b>이 정규식은 제출을 막지 않는다.</b> 이벤트에 참여하지 않는 사용자도 가입해야 하고,
 * 닉네임은 이벤트가 끝나도 남는 것이다. 그래서 판정은 확정 직전에 한 번 더 묻는 자리에서만
 * 쓰고(`EventFormatDialog`), 형식·중복 판정({@link useNicknameCheck})과는 섞지 않는다 —
 * 섞으면 "쓸 수 없는 닉네임"과 "이벤트 대상이 아닌 닉네임"이 한 문구로 합쳐진다.
 *
 * <p><b>지역명을 열거하지 않는다.</b> 목록이 틀리면 <b>맞게 쓴 사람에게 경고가 뜬다.</b>
 * 막지 않는 검사에서 거짓 경고는 놓친 경고보다 비싸다 — 헛것을 몇 번 보면 다음 경고도
 * 읽지 않고 넘긴다. 그래서 모양(한글 · `_` · 숫자+`반` · `_` · 한글)까지만 본다.
 *
 * <p>가장 긴 경우가 `부울경_18반_남궁민수`(12자)라 {@link NICKNAME_PATTERN}의 16자 안에 든다.
 */
export const EVENT_NICKNAME_PATTERN = /^[가-힣]{2,4}_[0-9]{1,2}반_[가-힣]{2,5}$/;

/** 이벤트 형식 표기와 예시 — 안내 문구와 경고 다이얼로그가 같은 값을 쓴다. */
export const EVENT_NICKNAME_FORMAT = "[지역]_[반]_[이름]";
export const EVENT_NICKNAME_EXAMPLE = "부울경_4반_우재현";

/**
 * 제목 아래에 <b>항상</b> 보이는 안내. 확정 전에 알리는 것이 이 기능의 절반이다 —
 * 확정하고 나서야 조건을 알면 1차에는 닉네임을 바꿀 방법이 없다(001 FR-004).
 *
 * <p>한 문자열이 아니라 조각인 이유는 <b>형식 표기만 굵게</b> 그리기 때문이다. 한 덩어리로
 * 두면 화면이 그것을 다시 잘라야 하고, 그 자르는 규칙이 문구와 따로 놀게 된다.
 */
export const EVENT_NICKNAME_GUIDE = {
  lead: "경품 이벤트에 참여하려면",
  format: EVENT_NICKNAME_FORMAT,
  tail: "형식으로 지어 주세요.",
} as const;

/**
 * 입력칸의 placeholder. <b>이름이 아니라 예시다</b> — 이 칸이 무엇을 받는지는 `aria-label`이
 * 말한다. `예:`를 붙여 두는 것은 그것이 <b>채워야 할 값이 아니라 본보기</b>임을 그 자리에서
 * 알리기 위해서다. 회색 글자만으로는 미리 입력된 값으로 읽는 사람이 있다.
 */
export const EVENT_NICKNAME_PLACEHOLDER = `예: ${EVENT_NICKNAME_EXAMPLE}`;

/** 화면이 보여 줄 상태 하나로 좁힌 것 — 문구와 제출 가능 여부가 이 값에서만 나온다. */
export type NicknameCheck =
  | { state: "empty" }
  | { state: "format" }
  | { state: "checking" }
  | { state: "taken" }
  | { state: "available" }
  | { state: "error" };

/**
 * 닉네임 중복·형식 검사 (FR-004).
 *
 * <p><b>형식은 로컬에서 먼저 끊는다.</b> 계약이 형식 위반도 200 + `reason: FORMAT`으로
 * 돌려주기로 한 것은 "입력 중 매 글자가 400이 되지 않게" 하려는 것이고, 그 목적은 아예
 * 부르지 않으면 더 잘 달성된다. 서버 판정이 최종이라는 사실은 바뀌지 않는다 —
 * 제출 시 `POST`가 다시 검사한다.
 *
 * <p><b>타이핑 중을 `checking`으로 본다.</b> 디바운스가 끝나지 않았거나 응답이 오지 않은
 * 동안은 "사용 가능"이 아니다. 이 구분이 없으면 마지막 글자를 지운 직후 잠깐
 * 예전 판정("사용 가능")이 남아 그 상태로 제출이 열린다.
 */
export function useNicknameCheck(raw: string): NicknameCheck {
  const candidate = raw.trim();
  const settled = useDebounced(candidate);
  const wellFormed = NICKNAME_PATTERN.test(settled);

  const { data, isLoading, isError } = useQuery<Availability>({
    queryKey: qk.nicknameAvailable(settled),
    queryFn: () =>
      api.get<Availability>(`/api/users/nickname-available?nickname=${encodeURIComponent(settled)}`),
    enabled: wellFormed,
    // 판정은 그 순간의 것이다 — 캐시로 오래 들고 있으면 남이 방금 확정한 닉네임을 계속
    // "사용 가능"으로 보여 준다. 제출이 최종 판정이라 이 값은 안내용이다.
    staleTime: 0,
  });

  if (candidate.length === 0) return { state: "empty" };
  if (!NICKNAME_PATTERN.test(candidate)) return { state: "format" };
  // 디바운스가 따라오지 못한 동안(입력값 ≠ 검사값)도 아직 모르는 상태다.
  if (candidate !== settled || isLoading) return { state: "checking" };
  if (isError) return { state: "error" };
  if (!data) return { state: "checking" };
  if (data.available) return { state: "available" };
  return { state: data.reason === "TAKEN" ? "taken" : "format" };
}

/**
 * 닉네임 확정 = 계정 생성 + 지갑 지급 (FR-003·004·024·025).
 *
 * <p>응답이 새 {@code AuthStatus}라 그것을 캐시에 바로 심는다 — 헤더가 `로그인` 버튼에서
 * 자산 표시로 바뀌는 데 왕복이 한 번 줄고, 그 사이 헤더가 비로그인으로 보이는 순간이 없다.
 */
export function useConfirmNickname() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (nickname: string) =>
      api.post<AuthStatus>("/api/users/me/nickname", { nickname }),
    onSuccess: (status) => {
      queryClient.setQueryData(qk.auth, status);
      // 지갑은 이 순간 생겼다 — 헤더가 총자산을 부를 수 있게 함께 무효화한다.
      queryClient.invalidateQueries({ queryKey: qk.wallet });
    },
  });
}

/**
 * `?returnTo=`를 믿고 그대로 이동하지 않는다.
 *
 * <p>이 값은 URL에서 온다 — `//evil.example`이나 `https://evil.example`을 넣으면 로그인
 * 직후 남의 사이트로 나가는 열린 리다이렉트가 된다. <b>같은 출처의 절대 경로만</b> 통과시키고
 * 나머지는 홈으로 보낸다.
 *
 * <p>`//`를 따로 막는 이유: 브라우저는 `//host`를 프로토콜 상대 URL로 읽어 다른 출처로 나간다.
 * `/`로 시작한다는 검사만으로는 통과한다.
 *
 * <p><b>폴백은 `/news`다</b>(010 FR-013). 로그인을 마친 사람이 도착할 곳은 서비스 소개 화면이
 * 아니라 앱 안이다 — `/`는 2026-09-08부터 랜딩(S12)이다.
 */
export function safeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/news";
  return raw;
}
