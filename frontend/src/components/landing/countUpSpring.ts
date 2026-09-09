/**
 * React Bits `TextAnimations/CountUp`의 스프링 (010 FR-020).
 *
 * <p>원본(MIT + Commons Clause, © 2026 David Haz — https://reactbits.dev/text-animations/count-up)은
 * `motion/react`의 `useSpring`에 <b>감쇠와 강성만 넘긴다.</b>
 *
 * <pre>
 *   const damping   = 20 + 40 * (1 / duration)
 *   const stiffness = 100 * (1 / duration)
 *   const springValue = useSpring(motionValue, { damping, stiffness })
 * </pre>
 *
 * <p><b>그 두 줄과 framer-motion의 해석해를 그대로 옮겼다.</b> `HeroAurora`가 React Bits
 * `Backgrounds/Aurora`의 셰이더를 옮길 때와 같은 방침이다 — <b>수식은 건드리지 않고 감싸는
 * 쪽만 이 프로젝트의 것으로 만든다.</b>
 *
 * <h2>왜 `motion`을 받아 오지 않나</h2>
 * <p>⚠️ <b>이 숫자가 가리는 것이 로딩이기 때문이다.</b> 가림막은 <b>첫 페인트에 이미
 * 있어야</b> 하는데, `motion`을 정적으로 import하면 랜딩의 첫 번들에 프레임워크 하나가
 * 들어가고 <b>가림막이 가리려던 지연을 가림막이 늘린다.</b> `ogl`처럼 동적 import로 미룰 수도
 * 없다 — 늦게 오면 그동안 셀 것이 없다.
 *
 * <p>그리고 <b>이 프로젝트에는 애니메이션 라이브러리가 없다</b>(`AGENTS.md §0`). 움직이는 것은
 * 전부 CSS 키프레임이거나 rAF다(`lib/globe/engine.ts`·`useCountUp`·`useSequence`). 숫자 하나를
 * 위해 그 규칙을 여는 것은 값이 맞지 않는다.
 *
 * <h2>스프링을 함수로 두는 이유 — 목표가 도중에 바뀐다</h2>
 * <p>원본은 <b>한 번 정해진 목표로 가는</b> 컴포넌트다(`to`가 props다). 여기서는 목표가
 * 도중에 바뀐다 — 지구본이 준비되기 전에는 천장까지, 준비되면 100까지다. 그때
 * <b>속도를 이어 받지 않으면 숫자가 한 번 멈췄다 다시 출발한다.</b>
 *
 * <p>해석해는 초기 속도를 인자로 갖고 있으므로(`velocity`), 새 목표로 다시 만들 때
 * `velocityAt()`으로 잰 값을 그대로 넘기면 이어진다. <b>그것이 이 파일을 순수 함수로 뺀
 * 이유이기도 하다</b> — 곡선을 테스트가 직접 잴 수 있다.
 */

/**
 * framer-motion의 기본 질량. 원본이 이 값을 덮지 않으므로 상수로 둔다.
 *
 * 이 값이 1이라는 사실이 아래 식을 짧게 만든다(`stiffness / mass` → `stiffness`). 그래도
 * 나누는 자리를 남겨 둔 것은 원본의 식과 한 줄씩 대조할 수 있게 하기 위해서다.
 */
const MASS = 1;

export interface CountUpSpring {
  /**
   * 시작으로부터 `tMs` 밀리초 지난 시점의 값.
   *
   * **끝이 없다.** 스프링은 목표에 수렴할 뿐 도달하지 않으므로, "끝났는가"는 부르는 쪽이
   * 정한다(`LandingLoader`는 정수로 반올림한 값이 천장에 닿았는지로 본다).
   */
  at(tMs: number): number;
  /**
   * `tMs`에서의 속도 — **단위/밀리초**, `dx/dt`의 자연스러운 부호다.
   *
   * 목표를 바꿔 스프링을 다시 만들 때 `velocity`로 그대로 넘긴다. 중심차분으로 재는 것은
   * 해석적 미분을 세 분기마다 따로 적으면 부호를 틀리기 쉽고, 그 틀림이 **숫자가 뒤로
   * 한 번 튀는 것**으로만 나타나 원인을 찾기 어렵기 때문이다.
   */
  velocityAt(tMs: number): number;
}

/**
 * `from`에서 `to`로 가는 스프링을 만든다.
 *
 * @param durationSec 원본의 `duration` props와 같은 뜻이다. ⚠️ **걸리는 시간이 아니다** —
 *   감쇠와 강성을 만드는 값이고, 원본도 `onEnd`를 이 시간에 부르지만 숫자는 그 뒤로도
 *   움직인다. 실제 시간 상수는 대략 `200 × duration + 400` 밀리초다(`+400`은 감쇠식의
 *   상수항 `20`이 만드는 바닥이라 `duration`을 줄여도 사라지지 않는다).
 * @param velocity 시작 속도(단위/밀리초). 목표를 바꿀 때 이전 스프링의 `velocityAt()`을 넘긴다.
 *
 * ⚠️ **`durationSec`을 0.2 아래로 내리지 않는다 — 그 아래에서는 곡선이 참값이 아니다.**
 * 아래 과다 감쇠 분기의 `Math.min(…, 300)`은 원본이 `sinh`·`cosh`의 오버플로(넘치면 `Infinity`가
 * 되고 0이 된 감쇠 항과 곱해져 **`NaN`**이 된다)를 막으려고 둔 것인데, 강성이 커지면 그 천장이
 * **목표에 닿기 전에** 걸린다. 실측(0 → 100):
 *
 * <pre>
 *   duration   천장이 걸리는 시각   100을 읽는 시각   참값
 *   0.05                   736ms            750ms   (NaN)
 *   0.1                   1445ms           1460ms   2220ms  ← 어긋난다
 *   0.2                   2785ms           2320ms   2320ms
 *   2                    16036ms           4130ms   4130ms
 * </pre>
 *
 * **빠른 마감을 만들려고 `duration`을 줄이는 길이 막혀 있다는 뜻이다.** 그것이 `LandingLoader`가
 * 마감을 선형으로 둔 두 번째 이유다(첫 번째는 시간 상수의 400ms 바닥).
 */
export function countUpSpring(
  from: number,
  to: number,
  durationSec: number,
  velocity = 0,
): CountUpSpring {
  // ── 원본의 두 줄 ────────────────────────────────────────────────
  const damping = 20 + 40 * (1 / durationSec);
  const stiffness = 100 * (1 / durationSec);

  /*
   * ── framer-motion `generators/spring`의 해석해 ──────────────────
   *
   * `mass·x'' = −stiffness·(x − to) − damping·x'`의 닫힌 해다. 감쇠비로 세 갈래이고,
   * 세 갈래 모두 `t = 0`에서 `from`, `t → ∞`에서 `to`가 된다.
   *
   * ⚠️ **각진동수는 밀리초 단위다**(`/ 1000`). 초 단위로 두면 곡선이 1000배 빠르다.
   */
  const delta = to - from;
  const undamped = Math.sqrt(stiffness / MASS) / 1000;
  const ratio = damping / (2 * Math.sqrt(stiffness * MASS));

  let solve: (tMs: number) => number;

  if (ratio < 1) {
    // 감쇠 부족 — 목표를 지나쳤다 되돌아온다. 원본의 기본 설정은 이쪽에 오지 않는다.
    const angular = undamped * Math.sqrt(1 - ratio * ratio);
    solve = (t) =>
      to -
      Math.exp(-ratio * undamped * t) *
        (((-velocity + ratio * undamped * delta) / angular) * Math.sin(angular * t) +
          delta * Math.cos(angular * t));
  } else if (ratio === 1) {
    // 임계 감쇠 — 지나치지 않는 가장 빠른 길.
    solve = (t) =>
      to - Math.exp(-undamped * t) * (delta + (-velocity + undamped * delta) * t);
  } else {
    /*
     * 감쇠 과다 — **원본의 기본값이 여기 온다.** `duration = 2`면 감쇠 40 · 강성 50이라
     * 감쇠비가 2.83이다. 그래서 숫자가 목표에 **점근**한다: 0.5초에 46, 1초에 72,
     * 2초에 92, 4.1초에 100이다(100까지 셀 때).
     *
     * ⚠️ **`Math.min(…, 300)`은 원본에 있는 것이고, 이것이 `durationSec`의 하한을 만든다.**
     * 강성이 크면 이 천장이 목표에 닿기 전에 걸려 곡선이 참값에서 어긋난다 — 위 표를 본다.
     * `duration = 2`에서는 16초에야 걸리므로 상관이 없다.
     */
    const angular = undamped * Math.sqrt(ratio * ratio - 1);
    solve = (t) => {
      const envelope = Math.exp(-ratio * undamped * t);
      const ft = Math.min(angular * t, 300);
      return (
        to -
        (envelope *
          ((-velocity + ratio * undamped * delta) * Math.sinh(ft) +
            angular * delta * Math.cosh(ft))) /
          angular
      );
    };
  }

  return {
    at: solve,
    // 1ms 중심차분. `solve`는 음수 `t`에서도 매끄러우므로 `t = 0`에서도 잴 수 있다.
    velocityAt: (t) => (solve(t + 1) - solve(t - 1)) / 2,
  };
}
