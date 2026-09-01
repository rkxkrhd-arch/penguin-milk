"use client";

import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import type { paths } from "@/api/schema";
import { qk } from "./queryKeys";

export type FxRate = paths["/api/fx/usdkrw"]["get"]["responses"]["200"]["content"]["application/json"];

/**
 * 기준환율 (T055 · FR-017~020). **헌법 III의 프론트 단일 통과 지점** —
 * 원화 환산이 필요한 화면은 제 나름의 환율을 만들지 말고 이걸 부른다.
 *
 * 1분 주기인 이유: 서버가 최대 1시간 재사용하므로(FR-018) 더 자주 물어도 같은 값이다.
 * "고시가 막 바뀐 순간"을 늦지 않게 따라가려는 값이지 신선도를 올리는 값이 아니다.
 */
export function useFx() {
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: qk.fx,
    queryFn: () => api.get<FxRate>("/api/fx/usdkrw"),
    staleTime: 60_000,
    refetchInterval: 60_000,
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
    refresh: refetch,
  };
}
