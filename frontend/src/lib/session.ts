"use client";

import useSWR from "swr";
import { api } from "@/api/client";
import type { paths } from "@/api/schema";

export type AuthStatus = paths["/api/auth/me"]["get"]["responses"]["200"]["content"]["application/json"];
export type Wallet = paths["/api/wallet"]["get"]["responses"]["200"]["content"]["application/json"];

export const AUTH_KEY = "/api/auth/me";
export const WALLET_KEY = "/api/wallet";

/** 인증 상태 (FR-028 ①). 비로그인도 200이라 401 이벤트가 튀지 않는다. */
export function useAuth() {
  const { data, isLoading, mutate } = useSWR<AuthStatus>(AUTH_KEY, api.get, {
    revalidateOnFocus: true,
  });
  return {
    auth: data,
    authenticated: data?.authenticated === true,
    nicknameConfirmed: data?.nicknameConfirmed === true,
    user: data?.user ?? null,
    isLoading,
    refresh: mutate,
  };
}

/**
 * 지갑 (FR-011·026). 헤더 자산과 지갑 화면이 같은 응답을 쓴다 — 두 곳이 다른 수를 보이면 안 된다.
 *
 * `authenticated`가 확실할 때만 부른다. 비로그인 상태로 부르면 401 → `auth:required` 이벤트가 떠서
 * 아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다. FR-007은 "필요할 때" 띄우라고 한다.
 */
export function useWallet(enabled: boolean) {
  const { data, error, isLoading, mutate } = useSWR<Wallet>(enabled ? WALLET_KEY : null, api.get, {
    revalidateOnFocus: true,
  });
  return { wallet: data, error, isLoading: enabled && isLoading, refresh: mutate };
}
