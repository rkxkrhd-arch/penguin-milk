"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useEffect, useState } from "react";
import { makeQueryClient } from "@/lib/queryClient";
import { useSessionSync } from "@/lib/auth";
import { initGlobeEngine } from "@/lib/globe/engine";
import { MockGate } from "@/mocks/MockGate";
import { observePaint } from "@/lib/perf";

/** 훅 하나를 위한 컴포넌트 — `useQueryClient`는 Provider **안**에서만 쓸 수 있다. */
function SessionSync() {
  useSessionSync();
  return null;
}

/**
 * 지구본 엔진과 페인트 계측을 한 번 띄운다 (005 T020 · FR-028).
 *
 * <p><b>22개 화면 전부에 배경 지구본이 깔린다</b> — 캔버스가 `ShellFrame`의 `#globe-backdrop`에
 * 붙고 <b>거기를 떠나지 않는다.</b> 화면에 따라 달라지는 것은 진하기와 조작 가능성뿐이다.
 *
 * <p>effect에 두는 이유는 `document`가 필요해서다. 엔진은 자기 안에서 중복 호출을 막고,
 * 정리하지 않는다 — 화면 전환마다 컨텍스트를 버리면 배경이 깜빡인다.
 *
 * <p>⚠️ <b>`Providers`가 아니라 컴포넌트로 뺀 이유는 {@link MockGate} 때문이다.</b> 목을 켜면
 * 가림막이 워커가 뜰 때까지 트리를 그리지 않는데, 엔진 초기화가 `Providers`의 effect에 있으면
 * 그때 <b>`#globe-backdrop`이 아직 DOM에 없다.</b> `attach()`가 슬롯을 못 찾고 조용히 돌아가
 * 배경이 빈 채로 남는다. 가림막 <b>안</b>에 두면 슬롯과 같은 커밋에 올라온다.
 *
 * <p><b>children 뒤에 둔다.</b> 형제의 effect는 렌더 순서대로 도므로, 이 자리가 엔진 초기화를
 * 화면들의 effect <b>뒤</b>로 보낸다 — `Providers`의 effect였을 때와 같은 순서다.
 */
function EngineBoot() {
  useEffect(() => {
    initGlobeEngine();
    // 별 배경의 전 화면 적용을 유지할지 판정하는 게이트(005 FR-036). `?perf=1`에서만 기록한다.
    observePaint();
  }, []);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  // useState로 한 번만 만든다. 모듈 최상단에서 만들면 서버에서 요청 간에 공유되어
  // 다른 사용자의 지갑이 캐시에 남는다.
  const [queryClient] = useState(makeQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      {/* 다른 탭의 로그아웃·탈퇴를 따라간다(T074) — QueryClientProvider 안이어야 한다. */}
      <SessionSync />
      {/*
        API 목업(MSW)을 켠 실행에서만 문이 닫혀 있다 — 워커가 붙은 뒤에 화면이 그려진다.
        끈 실행에서는 `children`을 그대로 통과시키므로 여기 있다는 사실이 보이지 않는다.

        ⚠️ **지구본 엔진이 이 안에 있어야 한다**(`EngineBoot`). 밖에 두면 목업을 켠 실행에서
        엔진이 뜰 때 `#globe-backdrop`이 아직 DOM에 없어 배경이 빈 채로 남는다.
      */}
      <MockGate>
        {children}
        <EngineBoot />
      </MockGate>
      {process.env.NODE_ENV !== "production" && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}
