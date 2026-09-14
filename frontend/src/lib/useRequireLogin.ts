"use client";

import { useCallback } from "react";
import { AUTH_REQUIRED_EVENT, type AuthRequiredDetail } from "@/api/client";
import { useAuth } from "./session";

/**
 * "로그인이 필요한 동작"을 감싸는 훅 (T068, FR-007 · AU-06).
 *
 * <p>002 종목 상세의 매수, 003 주문 패널, 004 `+ 라이벌`처럼 **누르는 순간에** 로그인이
 * 필요해지는 자리가 쓴다. 화면 진입을 막는 것은 `RequireAuth`이고, 이쪽은 진입은 자유롭게
 * 두고 **동작만** 막는다 — "로그인 없이 체험"이 그 차이로 만들어진다(AU-06).
 *
 * <p><b>각 화면이 이벤트를 직접 쏘지 않게 하려고 만들었다.</b> 이벤트 이름과 "로그인했나"
 * 판정이 화면마다 흩어지면, 어느 화면은 `authenticated`만 보고 어느 화면은 닉네임까지 본다.
 * 판정은 하나여야 한다 — <b>닉네임까지 확정된 사람만</b> 통과다. 구글 인증만 마친 사람은
 * 보호 API에서 403 `NICKNAME_REQUIRED`를 받으므로, 그 사람을 통과시키면 결국 실패한다.
 *
 * @returns `run(action)` — 로그인돼 있으면 `action()`을 부르고, 아니면 로그인 다이얼로그를
 *          띄우고 `action`은 부르지 않는다. 그 판정을 화면이 다시 하지 않게 `loggedIn`도 준다.
 *
 * @example
 * const { run } = useRequireLogin();
 * <button onClick={() => run(() => mutate({ userId }))}>+ 라이벌</button>
 */
export function useRequireLogin() {
  const { nicknameConfirmed } = useAuth();

  const run = useCallback(
    (action: () => void) => {
      if (nicknameConfirmed) {
        action();
        return;
      }
      // `action` — 방금 누른 것이 로그인을 요구한다. 앞서 닫아 뒀더라도 다시 연다.
      const detail: AuthRequiredDetail = { reason: "action" };
      window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail }));
    },
    [nicknameConfirmed],
  );

  return { loggedIn: nicknameConfirmed, run };
}
