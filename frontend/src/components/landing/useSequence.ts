"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "./motion";

/** 항목 하나가 켜지는 간격. 넷이면 약 0.9초에 끝난다. */
export const SEQUENCE_STEP_MS = 220;

/**
 * `active`가 참이 되면 `0`에서 `count`까지 한 칸씩 올라간다 (010 FR-002).
 *
 * ```tsx
 * const step = useSequence(SAW_ITEMS.length, shown);
 * ```
 *
 * 확인 항목 넷이 차례로 켜지는 연출이 이 값을 읽는다. `count`에 도달하면 멈추고, 그 사실이
 * 다음 연출(비용 내역·확인율)의 시작 신호가 된다.
 *
 * **동작 줄이기에서는 즉시 `count`다**(FR-007) — 이 화면에서 연출을 끈다는 것은 최종 상태를
 * 바로 보인다는 뜻이고, 숨긴다는 뜻이 아니다.
 *
 * `setInterval` 하나를 쓴다. 항목마다 `setTimeout`을 걸면 언마운트 때 지워야 할 타이머가
 * 항목 수만큼 생기고, 하나를 빠뜨리면 사라진 컴포넌트에 `setState`가 날아간다.
 */
export function useSequence(count: number, active: boolean): number {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!active || count <= 0) return;

    if (prefersReducedMotion()) {
      // rAF 콜백에서 올린다 — effect 본문에서 곧바로 `setState`를 부르면 렌더가 한 번 더
      // 돌고 lint가 잡는다(`AGENTS.md §8`).
      const frame = requestAnimationFrame(() => setStep(count));
      return () => cancelAnimationFrame(frame);
    }

    /*
     * **몇 칸까지 갔는지를 effect 안의 지역 변수로 센다.**
     *
     * `setStep((prev) => …)`의 갱신 함수 안에서 `clearInterval`을 부르면 그 함수가 순수하지
     * 않게 된다 — `reactStrictMode`가 켜져 있어서 개발 모드에서는 갱신 함수가 두 번 호출되고,
     * 부수 효과를 그 안에 두면 같은 일이 두 번 일어난다. 지역 변수로 세면 타이머를 멈추는
     * 판단이 콜백 본문에 남는다.
     */
    let current = 0;
    const timer = setInterval(() => {
      current += 1;
      setStep(current);
      if (current >= count) clearInterval(timer);
    }, SEQUENCE_STEP_MS);

    return () => clearInterval(timer);
  }, [active, count]);

  return step;
}
