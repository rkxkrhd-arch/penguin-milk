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
  const { authenticated, nicknameConfirmed } = useAuth();

  const run = useCallback(
    (action: () => void) => {
      if (nicknameConfirmed) {
        action();
        return;
      }
      /*
       * `action` — 방금 누른 것이 로그인을 요구한다. 앞서 닫아 뒀더라도 다시 연다.
       *
       * **구글 인증만 마친 사람에게 `로그인이 필요해요`를 띄우지 않는다**(S15P21E103-237).
       * 판정은 위 그대로 `nicknameConfirmed` 하나다. 틀렸던 것은 막은 뒤에 보여 주는 말이다:
       * 남은 단계를 구별할 값이 없어서 이미 로그인한 사람에게도 `구글로 로그인`이 나왔고,
       * 그 버튼은 인증을 다시 돌려 제자리로 데려왔다.
       *
       * 남은 단계를 실어 보내고 무엇을 보여 줄지는 `LoginDialog`가 정한다.
       * **여기서 직접 화면을 옮기지 않는다** — 이 훅은 종목 상세·주문 바·라이벌 버튼이 함께
       * 쓰는데, 라우터를 들이면 그 화면들이 전부 라우터를 갖춰야 부를 수 있는 훅이 된다.
       */
      const detail: AuthRequiredDetail = { reason: "action", needsNickname: authenticated };
      window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail }));
    },
    [authenticated, nicknameConfirmed],
  );

  return { loggedIn: nicknameConfirmed, run };
}
