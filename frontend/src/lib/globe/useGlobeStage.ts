"use client";

import { useEffect } from "react";
import { useGlobeStore } from "./store";

/**
 * 이 영역이 화면에 있는 동안 지구본을 무대로 올린다 (010 FR-003 · `screens.md §3`).
 *
 * ```tsx
 * useGlobeStage(heroOnScreen); // 랜딩 히어로와 국가 절
 * ```
 *
 * `useGlobeDensity`와 같은 형태다 — 화면이 배경의 상태를 **선언하고** 떠날 때 되돌린다.
 * 무대는 흐림을 걷고 불투명도를 100%로 올리는 것뿐이고(`engine.ts`의 `attach()`),
 * **조작 가능성은 여기에 없다.** 드래그와 클릭은 `components/news/GlobeStage`가 얹는 투명한
 * 판이 받으며, 랜딩은 그 판을 얹지 않는다(010 FR-005).
 *
 * ⚠️ **뉴스 화면은 이 훅을 쓰지 않는다.** 그 화면에서는 조작 판(`GlobeStage`)이 마운트되며
 * 스스로 `enterStage`·`leaveStage`를 부른다. 두 곳에서 같은 일을 하게 되면 어느 쪽이 배경으로
 * 되돌리는지가 호출 순서에 달리게 된다.
 */
export function useGlobeStage(active: boolean): void {
  const enterStage = useGlobeStore((s) => s.enterStage);
  const leaveStage = useGlobeStore((s) => s.leaveStage);

  useEffect(() => {
    if (!active) return;
    enterStage();
    // 떠날 때 반드시 되돌린다 — 안 되돌리면 랜딩을 한 번 지난 뒤로 모든 화면의 배경이
    // 흐림 없이 100%로 남는다(`leaveStage`가 비추던 나라도 함께 비운다).
    return () => leaveStage();
  }, [active, enterStage, leaveStage]);
}
