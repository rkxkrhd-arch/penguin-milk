"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 랜딩의 절 연출은 **시작 신호만 스크롤에서 받는다** (010 FR-002).
 *
 * <p>그 뒤의 진행은 CSS 전환과 `useCountUp`·`useSequence`가 시간으로 만든다. `scroll`
 * 핸들러에서 진행률을 계산하는 방식(스크럽)은 두 가지 이유로 택하지 않았다. 첫째, 지구본
 * 엔진이 이미 rAF 루프를 돌리는데 스크롤 핸들러가 매 프레임 레이아웃을 읽으면 둘이 경쟁한다.
 * 둘째, 스크롤을 멈추면 재생 중인 장면이 그 자리에서 멈춘다.
 *
 * <p>이 파일의 훅 셋은 관찰 결과를 다르게 다룬다.
 *
 * <ul>
 *   <li>{@link useReveal} — 한 번 참이 되면 되돌리지 않는다(내용)</li>
 *   <li>{@link useOnScreen} — 들어오고 나가는 것을 그대로 따라간다(배경 진하기)</li>
 *   <li>{@link useActiveIndex} — 여러 요소 중 지금 화면에 있는 것(지구본이 비출 나라)</li>
 * </ul>
 *
 * <p><b>세 훅 모두 `IntersectionObserver`가 없는 환경을 스스로 처리하지 않는다.</b> 그 판단은
 * `RevealRoot`가 CSS 한 곳으로 옮겨 두었다 — 표시가 붙지 않으면 아무것도 숨지 않으므로,
 * 훅이 폴백으로 상태를 밀어 넣을 필요가 없다. effect 본문에서 `setState`를 부르는 방식은
 * 렌더를 한 번 더 돌리고 lint가 잡는다(`AGENTS.md §8`).
 */

/**
 * 이 요소가 화면에 들어왔는가 (010 FR-002).
 *
 * ```tsx
 * const { ref, shown } = useReveal<HTMLElement>();
 * <section ref={ref} data-reveal={shown ? "shown" : "pending"}>
 * ```
 *
 * **한 번 참이 되면 되돌리지 않는다.** 스크롤을 올릴 때 이미 읽은 내용이 다시 사라지면
 * 산만하고 같은 절을 두 번 재생하게 된다(FR-002 — 각 절은 한 번 재생되고 최종 상태로 남는다).
 * 그래서 참이 된 뒤에는 관찰을 끊는다.
 */
export function useReveal<T extends HTMLElement = HTMLElement>(options?: { threshold?: number }) {
  const ref = useRef<T | null>(null);
  const [shown, setShown] = useState(false);

  const threshold = options?.threshold ?? 0.2;

  useEffect(() => {
    if (shown) return;

    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setShown(true);
      },
      { threshold },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, threshold]);

  return { ref, shown };
}

/**
 * 이 요소가 **지금** 화면에 있는가 (010 FR-003).
 *
 * 배경 지구본의 진하기가 이 값을 따라간다 — 히어로와 국가 절을 지나면 흐린 배경으로
 * 물러나고, 위로 되돌아오면 다시 무대로 온다. `useReveal`과 달리 **되돌아간다**: 이쪽이
 * 다루는 것은 내용이 아니라 배경의 상태다.
 *
 * `initial`은 관찰 결과가 오기 전의 값이다. 첫 화면에 있는 것이 확실한 영역은 참으로 두어야
 * 한다 — 거짓으로 두면 첫 프레임에 배경(16%)으로 그려졌다가 다음 프레임에 무대(100%)로
 * 올라가면서 지구본이 한 번 밝아지는 것이 보인다.
 */
export function useOnScreen<T extends HTMLElement = HTMLElement>(options?: {
  threshold?: number;
  initial?: boolean;
}) {
  const ref = useRef<T | null>(null);
  const [onScreen, setOnScreen] = useState(options?.initial ?? false);

  const threshold = options?.threshold ?? 0.15;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setOnScreen(entry.isIntersecting);
      },
      { threshold },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold]);

  return { ref, onScreen };
}

/**
 * 여러 요소를 각각 관찰해 **지금 화면에 있는 것의 인덱스**를 준다 (010 FR-004).
 *
 * 국가 절이 쓴다 — 카드 다섯 장 중 어느 것이 화면에 있는지가 곧 지구본이 비출 나라다.
 *
 * 여러 카드가 동시에 걸리면 **먼저 온 것**을 고른다. 아래로 내리는 사람에게는 다음 나라가
 * 화면에 들어오자마자 지구본이 돌기 시작하는 편이 자연스럽다.
 */
export function useActiveIndex(count: number, options?: { threshold?: number }) {
  const refs = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState<number | null>(null);

  const threshold = options?.threshold ?? 0.5;

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    /*
     * **요소가 아니라 자리로 기억한다.** 걸러 낸 배열의 위치를 인덱스로 쓰면 ref가 아직
     * 비어 있는 카드가 하나라도 있을 때 그 뒤의 나라가 한 칸씩 밀린다 — 미국을 비춰야 할
     * 자리에서 중국이 정면에 오는 형태의 어긋남이고, 화면은 정상으로 보인다.
     */
    const indexOf = new Map<Element, number>();
    refs.current.slice(0, count).forEach((el, index) => {
      if (el) indexOf.set(el, index);
    });
    if (indexOf.size === 0) return;

    /** 지금 화면에 걸려 있는 인덱스들. 관찰자는 바뀐 것만 알려 주므로 우리가 들고 있어야 한다. */
    const visible = new Set<number>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = indexOf.get(entry.target);
          if (index === undefined) continue;
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        setActive(visible.size > 0 ? Math.min(...visible) : null);
      },
      { threshold },
    );
    for (const el of indexOf.keys()) observer.observe(el);
    return () => observer.disconnect();
  }, [count, threshold]);

  /** `ref={setRef(i)}` 형태로 쓴다. 배열에 자리를 잡아 두는 것이 전부다. */
  const setRef = (index: number) => (el: HTMLElement | null) => {
    refs.current[index] = el;
  };

  return { setRef, active };
}
