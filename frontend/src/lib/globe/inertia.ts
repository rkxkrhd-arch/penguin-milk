/**
 * 드래그 관성 (T018 · FR-002 · research.md R-03).
 *
 * 지구본을 돌리고 놓으면 곧바로 멈추지 않고 미끄러지다 선다. 손으로 굴린 지구본의 감각이고,
 * `screens.md §5 S1`이 요구하는 유일한 지구본 상호작용이다.
 *
 * **React 상태를 쓰지 않는다.** 60fps × `setState`는 초당 60번 리렌더다 — 엔진(rAF 루프)이
 * 이 객체를 직접 읽고 캔버스만 다시 그린다(AGENTS.md §4는 서버 상태 얘기이고,
 * 여기는 애초에 렌더 트리에 올릴 값이 아니다).
 */

/** 놓은 뒤 멈추기까지 (FR-002 "약 0.8초"). */
const DECAY_MS = 800;

/** 이보다 느려지면 멈춘 것으로 본다. deg/s. */
const STOP_THRESHOLD = 1;

/** 이만큼 안쪽으로 움직였으면 클릭으로 본다. CSS 픽셀. */
export const DRAG_SLOP_PX = 5;

/** 이보다 오래 누르고 있었으면 드래그로 본다. ms. */
export const TAP_MAX_MS = 300;

export interface Inertia {
  /** 포인터를 눌렀다 — 돌던 관성을 즉시 세운다. */
  grab(): void;
  /** 포인터를 놓았다. @param velocityDegPerSec 마지막 순간의 각속도 */
  release(velocityDegPerSec: number): void;
  /** 프레임 하나만큼 시간을 흘린다. @param dtMs 지난 프레임과의 실제 간격 */
  advance(dtMs: number): void;
  /** 이번 프레임에 회전할 각도(도)를 꺼낸다. 꺼내면 0으로 비운다. */
  takeDelta(): number;
  isSpinning(): boolean;
}

export function createInertia(): Inertia {
  let velocity = 0; // deg/s (부호 = 방향)
  /**
   * 놓는 순간의 속력으로 정한 **등감속량**(deg/s per ms).
   * 매 프레임 "현재 속도의 몇 %"를 깎으면 지수 감쇠라 0에 닿지 않고,
   * 임계값에 걸릴 때까지 도는 시간이 프레임 레이트에 따라 달라진다.
   * 놓는 순간 기울기를 고정하면 항상 정확히 DECAY_MS에 선다.
   */
  let decelPerMs = 0;
  let pending = 0; // 아직 안 꺼낸 회전량(도)

  return {
    grab() {
      velocity = 0;
      decelPerMs = 0;
      pending = 0;
    },

    release(velocityDegPerSec: number) {
      velocity = velocityDegPerSec;
      decelPerMs = Math.abs(velocityDegPerSec) / DECAY_MS;
    },

    /**
     * **감속은 경과 시간 기반이다.** 프레임마다 고정 비율을 곱하면(`v *= 0.95`)
     * 120Hz에서 두 배 빨리 감속해 절반 시간에 멈춘다 — 같은 제스처가 기기마다
     * 다른 거리를 도는 셈이다. 등감속이면 프레임 레이트와 무관하게 DECAY_MS에 선다.
     */
    advance(dtMs: number) {
      if (velocity === 0) return;
      const start = velocity;
      const speed = Math.abs(start) - decelPerMs * dtMs;
      velocity = speed <= STOP_THRESHOLD ? 0 : Math.sign(start) * speed;
      // 이 구간의 평균 속도로 적분한다 — 시작 속도만 쓰면 120Hz에서 더 멀리 간다.
      pending += (((start + velocity) / 2) * dtMs) / 1000;
    },

    takeDelta() {
      const delta = pending;
      pending = 0;
      return delta;
    },

    isSpinning() {
      return velocity !== 0;
    },
  };
}

/**
 * 이 포인터 동작이 클릭인가 드래그인가 (spec.md Edge Case).
 *
 * **둘 다 만족해야 클릭이다.** 거리만 보면 지구본을 잡아 세워 둔 뒤 놓을 때
 * 국가가 선택되고, 시간만 보면 빠르게 휙 돌린 동작이 클릭이 된다.
 */
export function isTap({ movedPx, heldMs }: { movedPx: number; heldMs: number }): boolean {
  return movedPx <= DRAG_SLOP_PX && heldMs <= TAP_MAX_MS;
}
