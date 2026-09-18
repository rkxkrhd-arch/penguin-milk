"use client";

import { useEffect, useState, type ReactNode } from "react";

/**
 * 목업을 켜는 문 — 워커가 붙기 전에는 <b>아무것도 그리지 않는다</b>.
 *
 * <p>먼저 그려 버리면 첫 조회 몇 개가 워커보다 빨라 그대로 네트워크로 나간다. 백엔드가 없으면
 * 그 쿼리만 오류 카드가 되고, 새로 고칠 때마다 어느 카드가 깨질지 달라져 원인을 못 찾는다.
 *
 * <p><b>목업을 끈 실행에서는 이 컴포넌트가 아무 일도 하지 않는다.</b> `MOCKING`이 빌드 때
 * 상수로 접히므로 `import()`도 일어나지 않고, 번들에 msw가 끌려 들어가지 않는다.
 */
const MOCKING = process.env.NEXT_PUBLIC_API_MOCKING === "enabled";

export function MockGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!MOCKING);

  useEffect(() => {
    if (!MOCKING) return;
    let alive = true;
    void import("./browser")
      .then(({ startMockWorker }) => startMockWorker())
      .catch((error: unknown) => {
        // 워커가 못 붙어도 화면은 열어 준다 — 그 편이 빈 화면보다 원인을 말해 준다.
        console.error("[mock] 서비스 워커를 시작하지 못했습니다", error);
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!ready) return null;
  return children;
}
