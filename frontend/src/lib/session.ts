"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { paths } from "@/api/schema";
import { useAssetStream } from "./assetStream";
import { qk } from "./queryKeys";

export type AuthStatus = paths["/api/auth/me"]["get"]["responses"]["200"]["content"]["application/json"];
export type Wallet = paths["/api/wallet"]["get"]["responses"]["200"]["content"]["application/json"];

/** 인증 상태 (FR-028 ①). 비로그인도 200이라 401 이벤트가 튀지 않는다. */
export function useAuth() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: qk.auth,
    queryFn: () => api.get<AuthStatus>("/api/auth/me"),
  });
  return {
    auth: data,
    authenticated: data?.authenticated === true,
    nicknameConfirmed: data?.nicknameConfirmed === true,
    user: data?.user ?? null,
    isLoading,
    refresh: refetch,
  };
}

/**
 * 지갑 (FR-011·026). 헤더 자산과 지갑 화면이 같은 응답을 쓴다 — 두 곳이 다른 수를 보이면 안 된다.
 *
 * `enabled`가 확실할 때만 부른다. 비로그인 상태로 부르면 401 → `auth:required` 이벤트가 떠서
 * 아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다. FR-007은 "필요할 때" 띄우라고 한다.
 */
export function useWallet(enabled: boolean) {
  /*
   * 011 — 시세가 움직이면 서버가 자산을 다시 계산해 밀어 준다. 받은 값은 아래 쿼리와 같은 키에
   * 들어가므로 **여기서 읽는 방식은 바뀌지 않는다.** 부르는 곳이 셋이어도 통로는 하나다.
   */
  useAssetStream(enabled);

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: qk.wallet,
    queryFn: () => api.get<Wallet>("/api/wallet"),
    enabled,
  });
  /*
   * ⚠️ **`enabled: false`는 요청만 막는다 — 캐시는 그대로 돌려준다.**
   *
   * 지갑 키는 사용자별이 아니라 하나뿐이고(`qk.wallet`), 그 자리는 S1 뉴스의 `PersonalColumn`이
   * 들어오자마자 채운다. 그래서 끈 채로 `data`를 읽으면 **내 지갑**이 나온다. 남의 포트폴리오가
   * 그 값을 받아 그 사람 보유 대신 내 종목·손익·현금을 세우고 있었다(S9, 2026-09-21 신고).
   *
   * 끈 쪽이 값을 못 보게 여기서 끊는다. 부르는 곳마다 `enabled && wallet`을 다시 쓰는 방식이면
   * 다음에 이 훅을 쓰는 화면이 같은 자리에 다시 빠진다 — 훅이 "안 부른다"고 했으면 읽히는 것도
   * 없어야 한다.
   */
  // enabled=false면 TanStack은 isLoading이 아니라 isPending을 세운다. 호출 자체가 없는 상태를
  // "불러오는 중"으로 보고하면 헤더가 영원히 스켈레톤에 머문다.
  return {
    wallet: enabled ? data : undefined,
    error: enabled ? error : null,
    isLoading: enabled && isLoading,
    refresh: refetch,
  };
}
