/**
 * 동작 줄이기 설정을 읽는 **단일 지점** (010 FR-007).
 *
 * <p>`useCountUp`과 `useSequence`가 같은 판단을 하는데, 각자 `matchMedia`를 부르고 있으면
 * 한쪽만 고쳐진다. 랜딩의 연출이 이 값을 보는 자리는 앞으로도 늘어난다.
 *
 * <p>⚠️ **`lib/globe/engine.ts`에도 같은 판단이 있다.** 그쪽은 자전과 별의 움직임을 끄는
 * 것이고 이쪽은 절 연출이라 소비처가 다르지만, 판단 자체는 하나다. 두 번째 소비처가
 * `lib/`에 생기면 그때 올린다(`AGENTS.md §10`).
 *
 * <p>`window`를 만지므로 부르는 쪽은 `"use client"` 안이어야 한다. 서버 렌더에서는
 * 거짓을 돌려준다 — 연출이 켜진 상태가 기본이고, 클라이언트에서 실제 설정을 읽는다.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}
