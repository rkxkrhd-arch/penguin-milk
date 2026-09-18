"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useEffect, useState } from "react";
import { MockGate } from "@/mocks/MockGate";
import { makeQueryClient } from "@/lib/queryClient";
import { useSessionSync } from "@/lib/auth";
import { initGlobeEngine } from "@/lib/globe/engine";
import { observePaint } from "@/lib/perf";

/** 훅 하나를 위한 컴포넌트 — `useQueryClient`는 Provider **안**에서만 쓸 수 있다. */
function SessionSync() {
  useSessionSync();
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  // useState로 한 번만 만든다. 모듈 최상단에서 만들면 서버에서 요청 간에 공유되어
  // 다른 사용자의 지갑이 캐시에 남는다.
  const [queryClient] = useState(makeQueryClient);

  /*
   * 지구본 엔진을 한 번만 띄운다 (005 T020 · FR-028).
   * **22개 화면 전부에 배경 지구본과 별 배경이 깔린다** — 캔버스 둘이 `layout.tsx`의
   * `#globe-backdrop`에 붙고 **거기를 떠나지 않는다.** 화면에 따라 달라지는 것은 진하기와
   * 조작 가능성뿐이다(005 FR-028).
   *
   * effect에 두는 이유는 `document`가 필요해서다. 엔진은 자기 안에서 중복 호출을 막고,
   * 정리하지 않는다 — 화면 전환마다 컨텍스트를 버리면 배경이 깜빡인다.
   */
  useEffect(() => {
    initGlobeEngine();
    // 별 배경의 전 화면 적용을 유지할지 판정하는 게이트(005 FR-036). `?perf=1`에서만 기록한다.
    observePaint();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* 다른 탭의 로그아웃·탈퇴를 따라간다(T074) — QueryClientProvider 안이어야 한다. */}
      <SessionSync />
      {/*
        API 목업(MSW)을 켠 실행에서만 문이 닫혀 있다 — 워커가 붙은 뒤에 화면이 그려진다.
        끈 실행에서는 `children`을 그대로 통과시키므로 여기 있다는 사실이 보이지 않는다.
      */}
      <MockGate>{children}</MockGate>
      {process.env.NODE_ENV !== "production" && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}
