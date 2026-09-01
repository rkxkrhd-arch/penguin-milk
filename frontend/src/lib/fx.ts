"use client";

import useSWR from "swr";
import { api, ApiError } from "@/api/client";
import type { paths } from "@/api/schema";

export type FxRate = paths["/api/fx/usdkrw"]["get"]["responses"]["200"]["content"]["application/json"];

/** 헌법 III — 원화 환산은 전부 이 값 하나를 본다. 화면이 제 나름의 환율을 만들지 않는다. */
export const FX_KEY = "/api/fx/usdkrw";

/**
 * 기준환율 (T055 · FR-017~020).
 *
 * 갱신 주기가 1분인 이유: 서버가 최대 1시간 재사용하므로(FR-018) 더 자주 물어도 같은 값이다.
 * 1분은 "고시가 막 바뀐 순간"을 늦지 않게 따라가기 위한 값이지 신선도를 올리는 값이 아니다.
 */
export function useFx() {
  const { data, error, isLoading, mutate } = useSWR<FxRate>(FX_KEY, api.get, {
    refreshInterval: 60_000,
    revalidateOnFocus: true,
    // 503은 "원천이 죽었다"는 뜻이라 즉시 재시도해도 같은 답이 온다. 몇 번만 두드리고 만다.
    errorRetryCount: 3,
  });

  const apiError = error instanceof ApiError ? error : undefined;

  return {
    fx: data,
    /** 성공값이 한 번도 없어 환율을 못 쓰는 상태 (FR-020). 미국 종목 매매를 막는 신호. */
    unavailable: !data && !!apiError,
    /** 원천 실패로 마지막 성공값을 쓰는 중 (FR-019). 매매는 막지 않는다. */
    stale: data?.stale === true,
    isLoading,
    error: apiError,
    refresh: mutate,
  };
}
