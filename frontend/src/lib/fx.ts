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

/**
 * 현재가를 원화로 — **환산은 이 함수 하나를 지난다**(헌법 III · `AGENTS.md §4`).
 *
 * <p>원래 `PriceHeader`가 파일 안에 사사로이 들고 있었다. 넓은 화면의 종목 레일이 <b>선택된
 * 행에서 같은 환산</b>을 하게 되면서 두 벌이 될 자리가 됐고, 두 벌이 되면 같은 종목의 같은
 * 현재가가 레일과 헤더에서 원 단위로 어긋난다 — 그 둘은 이제 <b>같은 뷰포트에 나란히 선다.</b>
 *
 * <p><b>`useFx()`를 부르지 않고 `fx`를 받는다.</b> 화면이 쓰는 환율은 그 값을 함께 실어 준
 * 응답의 것이어야 한다(`CompanyDetail.fx`). 여기서 따로 조회하면 서버가 환산해 준
 * `priceKrw`와 화면이 환산한 값이 서로 다른 고시 시각을 가리킨다.
 *
 * @returns 환율 성공값이 한 번도 없으면 `null` — 화면은 `환율 정보 없음`을 쓴다(001 FR-019).
 */
export function krwOfQuote(
  quote: { price: number; currency: string },
  fx: FxRate | null | undefined,
): number | null {
  // 국내 종목은 종목 통화가 곧 원화다. 계약이 `fx: null`을 주는 쪽이기도 하다.
  if (quote.currency === "KRW") return quote.price;
  if (fx === null || fx === undefined) return null;
  return quote.price * fx.rate;
}
