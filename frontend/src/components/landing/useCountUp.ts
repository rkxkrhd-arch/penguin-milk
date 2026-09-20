"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "./motion";

/** 숫자가 목표까지 올라가는 시간. 절을 읽는 사이에 끝나야 하므로 1초를 넘기지 않는다. */
export const COUNT_UP_MS = 900;

/**
 * `cubic-bezier(0.22, 1, 0.36, 1)`의 근사 — 빠르게 나갔다 부드럽게 서는 곡선.
 * `lib/globe/focus.ts`가 정면 회전에 쓰는 것과 **같은 모양**이다. 화면마다 다른 커브를 쓰면
 * 같은 서비스로 느껴지지 않는다(`globals.css`의 `--ease-out-expo`).
 */
function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * 0에서 `target`까지 올라가는 정수 (010 FR-002·007).
 *
 * ```tsx
 * const shown = useCountUp(topicCount, cardOnScreen);
 * ```
 *
 * **`active`가 참이 되는 순간부터 센다.** 스크롤이 그 절에 닿기 전에 이미 끝나 있으면
 * 연출이 없는 것과 같다.
 *
 * **`target`이 아직 없으면(`null`) `null`을 돌려준다.** 조회 전에 0에서 올라가기 시작하면
 * 도착한 값으로 소리 없이 갈아끼워진다(`AGENTS.md §3` — 도착 전에 그럴듯한 값을 그리지
 * 않는다). 부르는 쪽이 `null`을 받아 `—`를 쓴다.
 *
 * **동작 줄이기에서는 한 프레임 뒤에 목표치다**(FR-007). 이 화면에서 연출을 끈다는 것은 최종
 * 상태를 바로 보인다는 뜻이고, 숨긴다는 뜻이 아니다.
 *
 * ⚠️ **상태로 두는 것은 진행률이고 값이 아니다.** 값을 상태로 두면 `target`이 바뀔 때 그것을
 * 되돌리는 `setState`가 effect 본문에 필요해지는데, 그건 렌더를 한 번 더 돌리고 lint가
 * 잡는다(`AGENTS.md §8`). 진행률만 두면 표시할 값은 렌더에서 계산된다.
 */
export function useCountUp(target: number | null, active: boolean): number | null {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!active || target === null) return;

    let frame = 0;

    if (prefersReducedMotion()) {
      // rAF 콜백에서 올린다 — effect 본문에서 곧바로 부르면 렌더가 한 번 더 돈다.
      frame = requestAnimationFrame(() => setProgress(1));
      return () => cancelAnimationFrame(frame);
    }

    let start = 0;
    const tick = (ts: number) => {
      if (start === 0) start = ts;
      const t = Math.min((ts - start) / COUNT_UP_MS, 1);
      setProgress(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, active]);

  if (target === null) return null;
  // 끝에서는 목표에 정확히 맞춘다 — easing 근사 오차가 남으면 24건이 23건으로 선다.
  return progress >= 1 ? target : Math.round(target * easeOutExpo(progress));
}
