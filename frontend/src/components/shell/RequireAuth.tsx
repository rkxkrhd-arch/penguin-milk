"use client";

import { useRouter } from "next/navigation";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { AUTH_REQUIRED_EVENT, type AuthRequiredDetail } from "@/api/client";
import { useAuth } from "@/lib/session";

/** 백엔드 `OAuth2SuccessHandler.NICKNAME_PATH`와 같은 값이어야 한다. */
const NICKNAME_PATH = "/onboarding/nickname";

/**
 * 보호 라우트 래퍼 (T067, FR-003·007 · AU-06 Edge Case "URL 직접 진입").
 *
 * <p><b>세 화면이 같은 가드를 각자 갖고 있었다.</b> `/ranking`·`/portfolio/[userId]`가 손으로
 * 짠 가드를 두고 "001 `RequireAuth`가 오면 교체한다"는 주석을 달아 뒀고, `/wallet`은 가드가
 * 아예 없어서 비로그인 방문자에게 401만 났다. 셋을 여기 하나로 모았다.
 *
 * <p><b>지금 쓰는 곳은 `/wallet`과 `/portfolio/[userId]` 둘이다.</b> `/ranking`은 2026-09-08에
 * 이 가드를 뗐다 — 순위표는 로그인 없이도 보이고(004 FR-005 개정), 로그인이 가르는 것은
 * 그 표에 자기 행으로 서는 것이다. 포트폴리오는 남의 성적표를 들여다보는 화면이라 그대로 남는다.
 *
 * <p><b>비로그인이면 뉴스 페이지로 보내고 그 위에 다이얼로그를 띄운다.</b> 보호 라우트에
 * 빈 화면을 두고 다이얼로그만 올리면 닫았을 때 아무것도 없는 화면이 남는다 — 로그인하지
 * 않기로 한 사람에게 그건 막다른 길이다. 뉴스는 로그인 없이 볼 수 있는 화면이라(005 US4)
 * 닫아도 할 일이 남는다.
 *
 * <p>가려던 곳은 이벤트에 실어 보낸다. 로그인이 끝나면 `returnTo`가 그 자리로 돌려보내므로
 * 사용자가 URL을 다시 입력할 필요가 없다.
 *
 * <p><b>닉네임 미확정은 다이얼로그가 아니라 이동이다</b>(FR-003). 구글 인증은 끝났고 남은 것이
 * 닉네임 하나라, 로그인을 다시 권하면 이미 지난 단계를 되풀이하게 된다.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <RequireAuthInner>{children}</RequireAuthInner>
    </Suspense>
  );
}

function RequireAuthInner({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { authenticated, nicknameConfirmed, isLoading } = useAuth();

  const here = search ? `${pathname}?${search}` : pathname;
  // 판정은 인증 상태를 알고 난 뒤에만 한다 — 로딩 중에 튕기면 새로고침마다 홈으로 간다.
  const blocked = !isLoading && !authenticated;
  const needsNickname = !isLoading && authenticated && !nicknameConfirmed;

  useEffect(() => {
    if (blocked) {
      // `action` — 사용자가 보호 라우트를 열려고 했다. 앞서 다이얼로그를 닫아 뒀더라도 연다.
      const detail: AuthRequiredDetail = { reason: "action", returnTo: here };
      window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT, { detail }));
      // 되돌리는 곳은 **앱 안(`/news`)이다**(010 FR-013). `/`는 서비스 소개 화면이라 로그인
      // 다이얼로그가 그 위에 떠도 뒤에 보이는 것이 앱이 아니고, 다이얼로그를 닫은 사람이
      // 하던 일로 돌아갈 길이 없다.
      router.replace("/news");
    }
  }, [blocked, here, router]);

  useEffect(() => {
    if (needsNickname) {
      router.replace(`${NICKNAME_PATH}?returnTo=${encodeURIComponent(here)}`);
    }
  }, [needsNickname, here, router]);

  // 보호 대상을 한 프레임도 그리지 않는다 — 그려 놓고 지우면 남의 자산이 깜빡였다 사라진다.
  if (isLoading || blocked || needsNickname) return null;

  return <>{children}</>;
}
