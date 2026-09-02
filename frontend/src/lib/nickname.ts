"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { components, paths } from "@/api/schema";
import { qk } from "./queryKeys";

type Availability =
  paths["/api/users/nickname-available"]["get"]["responses"]["200"]["content"]["application/json"];
type AuthStatus = components["schemas"]["AuthStatus"];

/**
 * 계약 `Nickname`의 pattern 그대로 — 2~12자 한글·영문·숫자.
 *
 * <p>서버가 같은 정규식으로 다시 본다(`Constants.NICKNAME_PATTERN`). 여기 있는 이유는
 * <b>안내를 앞당기기 위해서</b>다: 한 글자만 넣은 상태로 서버를 부르면 매 글자가 왕복이 되고,
 * 그 왕복의 답은 이미 로컬에서 알 수 있는 것이다.
 */
export const NICKNAME_PATTERN = /^[가-힣A-Za-z0-9]{2,12}$/;

/** 검사를 시작하기 전 기다리는 시간(FR-004 "입력 중 실시간"). */
const DEBOUNCE_MS = 300;

/**
 * 입력이 멈춘 뒤의 값. 타이핑 중에는 이전 값을 유지한다.
 *
 * <p>매 글자 요청하면 12자를 넣는 동안 11번을 버리는 요청이 나간다. 300ms는 "실시간"으로
 * 느껴지는 하한이면서 한 단어를 다 치는 시간보다 짧다.
 */
function useDebounced<T>(value: T, delayMs = DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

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
 */
export function safeReturnTo(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}
