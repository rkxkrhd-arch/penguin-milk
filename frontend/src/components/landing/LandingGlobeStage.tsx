"use client";

import type { ReactNode } from "react";
import { useGlobeStage } from "@/lib/globe/useGlobeStage";
import { useOnScreen } from "./useReveal";

/**
 * 감싼 영역이 화면에 있는 동안 배경 지구본을 무대로 올린다 (010 FR-003).
 *
 * <p><b>절마다 따로 판단하지 않는다.</b> 히어로와 국가 절이 각자 무대를 켜면 둘 사이를
 * 지나가는 동안 배경이 한 번 흐려졌다 다시 진해진다. 둘을 한 상자로 묶어 관찰하면 전환이
 * <b>두 번째 절과 세 번째 절 사이에서 한 번만</b> 일어난다.
 *
 * <p><b>조작판(`components/news/GlobeStage`)은 얹지 않는다</b>(010 FR-005). 그 판은 뷰포트를
 * 덮고 `touch-action: none`을 걸어야 드래그를 받는데, 스크롤로 읽는 화면에 두면 좁은 폭에서
 * 지구본 위를 문질러도 화면이 스크롤되지 않는다. 그래서 랜딩의 지구본은 조작 대상이 아니고,
 * `placement`가 정하는 것은 흐림과 불투명도뿐이다(`lib/globe/store.ts`).
 *
 * <p>서버 컴포넌트인 자식을 그대로 통과시킨다 — 관찰자를 다는 껍데기만 클라이언트다
 * (`AGENTS.md §8` — 클라이언트 경계는 필요한 데까지만 내린다).
 */
export function LandingGlobeStage({ children }: { children: ReactNode }) {
  /*
   * `initial`이 참인 것이 중요하다. 이 상자는 랜딩의 첫 화면이므로 관찰 결과가 오기 전에도
   * 화면에 있는 것이 확실한데, 거짓으로 두면 첫 프레임에 지구본이 배경(16%)으로 그려졌다가
   * 다음 프레임에 무대(100%)로 올라가면서 한 번 밝아지는 것이 보인다.
   */
  const { ref, onScreen } = useOnScreen<HTMLDivElement>({ threshold: 0.15, initial: true });

  useGlobeStage(onScreen);

  return (
    <div ref={ref} className="flex flex-col">
      {children}
    </div>
  );
}
