"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/session";

/**
 * 로그인한 사람이 도착할 곳은 **앱 안**이다 (`screens.md §3` — 로그인·로그아웃 후 도착지 ·
 * 010 FR-013). `RequireAuth`가 되돌려 보내는 곳과 같은 값이어야 한다.
 */
const ENTRY = "/news";

/**
 * 랜딩(S12)에 온 로그인 사용자를 뉴스 화면으로 보낸다 (2026-09-14 오너 요청).
 *
 * <p><b>랜딩은 앱으로 들어가는 문이다</b>(010 FR-016). 이미 들어온 사람에게 그 문은 볼 것이
 * 없다 — 여섯 칸 전부가 *"이 서비스가 무엇인가"*를 말하고, 마지막 칸의 CTA가 데려가는
 * `/news`는 그 사람이 방금 떠나온 곳이다. 그래서 머물게 두지 않고 앱 안으로 보낸다.
 *
 * <p><b>`replace`다.</b> `push`로 쌓으면 뒤로 가기가 랜딩으로 돌아오고 그 자리에서 다시
 * 밀려나 뒤로 가기가 동작하지 않는 것처럼 보인다. `RequireAuth`가 같은 이유로 같은 것을 쓴다.
 *
 * <p><b>`isLoading`을 함께 보지 않는다</b> — `RequireAuth`와 갈리는 자리다. 저쪽은 "막힌
 * 사람"을 찾느라 조건을 뒤집어야 해서(`!isLoading && !authenticated`) 답이 오기 전의 상태가
 * 막힌 것으로 읽힌다. 이쪽 조건은 뒤집히지 않았고 `useAuth()`는 답이 오기 전까지
 * `authenticated: false`를 주므로, 로딩 여부를 더해도 판정이 달라지지 않는다. 안 쓰는 가드를
 * 두면 <b>그것이 무언가를 지키는 것처럼 보이고</b> 그 자리에 붙는 테스트가 가짜 초록불이 된다.
 *
 * <p><b>나가는 길은 막히지 않는다.</b> 로그아웃과 탈퇴는 `router.replace("/")`로 이 화면에
 * 데려오는데(`AccountMenu`·`WithdrawDialog`), 그때는 `endSession()`이 인증 캐시를 이미
 * 비로그인으로 바꿔 놓은 뒤라 되돌려 보내지지 않는다(`lib/auth`). 서버 왕복을 기다리는
 * 구조였다면 로그아웃한 사람이 랜딩을 보기 전에 `/news`로 튕겨 나갔을 것이다.
 *
 * <p><b>조회를 새로 늘리지 않는다.</b> `/api/auth/me`는 전역에 붙은 `TutorialOverlay`가 이미
 * 부르고 있고, 같은 쿼리 키라 캐시를 함께 쓴다(`AGENTS.md §4`).
 *
 * <p>닉네임을 아직 정하지 않은 사람도 함께 보낸다. 구글 인증은 끝난 사람이고 `/news`는
 * 로그인 없이도 열리는 화면이라(005 US4) 막다른 길이 되지 않는다 — 확정을 요구하는 화면은
 * 그때 `RequireAuth`가 닉네임 단계로 돌린다(001 FR-003).
 */
export function SignedInRedirect() {
  const router = useRouter();
  const { authenticated } = useAuth();

  useEffect(() => {
    if (authenticated) router.replace(ENTRY);
  }, [authenticated, router]);

  return null;
}
