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
 *   <li>{@link useOnScreen} — 들어오고 나가는 것을 그대로 따라간다(배경 진하기 · 지구본이
 *       비출 나라)</li>
 * </ul>
 *
 * <p><b>넷이 아니라 셋이다.</b> 여러 요소 중 화면에 있는 것의 인덱스를 주던 `useActiveIndex`는
 * 2026-09-09에 걷어냈다 — 그것을 쓰던 곳은 나라 다섯 칸 하나뿐이었고, 그 다섯이 한 칸이
 * 되면서(`CountryTour`) 관찰 대상이 하나가 되었다. 하나를 보는 일은 `useOnScreen`이 한다.
 *
 * <p><b>세 훅 모두 `IntersectionObserver`가 없는 환경을 스스로 처리하지 않는다.</b> 그 판단은
 * `RevealRoot`가 CSS 한 곳으로 옮겨 두었다 — 표시가 붙지 않으면 아무것도 숨지 않으므로,
 * 훅이 폴백으로 상태를 밀어 넣을 필요가 없다. effect 본문에서 `setState`를 부르는 방식은
 * 렌더를 한 번 더 돌리고 lint가 잡는다(`AGENTS.md §8`).
 *
 * <p>숨김과 전환 규칙은 `landing.css`에 있다(2026-09-10에 `globals.css`에서 옮겼다).
 */

/** `data-reveal`의 값. 숨김은 `landing.css`가 `[data-reveal="pending"]`에 건다. */
export type RevealState = "shown" | "pending";

/**
 * `data-reveal={revealState(shown)}` — 다섯 곳이 같은 문자열을 각자 적지 않게 한다. 오타가 나면
 * 숨김 규칙이 안 걸려 그 항목만 연출 없이 서 있는데, 그 어긋남은 눈으로 잡기 어렵다.
 */
export function revealState(shown: boolean): RevealState {
  return shown ? "shown" : "pending";
}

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
 * 배경 지구본의 진하기가 이 값을 따라간다 — 다섯째 칸을 지나 마지막 칸으로 가면 흐린
 * 배경으로 물러나고, 위로 되돌아오면 다시 무대로 온다. `useReveal`과 달리 **되돌아간다**:
 * 이쪽이 다루는 것은 내용이 아니라 배경의 상태다.
 *
 * `initial`은 관찰 결과가 오기 전의 값이다. 첫 화면에 있는 것이 확실한 영역은 참으로 두어야
 * 한다 — 거짓으로 두면 첫 프레임에 배경(16%)으로 그려졌다가 다음 프레임에 무대(100%)로
 * 올라가면서 지구본이 한 번 밝아지는 것이 보인다.
 *
 * `rootMargin`은 뷰포트를 잘라 내는 값이다(`IntersectionObserver`의 것 그대로). **관찰 대상이
 * 뷰포트보다 훨씬 클 때** 비율(`threshold`)은 기준이 되지 못한다 — 500svh짜리 상자는 한 화면에
 * 최대 20%만 들어오고, 칸이 뷰포트보다 길어지면 그보다도 작아진다. 그때는 뷰포트의 어느 부분에
 * 걸쳐 있는가로 묻는다(`LandingGlobeStage`).
 */
export function useOnScreen<T extends HTMLElement = HTMLElement>(options?: {
  threshold?: number;
  rootMargin?: string;
  initial?: boolean;
}) {
  const ref = useRef<T | null>(null);
  const [onScreen, setOnScreen] = useState(options?.initial ?? false);

  const threshold = options?.threshold ?? 0.15;
  const rootMargin = options?.rootMargin;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        /*
         * ⚠️ `isIntersecting`만 보지 않고 비율도 함께 본다. 브라우저에 따라 `isIntersecting`이
         * "문턱을 넘었는가"(Chromium)일 때도 있고 "모서리라도 닿았는가"(스펙 문면)일 때도 있다 —
         * 뒤쪽 해석에서는 스냅되어 멈춘 칸의 경계에 대상이 정확히 맞닿아 있을 때 참으로 남아,
         * `LandingGlobeStage`의 무대가 마지막 칸에서도 꺼지지 않는다. 비율을 문턱과 직접 비교하면
         * 어느 쪽 해석이든 같은 답이 나온다.
         */
        for (const entry of entries) {
          setOnScreen(entry.isIntersecting && entry.intersectionRatio >= threshold);
        }
      },
      { threshold, rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold, rootMargin]);

  return { ref, onScreen };
}
