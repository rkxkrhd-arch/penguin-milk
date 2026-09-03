"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useEffect, useState } from "react";
import { makeQueryClient } from "@/lib/queryClient";
import { useSessionSync } from "@/lib/auth";
import { initGlobeEngine } from "@/lib/globe/engine";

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
   * **22개 화면 전부에 배경 지구본이 깔린다** — `layout.tsx`의 `#globe-backdrop`에 붙고,
   * 뉴스 페이지가 마운트되면 그 캔버스가 무대로 **옮겨 간다**(재생성이 아니다).
   *
   * effect에 두는 이유는 `document`가 필요해서다. 엔진은 자기 안에서 중복 호출을 막고,
   * 정리하지 않는다 — 화면 전환마다 컨텍스트를 버리면 배경이 깜빡인다.
   */
  useEffect(() => {
    initGlobeEngine();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* 다른 탭의 로그아웃·탈퇴를 따라간다(T074) — QueryClientProvider 안이어야 한다. */}
      <SessionSync />
      {children}
      {process.env.NODE_ENV !== "production" && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}
