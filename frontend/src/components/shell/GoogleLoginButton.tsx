"use client";

import { buttonClass } from "@/components/ui/Button";
import { useLoginHref } from "@/lib/loginHref";

/**
 * 로그인 버튼 문구 (`screens.md S11`).
 *
 * 유도하는 자리가 둘이 되어(뉴스 첫 화면 카드 · 랭킹 화면 안내) 한 곳으로 모았다 —
 * 두 벌이 되면 한쪽만 고쳐지고, 같은 버튼이 화면마다 다른 말을 한다.
 */
export const GOOGLE_LOGIN_LABEL = "Google로 계속하기";

/**
 * 구글 로그인으로 나가는 버튼 (001 FR-007).
 *
 * <p><b>`<a>`다.</b> 구글로 나가는 하드 내비게이션이라 클라이언트 라우팅이 아니고, 버튼처럼
 * 보이는 링크에 `<button>`을 씌우면 새 탭으로 열기·주소 복사가 사라진다. 그래서 `Button`
 * 컴포넌트가 아니라 `buttonClass()`만 가져다 쓴다(`components/ui/Button.tsx` 주석).
 *
 * <p>주소는 `useLoginHref()`가 만든다 — 로그인이 끝나면 `returnTo`가 지금 보던 자리로
 * 돌려보낸다. 유도하는 자리마다 주소를 조립하면 한쪽이 쿼리를 빠뜨린다(`lib/loginHref.ts`).
 */
export function GoogleLoginButton() {
  const loginHref = useLoginHref();

  return (
    <a href={loginHref} className={buttonClass({ size: "sm", shape: "pill" })}>
      {GOOGLE_LOGIN_LABEL}
    </a>
  );
}
