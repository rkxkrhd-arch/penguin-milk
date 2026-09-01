import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";

/**
 * 재시도 정책은 서버가 정한다 — 계약의 `Error.retryable`(FR-028 ④)을 그대로 따른다.
 * 401·403·404를 세 번 더 두드려 봐야 같은 답이 오고, 그동안 화면만 늦어진다.
 */
function retry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && !error.retryable) return false;
  return failureCount < 2;
}

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry,
        // 돈이 걸린 화면이라 기본을 "항상 신선"으로 둔다. 서버가 캐시하는 값(환율 등)만
        // 훅에서 staleTime을 따로 올린다 — 반대로 하면 어딘가는 낡은 숫자를 보여준다.
        staleTime: 0,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: { retry: false },
    },
  });
}
