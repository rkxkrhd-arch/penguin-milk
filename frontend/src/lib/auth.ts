"use client";

import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "@/api/client";
import { qk } from "./queryKeys";
import type { AuthStatus } from "./session";
import { clearSawWatch } from "./useSawWatch";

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

/** 로그아웃·탈퇴 직후의 인증 상태. 서버에 다시 묻지 않아도 아는 답이다. */
const SIGNED_OUT: AuthStatus = { authenticated: false, nicknameConfirmed: false, user: null };

/**
 * 세션에 딸린 것은 남기지 않되, **인증 쿼리는 제거하지 않는다**.
 *
 * <p>⚠️ <b>`queryClient.clear()`를 쓰면 안 된다.</b> 캐시에서 쿼리 객체를 지우면 화면에 붙어
 * 있던 관찰자가 <b>지워진 그 객체를 계속 가리킨 채 고아가 된다</b>. 마지막 데이터를 그대로
 * 들고 있고, 캐시에 쿼리가 없으니 재조회를 걸 대상도 없다. 실제로 로그아웃한 뒤에도 레일에
 * 닉네임 아바타가 남고 `GET /api/auth/me`가 <b>한 번도 다시 나가지 않았다</b> — 창을 벗어났다
 * 돌아와야(`refetchOnWindowFocus`) 화면이 고쳐졌다. 제거한 뒤에 `invalidateQueries()`를
 * 덧붙여도 소용이 없다. 무효화는 캐시에 남아 있는 쿼리만 훑는데 그 쿼리는 이미 없다.
 *
 * <p>그래서 인증만은 <b>제자리에서 고친다.</b> 서버가 로그아웃을 확인해 주었으므로 답을 이미
 * 알고 있고, 살아 있는 쿼리에 값을 넣으면 관찰자가 즉시 따라온다. 왕복도 늘지 않는다.
 *
 * <p><b>나머지는 지운다</b> — 지갑·주문·랭킹의 `me`·포트폴리오가 남으면 다음 사람이 같은
 * 브라우저에서 남의 잔고를 본다. 이쪽은 고아가 되어도 문제가 없다. 인증이 바뀌면 그것을 읽는
 * 컴포넌트가 다시 렌더되고, 그때 관찰자가 새 쿼리를 만들면서 옛 데이터가 사라진다.
 *
 * <p>환율은 남긴다. 세션에 딸린 값이 아니라 누가 보든 같은 값이고, 지우면 레일의 관찰자만
 * 고아로 만든다.
 */
function endSession(queryClient: QueryClient): void {
  queryClient.setQueryData(qk.auth, SIGNED_OUT);
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== qk.auth[0] && query.queryKey[0] !== qk.fx[0],
  });
  // 확인 판정은 캐시가 아니라 `sessionStorage`에 있다(003 FR-029) — 같은 이유로 함께 지운다.
  // 남겨 두면 다음 사람의 주문에 앞사람이 본 차트와 기사가 실린다.
  clearSawWatch();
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
      endSession(queryClient);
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
      endSession(queryClient);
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

      /*
       * 다른 탭에서 세션이 바뀌었다. **무엇으로 바뀌었는지는 여기서 추측하지 않는다** —
       * 로그아웃일 수도 탈퇴일 수도 로그인일 수도 있다. 그래서 `endSession()`과 달리 답을
       * 넣지 않고 서버에 다시 묻는다.
       *
       * 세션에 딸린 것을 먼저 지우고, 인증만 무효화해 재조회를 건다. 순서가 중요하다 —
       * 인증을 함께 지우면 관찰자가 고아가 되어 무효화가 닿지 않는다(`endSession()` 주석).
       *
       * 지갑을 여기서 다시 부르지 않는 것도 의도다. 방금 로그아웃한 세션으로 부르면 401이
       * 나고, `api/client.ts`가 그 401에 `auth:required`를 쏘아 **아무것도 누르지 않은
       * 사용자에게 로그인 다이얼로그가 뜬다**(FR-007은 "필요할 때"라고 한다). 인증 답이
       * 도착하면 지갑을 읽는 컴포넌트가 다시 렌더되고, 그때 `enabled`가 스스로 정해진다.
       */
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== qk.auth[0] && query.queryKey[0] !== qk.fx[0],
      });
      queryClient.invalidateQueries({ queryKey: qk.auth });
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);
}
