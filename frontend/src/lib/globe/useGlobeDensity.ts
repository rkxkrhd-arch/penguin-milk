"use client";

import { useEffect } from "react";
import { useGlobeStore, type GlobeDensity } from "./store";

/**
 * 이 화면의 배경 지구본 진하기를 선언한다 (FR-028 · `screens.md §3`).
 *
 * ```tsx
 * useGlobeDensity("dense"); // S5 종목 상세, S7 다이얼로그
 * ```
 *
 * **정보 밀도가 높은 화면은 `dense`(10%)를 부른다** — 차트와 지표가 빽빽한 화면에서
 * 16%는 1급 숫자의 배경 대비를 해친다(`screens.md §1 ⑥`).
 *
 * ⚠️ **아직 부르는 화면이 없다.** S5(002 `/stocks/[companyId]`)와 S7(003 주문 다이얼로그)이
 * 대상인데 둘 다 다른 스펙 소유라 005가 그 파일을 고치지 않았다 — 담당자가 한 줄 넣으면 된다.
 * 005는 장치만 제공한다.
 */
export function useGlobeDensity(density: GlobeDensity): void {
  const setDensity = useGlobeStore((s) => s.setDensity);

  useEffect(() => {
    setDensity(density);
    // 떠날 때 반드시 되돌린다 — 안 되돌리면 종목 상세를 한 번 본 뒤로
    // 모든 화면의 배경이 흐린 채로 남는다.
    return () => setDensity("normal");
  }, [density, setDensity]);
}
