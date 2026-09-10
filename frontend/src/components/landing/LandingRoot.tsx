"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useGlobeStore } from "@/lib/globe/store";

/**
 * 랜딩이 켜는 표시 셋 — 문서에 둘, 지구본 스토어에 하나 (010 FR-002·006·017).
 *
 * <h2>① `data-reveal-ready` — 숨겨도 되는 환경인가</h2>
 * <p>진입 연출은 `opacity: 0`에서 출발하는데, `IntersectionObserver`가 없거나 자바스크립트가
 * 실행되지 않으면 그 상태가 <b>최종 상태</b>가 되어 내용이 통째로 사라진다. 표시를
 * 클라이언트에서 붙이면, 붙지 않은 환경에서는 아무것도 숨지 않는다(`landing.css`).
 *
 * <p><b>훅마다 폴백을 두지 않기 위한 것이기도 하다.</b> 관찰자가 없을 때 `setShown(true)`를
 * effect 본문에서 부르는 방식은 렌더를 한 번 더 돌리고 lint가 잡는다(`AGENTS.md §8`).
 * 판단을 CSS 한 곳으로 옮기면 훅은 관찰 결과만 다루면 된다.
 *
 * <p><b>깜빡임은 화면에 보이지 않는다.</b> 표시가 붙기 전 한 프레임 동안은 아래쪽 칸이 이미
 * 보이는 상태인데, 그 칸들은 전부 첫 화면 아래에 있다. 첫 화면(히어로)은 관찰자를 쓰지 않고
 * `animate-rise-in`으로 스스로 올라온다(FR-006).
 *
 * <h2>② `data-landing-snap` — 한 칸씩 넘기는 스크롤</h2>
 * <p><b>문서 루트에 붙인다</b>(`document.documentElement`). 스냅은 <b>스크롤 컨테이너</b>가
 * 선언해야 하고 이 서비스의 스크롤 주인은 문서다(001 FR-032). 콘텐츠 영역을 자체 스크롤
 * 상자로 만들어 그 안에서 스냅하는 방법도 있지만, 그러면 스크롤 복원이 어긋나고 모바일
 * 브라우저의 주소창 높이 변화와도 싸워야 한다.
 *
 * <p><b>떠날 때 반드시 지운다.</b> 남기면 랜딩을 한 번 지난 뒤로 <b>앱 화면 전체가 스냅</b>된다 —
 * 종목 상세처럼 세로가 긴 화면에서 스크롤이 칸 단위로 튄다.
 *
 * <p>속성을 DOM에 직접 적는다 — 상태로 두면 그 한 프레임이 리렌더 한 번이 된다.
 *
 * <h2>③ `halo: "thin"` — 지구본 후광을 얇게</h2>
 * <p>랜딩의 하늘은 검정이다(`LandingSky`). 밝은 배경에 녹으라고 잡은 기본 고리(지름의 18%)는
 * 그 위에서 회청색 빛무리가 되어 구가 아니라 발광체로 읽혔다(2026-09-10 오너 요청). 값은
 * `lib/globe/light.ts`의 `HALO`가 갖고, 여기서는 어느 쪽인지만 선언한다.
 *
 * <p><b>여기가 주인이다 — `LandingGlobeStage`가 아니다.</b> 2026-09-11 요청 ㉘부터 그 상자도 여섯 칸
 * 전부를 감싸므로 범위는 같아졌지만, 후광을 이 파일이 갖는 이유는 범위가 아니라 <b>되돌리는
 * 주체</b>다: 무대는 `leaveStage()`가 되돌리고 그 액션은 <b>후광을 건드리지 않는다</b>
 * (`store.ts`). 무대를 잠깐 내리는 변경이 와도 후광이 함께 굵어지지 않아야 한다.
 * <b>되돌리는 겹은 이 하나뿐이다</b> — 남기면 랜딩을 한 번 지난 뒤로 22개 화면의 후광이 얇은
 * 채로 굳는다.
 */
export function LandingRoot({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    ref.current?.setAttribute("data-reveal-ready", "true");
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-landing-snap", "true");
    return () => root.removeAttribute("data-landing-snap");
  }, []);

  const setHalo = useGlobeStore((s) => s.setHalo);
  useEffect(() => {
    setHalo("thin");
    // 떠날 때 반드시 되돌린다 — `leaveStage`는 이 값을 건드리지 않으므로 이 겹이 유일하다.
    return () => setHalo("normal");
  }, [setHalo]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
