"use client";

import { buttonClass } from "@/components/ui/Button";
import { GoogleMark } from "@/components/ui/GoogleMark";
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
 *
 * <h2>2026-09-18 — 랜딩과 같은 모습으로 맞췄다 (오너 요청)</h2>
 *
 * <p><b>색과 마크를 랜딩의 `Google로 시작하기`에서 가져왔다.</b> 그전까지 이 버튼은 `primary`
 * (시안 채움)에 글자만 있었고, 랜딩만 흰 면에 G 마크를 달고 있었다. 같은 서비스에서 <b>같은
 * 곳으로 나가는 버튼이 화면마다 다른 것처럼 보였다.</b> 소셜 로그인 버튼이 하는 일은 제공자를
 * 알아보게 하는 것이므로, 알아보게 하는 쪽으로 모은다.
 *
 * <p><b>치수는 맞추지 않는다</b>(오너가 범위에서 뺐다). 랜딩은 화면에 버튼이 둘뿐인 자리라
 * `xl`이고, 이쪽은 카드 안의 행동 유도라 `sm`이다. 같은 크기로 만들면 좁은 카드에서 알약
 * 하나가 카드를 가득 채운다.
 *
 * <p>⚠️ <b>그래서 마크도 한 단 작다</b>(`size-4`). 버튼 높이는 글자 상자가 정하는데, `sm`의
 * `text-xs`는 줄 상자가 16px이라 랜딩과 같은 `size-5`(20px)를 달면 <b>마크가 높이를 가져가</b>
 * 버튼이 4px 자란다. 이 카드는 우측 열에서 다른 카드들과 리듬을 맞춰 서 있다.
 *
 * <p><b>이름은 글자 하나가 갖는다.</b> 마크는 `aria-hidden`이라 접근 가능한 이름은 그대로
 * `GOOGLE_LOGIN_LABEL`이다 — 마크에 이름을 주면 "Google Google로 계속하기"로 읽힌다
 * (`AGENTS.md §6`).
 */
export function GoogleLoginButton() {
  const loginHref = useLoginHref();

  return (
    <a href={loginHref} className={buttonClass({ variant: "google", size: "sm", shape: "pill" })}>
      <GoogleMark className="size-4" />
      {GOOGLE_LOGIN_LABEL}
    </a>
  );
}
