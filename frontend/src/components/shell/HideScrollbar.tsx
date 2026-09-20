"use client";

import { useEffect } from "react";

/**
 * 살아 있는 동안 **문서 스크롤 막대를 감춘다** — 스크롤 자체는 그대로 되고 자리만 사라진다.
 *
 * ### 감추는 곳은 스펙이 정한다
 *
 * `screens.md §9`가 *"예외를 늘리지 않는다 — 막대를 없애면 **아래에 더 있다**는 신호도 함께
 * 사라지므로, 내용이 잘려 보이는 다른 장치가 있는 자리에만 쓴다"*고 못 박았다. 지금 쓰는 곳은
 * 랜딩(S12)과 주식 화면(S5·S6) 둘이다. **새 자리에 붙이기 전에 그 절을 먼저 고친다.**
 *
 * ### 두 벌로 짜지 않는다
 *
 * 랜딩이 이 이펙트를 직접 들고 있었다. 주식 화면이 같은 것을 필요로 하면서 **두 곳이 각자
 * `documentElement`를 만지게 될 자리**가 됐다 — 한쪽만 고치면 표시를 켜는 쪽과 지우는 쪽이
 * 갈린다(이 레포가 애니메이션 유틸 두 벌로 겪은 것과 같은 계열이다). 소유자를 여기 하나로 둔다.
 *
 * ### 어떻게 감추나
 *
 * `scrollbar-width`(Firefox)는 인라인 스타일로 준다. WebKit 계열(Chrome·Safari·최신 Edge)은
 * 가상 요소라 인라인으로 못 주므로 `data-hide-scrollbar`를 붙이고 `globals.css`가
 * `::-webkit-scrollbar`를 없앤다. **`-ms-overflow-style`(레거시 Edge·IE)은 넣지 않는다** —
 * 둘 다 지원이 끝난 브라우저이고, jsdom도 이 속성을 모른다(`setProperty`가 조용히 무시한다).
 * 테스트로 확인할 수 없는 값을 남겨 두지 않는다.
 *
 * ⚠️ **마운트하는 순간부터 감춘다.** 나중에 감추면 그때까지 막대가 차지하던 자리가 사라지면서
 * **콘텐츠 폭이 한 번 넓어지는 것이 보인다**(2026-09-10 랜딩에서 15px 실측 — 사이드바가
 * 있다가 사라지는 것으로 읽혔다).
 *
 * ⚠️ **자바스크립트가 오기 전에는 감춰지지 않는다.** 서버가 내려준 HTML에는 이 표시가 없어
 * 하이드레이션 전까지 브라우저 기본 막대가 잠깐 보일 수 있다(개발 서버에서 700~800ms).
 * 없애려면 `<head>`의 동기 스크립트가 필요한데 루트 레이아웃을 22개 화면과 함께 건드린다.
 */
export function useHideScrollbar(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("scrollbar-width", "none");
    root.setAttribute("data-hide-scrollbar", "true");
    return () => {
      root.style.removeProperty("scrollbar-width");
      root.removeAttribute("data-hide-scrollbar");
    };
  }, []);
}

/**
 * 훅을 부를 자리가 마땅치 않은 화면이 쓰는 모양. 그리는 것은 없다.
 *
 * <p><b>둘의 수명이 다르다.</b> 훅은 <b>부르는 컴포넌트가 마운트된 동안</b>이고, 이 컴포넌트는
 * <b>이것이 그려지는 동안</b>이다. 랜딩 가림막이 훅 쪽인 이유가 그것이다 — 지구본이 이미
 * 준비돼 있으면 가림막은 아무것도 그리지 않지만(`return null`) 막대는 계속 감춰져 있어야 한다.
 * 컴포넌트로 바꿨더니 그 경우에 감추기가 사라져 테스트 셋이 걸렸다(2026-09-16).
 */
export function HideScrollbar() {
  useHideScrollbar();
  return null;
}
