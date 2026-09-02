"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/api/client";

/**
 * 세션이 끝났음을 다른 탭에 알리는 `storage` 키 (T074, US5-1).
 *
 * <p>`localStorage`를 **통신 수단으로만** 쓴다 — 값은 의미가 없고 `storage` 이벤트가 다른
 * 탭에서 발생하는 것이 목적이다. 그 이벤트는 <b>쓴 탭에는 오지 않고 다른 탭에만</b> 오므로
 * 자기 자신을 다시 갱신하는 일이 없다.
 */
const SESSION_CHANGED_KEY = "penguin:session-changed";

/** 다른 탭에 "세션 상태가 바뀌었다"를 알린다. */
function broadcastSessionChange(): void {
  try {
    window.localStorage.setItem(SESSION_CHANGED_KEY, String(Date.now()));
  } catch {
    // 저장이 막힌 브라우저 — 이 탭의 갱신은 정상이고 다른 탭은 다음 조회에서 따라온다.
  }
}

/**
 * 세션이 끝나면 캐시를 통째로 버린다.
 *
 * <p><b>`qk.auth`만 무효화하면 안 된다.</b> 지갑·주문·랭킹의 `me`·포트폴리오가 그대로 남아,
 * 로그아웃했는데 헤더 아래에 내 총자산이 한 프레임 더 보이거나 다음 사람이 같은 브라우저에서
 * 남의 잔고를 본다. 세션이 바뀌면 그 세션으로 받은 것은 전부 남의 것이다.
 */
function clearSessionScopedCache(queryClient: ReturnType<typeof useQueryClient>): void {
  queryClient.clear();
}

/**
 * 로그아웃 (FR-008).
 *
 * <p>이 세션만 끝난다 — 다른 기기 세션은 유지된다(001 Assumptions). 그래서 다른 <b>탭</b>은
 * 같은 세션이므로 함께 갱신해야 하고, 그것을 `storage` 이벤트가 한다.
 */
export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post<void>("/api/auth/logout"),
    onSuccess: () => {
      clearSessionScopedCache(queryClient);
      broadcastSessionChange();
    },
  });
}

/**
 * 회원 탈퇴 (FR-009).
 *
 * <p>서버가 계정·지갑·포지션·주문·랭킹 엔트리·스냅샷과 <b>나를 등록한</b> 라이벌 관계까지
 * 함께 지운다(004 `WithdrawalService`). 화면이 하는 일은 되돌릴 수 없음을 확인받는 것뿐이다.
 */
export function useWithdraw() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.delete<void>("/api/users/me"),
    onSuccess: () => {
      clearSessionScopedCache(queryClient);
      broadcastSessionChange();
    },
  });
}

/**
 * 다른 탭의 로그아웃·탈퇴를 따라간다 (T074 "탭 간 상태 동기").
 *
 * <p>한 탭에서 로그아웃했는데 옆 탭이 그대로면, 거기서 매수를 눌러 401을 받고 나서야 알게
 * 된다. 그 사이 옆 탭은 남의 총자산을 보여 주고 있다.
 *
 * <p>`layout.tsx`가 한 번 마운트한다 — 화면마다 걸면 구독이 여러 개가 되고 같은 이벤트로
 * 캐시를 여러 번 비운다.
 */
export function useSessionSync(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_CHANGED_KEY) return;
      // 다른 탭에서 세션이 바뀌었다. 무엇으로 바뀌었는지는 서버에 다시 묻는다 —
      // 로그아웃인지 탈퇴인지 로그인인지 여기서 추측하지 않는다.
      // `clear()`면 화면에 붙어 있는 쿼리들이 스스로 다시 조회한다.
      queryClient.clear();
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);
}
