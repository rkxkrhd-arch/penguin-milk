"use client";

import { useEffect } from "react";
import { useGlobeStore } from "@/lib/globe/store";
import { LANDING_PAGES } from "./landingPages";

/**
 * 첫 칸에 있는 동안 지구본을 아래로 내린다 (010 FR-003a).
 *
 * <p><b>아무것도 그리지 않는다.</b> 훅 하나를 위한 컴포넌트다 — `providers.tsx`의
 * `SessionSync`와 같은 형태다. 히어로를 서버 컴포넌트로 남기면서 그 칸의 가시성만 클라이언트로
 * 내리는 방법이 이것이다(`AGENTS.md §8`).
 *
 * <p><b>관찰 대상을 id로 찾는다.</b> 히어로가 서버 컴포넌트라 ref를 건네받을 자리가 없고,
 * 목록(`LANDING_PAGES`)이 id의 단일 출처이므로 그 첫 항목을 쓴다 — 문자열을 다시 적으면
 * 칸 이름을 바꿀 때 한쪽만 고쳐진다(`LandingIndicator`가 같은 방식이다).
 *
 * <p><b>떠날 때 반드시 되돌린다.</b> 남기면 랜딩을 지난 뒤로 모든 화면의 지구본이 아래에
 * 잠긴 채로 남는다. `leaveStage`도 같은 값을 비우므로 두 겹이다.
 *
 * <p>가라앉는 것 자체는 엔진이 매 프레임 목표로 다가가며 만든다(`engine.ts`의 `step`) —
 * 여기서는 목표만 켜고 끈다.
 */
export function HeroGlobeSink() {
  const setGlobeSunken = useGlobeStore((s) => s.setGlobeSunken);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const el = document.getElementById(LANDING_PAGES[0].id);
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setGlobeSunken(entry.isIntersecting);
      },
      // 절반을 넘게 보일 때만 가라앉는다 — 칸의 경계에서 지구본이 오르내리며 떨리지 않는다.
      { threshold: 0.5 },
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      setGlobeSunken(false);
    };
  }, [setGlobeSunken]);

  return null;
}
