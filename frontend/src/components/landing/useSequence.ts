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
 *
 * ⚠️ **보이기만 차례로 하면 되는 곳은 이 훅이 아니라 {@link revealStagger}다.** 이 훅은 단계를
 * 따라 <b>값</b>이 바뀌는 곳(판단 칸의 확인 항목 — 체크 상태가 데이터다)을 위한 것이다.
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

/**
 * 같은 간격을 CSS로 주는 판 — **보이기만 차례로 하면 되는 곳은 이쪽을 쓴다** (2026-09-10).
 *
 * `landing.css`의 `data-reveal` 규칙이 `transition-delay: var(--reveal-delay)`를 읽으므로, 항목마다
 * 같은 `data-reveal` 값을 주고 이 클래스만 붙이면 타이머도 리렌더도 없이 차례로 나타난다. 동작
 * 줄이기도 그 규칙이 이미 처리한다(숨김 자체가 `no-preference` 안에만 있다). 흐름 칸의 세 단계와
 * 랭킹 표의 세 줄이 그렇다 — 2026-09-10까지는 둘 다 `useSequence`로 `setInterval`을 돌려 리렌더
 * 세 번으로 같은 그림을 만들었다.
 *
 * ⚠️ **리터럴이어야 한다** — 문자열을 조립하면 Tailwind가 빌드 때 못 본다(`AGENTS.md §1`). 간격은
 * `SEQUENCE_STEP_MS`와 같은 220ms이고 `motionHooks.test`가 그 일치를 단언한다. 항목이 넷을
 * 넘으면 여기 한 줄을 더한다 — 넘치는 인덱스는 마지막 값에 머문다(없는 클래스를 만들지 않는다).
 */
const REVEAL_STAGGER = [
  "",
  "[--reveal-delay:220ms]",
  "[--reveal-delay:440ms]",
  "[--reveal-delay:660ms]",
] as const;

export function revealStagger(index: number): string {
  return REVEAL_STAGGER[Math.min(index, REVEAL_STAGGER.length - 1)];
}
