/**
 * 국가 정면 회전 (T046 · FR-006 · research.md R-03).
 *
 * 국가를 클릭하면 그 나라가 화면 정면으로 온다. 순수 함수라 DB도 캔버스도 모른다 —
 * 엔진이 매 프레임 `advance`를 부르고 `rotation()`을 읽어 투영에 넣는다.
 *
 * **커브를 CSS로 못 쓴다.** 캔버스 안의 회전이라 `transition`이 걸리지 않아
 * `cubic-bezier(0.22, 1, 0.36, 1)`(`screens.md §2-8`)을 함수로 옮겼다.
 */

/** 정면 회전에 쓰는 시간 (FR-006 "약 0.6초"). */
export const FOCUS_MS = 600;

/** d3 projection의 `rotate` 값 — `[lambda, phi]`. 정면 경도·위도의 부호 반대다. */
export type Rotation = [number, number];

/**
 * `from`에서 `to`로 가는 **짧은 쪽** 각도 차 (−180, 180].
 *
 * **이게 없으면 지구본이 반대로 거의 한 바퀴 돈다.** 170° → −170°는 실제로 20°만 가면
 * 되는데, 단순히 빼면 −340°가 되어 눈에는 "왜 저쪽으로 돌지?"로 보인다.
 */
export function shortestDelta(from: number, to: number): number {
  let d = (to - from) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * `cubic-bezier(0.22, 1, 0.36, 1)`의 근사 — 빠르게 나갔다 부드럽게 서는 곡선.
 * 정확한 베지어 해를 풀지 않는 이유: 이건 연출이고 눈으로 구분되지 않는다.
 */
function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export interface Focus {
  /** 이 위경도를 정면으로. 진행 중이면 **현재 각도에서** 새로 시작한다. */
  to(lonLat: [number, number]): void;
  /** 클릭 전 회전으로 되돌린다 — 패널을 닫는 동작. */
  restore(): void;
  advance(dtMs: number): void;
  rotation(): Rotation;
  isAnimating(): boolean;
}

export function createFocus(initial: Rotation): Focus {
  let current: Rotation = [...initial];
  /** 클릭 전 회전. 첫 `to` 때만 기억한다 — 국가를 연달아 눌러도 원점은 하나다. */
  let home: Rotation | null = null;

  let start: Rotation = [...initial];
  let deltaLambda = 0;
  let deltaPhi = 0;
  let elapsed = 0;
  let animating = false;

  function retarget(target: Rotation) {
    // **현재 각도에서 새로 시작한다.** 이전 목표를 이어서 가면 마지막 클릭이 무시된 것처럼 보인다.
    start = [...current];
    deltaLambda = shortestDelta(current[0], target[0]);
    deltaPhi = target[1] - start[1]; // 위도는 ±90이라 감기지 않는다
    elapsed = 0;
    animating = deltaLambda !== 0 || deltaPhi !== 0;
  }

  return {
    to(lonLat) {
      if (home === null) home = [...current];
      // 정면에 두려면 회전은 부호 반대다 — d3 정사영의 규약.
      retarget([-lonLat[0], -lonLat[1]]);
    },

    restore() {
      if (home === null) return;
      retarget(home);
      home = null;
    },

    advance(dtMs) {
      if (!animating) return;
      elapsed += dtMs;
      const t = Math.min(elapsed / FOCUS_MS, 1);
      const e = easeOutExpo(t);
      current = [start[0] + deltaLambda * e, start[1] + deltaPhi * e];
      if (t >= 1) {
        // 마지막 프레임은 목표에 정확히 맞춘다 — easing 근사 오차가 남으면
        // 클릭한 나라가 몇 도 비뚤어진 채 선다.
        current = [start[0] + deltaLambda, start[1] + deltaPhi];
        animating = false;
      }
    },

    rotation() {
      return [...current];
    },

    isAnimating() {
      return animating;
    },
  };
}
