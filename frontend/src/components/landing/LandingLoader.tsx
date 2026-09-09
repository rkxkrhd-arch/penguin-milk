"use client";

import { useEffect, useRef, useState } from "react";
import { useGlobeStore } from "@/lib/globe/store";
import { LOADER } from "./copy";
import { countUpSpring } from "./countUpSpring";
import { prefersReducedMotion } from "./motion";

/**
 * 랜딩의 가림막 — 지구본이 그려질 준비를 마칠 때까지 (010 FR-020, 2026-09-09 오너 요청 ⑲).
 *
 * <p>검정 위에 <b>0에서 100까지 올라가는 숫자 하나</b>가 화면 가운데에 있고, 지구본이 준비되면
 * 걷힌다. 숫자는 React Bits `TextAnimations/CountUp`의 스프링으로 움직인다(`countUpSpring`).
 *
 * <h2>무엇을 기다리나 — `renderReady` 하나다</h2>
 * <p>기다리는 것은 <b>지형이 실린 프레임이 한 장 나왔는가</b>이고, 그 판단은 엔진이 한다
 * (`lib/globe/engine.ts`의 `step` → `markRenderReady`). 지형은 첫 페인트를 막지 않으려고
 * idle까지 기다렸다가 105KB를 받아 디코드하므로(`lib/globe/geo.ts`), 그 전에 랜딩을 열면
 * <b>대륙 없는 구체</b>가 첫 칸 아래에서 올라온다.
 *
 * <p>⚠️ <b>이 컴포넌트가 지형을 직접 들여다보지 않는다.</b> 프로미스와 rAF 루프를 화면이
 * 다시 읽으면 `geo.ts`의 캐시 정책이 랜딩으로 새어 나오고, 두 곳이 각자 "준비됐다"를 판정하게
 * 된다. 스토어의 불리언 하나가 그 경계다.
 *
 * <h2>왜 서버 렌더된 HTML에 보이는 상태로 들어가나</h2>
 * <p><b>가림막이 첫 페인트에 없으면 가릴 것을 이미 보여 준 뒤다.</b> 마운트한 뒤에 켜면
 * 사용자는 워드마크 → 검정+숫자 → 워드마크를 보게 되는데, 그것은 가림막이 없는 것보다 나쁘다.
 *
 * <p>⚠️ <b>그래서 이것을 걷는 것이 자바스크립트뿐이면 안 된다.</b> 스크립트가 오지 않으면
 * 랜딩이 검은 화면으로 잠긴다. 안전 밸브가 <b>둘</b>이고 서로 다른 고장을 맡는다.
 *
 * <ol>
 *   <li><b>스크립트를 끈 브라우저 — `noscript`가 첫 페인트에 지운다.</b> 이 경우는 CSS가
 *       확실히 알 수 있으므로 기다릴 이유가 없다. <b>010 SC-001이 요구하는 것이 정확히
 *       이것이다</b>(*"제목과 CTA가 자바스크립트 없이도 보인다"*) — 7초를 기다리게 하면
 *       그 조건을 지키지 못한다.</li>
 *   <li><b>스크립트는 켜져 있는데 번들이 오지 않음 — `animate-loader-bail`이 7초에 연다.</b>
 *       배포 직후 청크가 404거나 확장이 막은 경우다. CSS는 이것을 미리 알 수 없으므로
 *       <b>시간으로만</b> 판단할 수 있다(`globals.css`). 정상 경로에서는 그 애니메이션이
 *       끝까지 가지 않는다 — 자바스크립트가 늦어도 6.6초 안에 요소를 지운다.</li>
 * </ol>
 *
 * <h2>⚠️ 숫자가 100에 먼저 닿지 않는다</h2>
 * <p><b>`AGENTS.md §3`이 "도착 전에 그럴듯한 값을 그리지 않는다"고 못박은 자리다.</b> 100을
 * 보인 뒤에도 화면이 검정이면 그 숫자는 거짓이고, 사용자는 멈춘 화면으로 읽는다. 그래서
 * 준비되기 전까지 표시값은 {@link COUNT_CEILING}에서 막힌다.
 *
 * <p><b>천장에 닿는 일은 드물다.</b> 스프링이 99를 읽기까지 4.1초가 걸리고 지형은 보통 그보다
 * 훨씬 먼저 온다 — 천장은 <b>지형이 오지 않는 경우를 위한 것</b>이고, 그때는 숫자가 99에
 * 서 있는 것이 사실이다.
 *
 * <h2>마감은 스프링이 아니라 선형 질주다</h2>
 * <p>⚠️ <b>같은 스프링으로 100까지 가지 못한다.</b> 원본의 감쇠식 `20 + 40/duration`은
 * 상수항 때문에 시간 상수가 <b>400ms 아래로 내려가지 않는다</b> — `duration`을 얼마로 줄여도
 * 남은 거리 60을 접는 데 2초가 넘게 걸린다. 준비가 300ms에 끝났는데 숫자를 세느라 2초를 더
 * 기다리게 하는 것은 이 화면이 하려던 일의 반대다.
 *
 * <p>그래서 마감은 <b>남은 거리에 비례하는 선형</b>이다(`FINISH_RATE_PER_MS`). 스프링이 이미
 * 느려져 있는 자리에서 일정 속도로 갈아타므로 <b>속도가 올라가는 것으로 읽힌다</b> — 끝났다는
 * 신호가 된다. 숫자가 선형으로 지나가는 것이 읽기에도 가장 편하다.
 *
 * <h2>동작 줄이기</h2>
 * <p><b>가림막 자체는 남는다</b>(010 FR-007). 이것은 연출이 아니라 문이고, 끄면 준비되지 않은
 * 지구본을 보이게 된다. 끄는 것은 <b>세는 일</b>이다 — 숫자가 곧바로 천장에 서고 준비되면
 * 100이 된다. 걷히는 것도 옅어지지 않고 그냥 사라진다(`globals.css`의 감속 목록).
 */

/** 세는 끝값. 백분율이므로 100이다. */
const COUNT_TO = 100;

/**
 * 준비되기 전까지 **스프링이 향하는 목표** (위 ⚠️ 문단).
 *
 * ⚠️ **이 값이 `COUNT_TO`가 아닌 것이 "100을 먼저 보이지 않는다"의 유일한 수단이다.**
 * 스프링은 과다 감쇠라 목표를 지나치지 않으므로(`countUpSpring.test`) 표시값에 상한을 따로
 * 씌울 필요가 없다 — 대신 **이 값을 100으로 되돌리면 그 약속이 그대로 깨진다.**
 *
 * **99를 고른 것은 "거의 다 됐다"가 사실인 자리이기 때문이고, 여기 닿는 것 자체가 드문
 * 경로다** — 스프링이 99를 읽기까지 4.1초가 걸린다.
 */
const COUNT_CEILING = 99;

/**
 * React Bits `CountUp`의 `duration` props에 해당한다. **원본의 기본값 그대로 2다.**
 *
 * ⚠️ 걸리는 시간이 아니다 — 감쇠와 강성을 만드는 값이다(`countUpSpring`). 실제 곡선은
 * 0.5초에 46 · 1초에 72 · 2초에 92다.
 */
const COUNT_DURATION_SEC = 2;

/**
 * 마감의 속도 — 단위/밀리초. 100 전체를 달려도 500ms다.
 *
 * 이보다 빠르면 자릿수가 읽히지 않고, 느리면 준비가 끝난 뒤에 기다리는 시간이 된다.
 */
const FINISH_RATE_PER_MS = 0.2;

/**
 * 마감의 최소 시간.
 *
 * 남은 거리가 1~2일 때(지형이 늦게 와서 숫자가 이미 천장에 있는 경우) 비례식만 쓰면 마감이
 * 10ms가 되어 **한 프레임 만에 끝난다** — 숫자가 움직인 것이 아니라 갈아끼워진 것으로 보인다.
 */
const FINISH_MIN_MS = 160;

/**
 * 걷히는 시간.
 *
 * ⚠️ **`globals.css`의 `animate-loader-out`과 같은 값이어야 한다.** Tailwind 유틸의 길이는
 * 리터럴이어야 해서 상수를 공유할 수 없으므로 같은 수가 두 곳에 있다 — 아래 테스트가 두
 * 값의 어긋남을 잡는다.
 */
const LEAVE_MS = 420;

/**
 * 준비 신호를 기다리는 한도.
 *
 * **지형을 못 받는 경우가 있다**(`geo.ts`의 fetch 실패는 조용히 삼켜진다). 그때 문을 계속
 * 막으면 랜딩을 통째로 잃는데, **지구본이 없어도 랜딩의 나머지 칸은 읽을 수 있다** — 나라 칸의
 * 건수가 `—`가 되는 것과 같은 성격이다(010 FR-008).
 *
 * 6초는 느린 회선에서 정상적으로 성공하는 최악값(idle 2초 + 105KB + 디코드) 위에 잡았다.
 * 넘겨서 문을 열어도 잃는 것은 없다 — 지구본은 그 뒤에 저절로 채워진다.
 */
const LOADER_MAX_MS = 6_000;

/** 테스트가 두 곳의 값을 대조하는 데 쓴다. */
export const __LOADER_TIMING = { LEAVE_MS, LOADER_MAX_MS, COUNT_CEILING, COUNT_TO } as const;

type Phase = "counting" | "leaving" | "gone";

export function LandingLoader() {
  /**
   * 가릴 것이 있는가 — **마운트하는 순간에 한 번만 판정한다.**
   *
   * ⚠️ **랜딩으로 되돌아오는 길이 있다**(좌측 레일의 `펭귄밀크 홈` → `/`). 그때 지구본은
   * 이미 준비된 상태이므로(`leaveStage`가 `renderReady`를 비우지 않는다) **기다릴 것이
   * 없는데 1초짜리 검은 화면을 보여 주게 된다.** 가림막은 첫 방문의 지연을 가리는 것이고
   * 화면 전환 연출이 아니다.
   *
   * **서버 렌더와 어긋나지 않는다.** 엔진은 `Providers`의 effect에서 뜨므로 첫 렌더에서는
   * 서버와 클라이언트 양쪽 다 거짓이다 — 참이 되는 경우는 **클라이언트 내부 이동뿐**이고
   * 거기에는 하이드레이션이 없다.
   *
   * 상태로 두는 이유는 `getState()`가 렌더마다 다른 값을 줄 수 있기 때문이다. 도중에
   * 참으로 바뀌는 것은 구독이 받는다(아래 effect) — 그때는 이미 세고 있어야 한다.
   */
  const [needsGate] = useState(() => !useGlobeStore.getState().renderReady);
  const [phase, setPhase] = useState<Phase>(needsGate ? "counting" : "gone");
  /**
   * 숫자를 **DOM에 직접 쓴다.** 매 프레임 `setState`를 걸면 초당 60번 리렌더인데,
   * 지금 이 순간 브라우저가 해야 하는 일은 하이드레이션과 지구본의 첫 프레임이다
   * (`lib/globe/engine.ts`가 rAF 루프에서 React를 쓰지 않는 것과 같은 이유). 원본
   * React Bits `CountUp`도 `ref.current.textContent`에 쓴다.
   */
  const countRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // 가릴 것이 없으면 세지도 않는다. 여기서 마감을 걸면 위 초기값이 "gone"인 상자가 되살아난다.
    if (!needsGate) return;

    const reduced = prefersReducedMotion();
    const spring = countUpSpring(0, COUNT_CEILING, COUNT_DURATION_SEC);
    const startedAt = performance.now();

    let frame = 0;
    let finishFrom = 0;
    let finishAt = 0;
    let finishMs = 0;
    let finishing = false;

    const paint = (value: number) => {
      const el = countRef.current;
      // 정수만 보인다 — 소수점이 흔들리면 `tabular-nums`로도 자리가 맞지 않는다.
      if (el) el.textContent = String(Math.round(value));
    };

    const tick = (ts: number) => {
      if (finishing) {
        const progress = Math.min((ts - finishAt) / finishMs, 1);
        paint(finishFrom + (COUNT_TO - finishFrom) * progress);
        // 끝에서는 100에 정확히 맞춘 뒤 멈춘다. 여기서 프레임을 더 걸지 않는다.
        if (progress >= 1) {
          setPhase("leaving");
          return;
        }
      } else {
        /*
         * ⚠️ **여기서 100이 나올 수 없는 이유는 스프링의 목표가 천장이기 때문이다**
         * (`countUpSpring(0, COUNT_CEILING, …)`). 과다 감쇠라 목표를 지나치지 않으므로
         * (`countUpSpring.test`의 단조성) 표시값에 상한을 한 번 더 씌우지 않는다 —
         * 같은 약속을 두 곳이 지키면 한쪽은 절대 발동하지 않는 코드가 되고, 목표를 100으로
         * 되돌리는 변경이 와도 그 죽은 상한이 조용히 덮어 준다.
         */
        paint(spring.at(ts - startedAt));
      }
      frame = requestAnimationFrame(tick);
    };

    /** 준비 신호가 왔다(또는 한도에 닿았다). **두 번 불려도 한 번만 마감한다.** */
    const finish = () => {
      if (finishing) return;
      finishing = true;

      if (reduced) {
        paint(COUNT_TO);
        setPhase("leaving");
        return;
      }

      finishAt = performance.now();
      finishFrom = spring.at(finishAt - startedAt);
      finishMs = Math.max((COUNT_TO - finishFrom) / FINISH_RATE_PER_MS, FINISH_MIN_MS);
      // 세는 루프가 이미 돌고 있으면 그 루프가 다음 프레임에 마감 분기로 들어간다.
      if (frame === 0) frame = requestAnimationFrame(tick);
    };

    if (reduced) paint(COUNT_CEILING);
    else frame = requestAnimationFrame(tick);

    /*
     * **스토어를 구독한다 — rAF 루프에서 폴링하지 않는다.** 폴링하면 동작 줄이기에서도
     * 루프를 돌려야 하고(그때는 그릴 것이 없다), `renderReady`가 참이 되는 프레임과 마감이
     * 시작되는 프레임이 한 프레임 어긋난다.
     *
     * ⚠️ **구독 전에 현재 값을 한 번 본다.** 위 `needsGate`를 잡은 렌더와 이 effect가 도는
     * 사이에 참이 될 수 있다 — 엔진이 뜨는 것도 effect이고, 그 사이에 지형이 캐시에서
     * 곧바로 왔다면 구독 콜백은 영영 오지 않는다.
     */
    let unsubscribe = () => {};
    if (useGlobeStore.getState().renderReady) {
      finish();
    } else {
      unsubscribe = useGlobeStore.subscribe((s) => {
        if (s.renderReady) finish();
      });
    }

    const ceiling = window.setTimeout(finish, LOADER_MAX_MS);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(ceiling);
      unsubscribe();
    };
  }, [needsGate]);

  /** 다 옅어진 뒤에 지운다. 남겨 두면 `fixed` 상자가 계속 화면을 덮는다. */
  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  /*
   * **가리는 동안 문서가 흘러가지 않게 잡는다.**
   *
   * 가림막은 뷰포트를 덮을 뿐이므로 그 뒤에서 스크롤은 그대로 된다 — 걷혔을 때 다섯째 칸에
   * 서 있게 되면 소개가 첫 칸부터 재생되지 않는다. `TutorialOverlay`가 스포트라이트를
   * 고정할 때 쓰는 것과 같은 방식이고, 스크롤바가 사라지며 생기는 폭 변화도 같이 메운다.
   *
   * **자바스크립트가 오지 않으면 잠기지도 않는다** — 이 잠금은 여기 있고, CSS 안전 밸브는
   * 잠긴 것을 풀 필요가 없다.
   */
  const locked = phase !== "gone";
  useEffect(() => {
    if (!locked) return;
    const root = document.documentElement;
    const gutter = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (gutter > 0) root.style.paddingRight = `${gutter}px`;
    return () => {
      root.style.overflow = "";
      root.style.paddingRight = "";
    };
  }, [locked]);

  if (phase === "gone") return null;

  return (
    /*
      **층이 둘인 이유는 애니메이션이 둘이기 때문이다.** 겉은 CSS 안전 밸브
      (`animate-loader-bail`), 안은 걷히는 연출(`animate-loader-out`)이다. 한 요소에 두 유틸을
      걸면 `animation` 선언이 서로를 덮고, 어느 쪽이 이기는지가 스타일시트의 순서로 정해진다.

      `z-50`은 **전체화면 층**이다(`screens.md §3` · `AGENTS.md §7`). 임의로 고른 값이 아니라
      그 표에 있는 마지막 칸이고, 다이얼로그(40)·컷인(45)보다 위여야 하는 것이 맞다 —
      준비되지 않은 화면 위에 다이얼로그가 뜨면 그 다이얼로그가 가리키는 것이 없다.
    */
    <div data-landing-loader className="animate-loader-bail fixed inset-0 z-50">
      {/*
        ⚠️ **스크립트를 끈 브라우저에서는 첫 페인트에 사라진다**(010 SC-001).

        걷는 일을 자바스크립트가 하므로, 자바스크립트가 아예 없으면 이 상자가 영영 남는다.
        `noscript`는 **그 경우를 확실히 아는 유일한 수단**이다 — 시간으로 판단하는 위의
        `animate-loader-bail`은 "번들이 오지 않는 경우"를 맡고, 여기는 기다릴 이유가 없다.

        **`dangerouslySetInnerHTML`로 넣는다.** `<noscript>` 안의 자식을 React가 직접
        렌더하면 하이드레이션 때 그 트리를 다시 만들려 하는데, 브라우저는 스크립트가 켜져
        있을 때 그 안을 **파싱하지 않아** 서버와 클라이언트의 트리가 갈린다(`AGENTS.md §8`).
        문자열로 넘기면 React가 안을 들여다보지 않는다.
      */}
      <noscript
        dangerouslySetInnerHTML={{
          __html: "<style>[data-landing-loader]{display:none}</style>",
        }}
      />

      <div
        className={
          "absolute inset-0 flex items-center justify-center bg-night" +
          (phase === "leaving" ? " animate-loader-out" : "")
        }
        /*
          **읽을 것은 문구 한 줄이고 숫자가 아니다.** 초당 60번 바뀌는 값을 live 영역에 두면
          보조 기술이 그것을 계속 읽는다(`AGENTS.md §6` — live 영역에는 읽을 텍스트가 있어야
          하고, 그 텍스트가 이 자리에서 흔들리면 안 된다). 문구는 한 번 읽히고 끝난다.
        */
        role="status"
      >
        <span className="sr-only">{LOADER.status}</span>

        {/*
          **랜딩의 "큰 숫자" 단계 그대로다**(`AGENTS.md §2`의 랜딩 사다리 ·
          `text-5xl sm:text-6xl` + `num`). 새 단계를 만들지 않는다 — 이 화면에서 가장 큰
          글자는 히어로의 워드마크(`text-8xl`)여야 하고, 가림막의 숫자가 그것을 넘으면
          걷히는 순간 글자가 작아지는 것으로 보인다.

          `num`이 `tabular-nums`를 품고 있다 — 빼면 자릿수가 바뀔 때 숫자가 좌우로 흔들린다.
          색은 **밤의 사다리**다(`text-night-ink`, 이 검정 위에서 17.6:1).
        */}
        <span
          ref={countRef}
          aria-hidden
          className="num text-5xl font-bold text-night-ink sm:text-6xl"
        >
          0
        </span>
      </div>
    </div>
  );
}
