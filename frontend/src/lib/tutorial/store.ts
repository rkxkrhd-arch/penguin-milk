"use client";

import { create } from "zustand";
import { TOUR_STEPS } from "./steps";

/**
 * 튜토리얼 진행 상태 (S15P21E103-168 · `AGENTS.md §4` — 소유자는 하나다).
 *
 * **UI 상태만 담는다.** 어느 단계인지와 열려 있는지가 전부다. 가리킬 요소의 좌표는 여기
 * 두지 않는다 — 스크롤·리사이즈로 매 프레임 바뀌는 값이라 스토어에 넣으면 렌더가 그만큼
 * 돈다. 오버레이가 직접 재서 자기 안에 든다(`lib/globe/store.ts`가 토픽 건수를 복사하지
 * 않는 것과 같은 이유다).
 */
interface TourState {
  /** 열려 있나. 닫혀 있으면 오버레이는 아무것도 그리지 않는다. */
  open: boolean;
  /** 0부터. `TOUR_STEPS`의 인덱스다. */
  index: number;
  /**
   * 몇 번째 화면 안내인가. 열 때마다 하나 오른다.
   *
   * **오버레이가 지난 회차의 좌표를 물려받지 않게 하는 표시다.** 닫아도 마지막으로 잰 값은
   * 남는데, 다시 열면 그 자리에서 1단계로 미끄러져 "엉뚱한 데서 출발하는" 것으로 보인다.
   * 회차가 다르면 없는 값으로 친다.
   */
  run: number;
  /**
   * 사람이 직접 열었다 — 전역 내비의 화면 안내 버튼이 부른다(레일 · 탭 바).
   *
   * **묻는 자리를 건너뛰고 첫 단계에서 시작한다.** 아이콘을 누른 사람은 이미 보기로 정했는데
   * 거기서 "둘러볼까요?"를 한 번 더 물으면, 방금 누른 것이 무엇이었는지 되묻는 셈이다.
   */
  start: () => void;
  /**
   * 저절로 열렸다 — 처음 온 방문자에게 오버레이가 부른다(FR-043).
   *
   * `start`와 갈리는 것은 **시작하는 자리 하나뿐이다.** 이쪽은 묻는 자리(`gate`)에서 열려
   * 무엇인지 알리고 볼지를 먼저 묻는다.
   */
  offer: () => void;
  /**
   * 다음 단계로. **마지막에서 부르면 닫는다.**
   *
   * <p><b>몇 개가 마지막인지를 부르는 쪽이 알려 준다.</b> 단계 수가 로그인 여부로 갈리기
   * 때문이다(`tourSteps` · 001 FR-043b) — 여기서 `TOUR_STEPS.length`를 직접 세면 비로그인
   * 방문자가 <b>도달할 수 없는 단계에서</b> 안내가 끝나기를 기다리게 되고, 랭킹에서 누른
   * `시작하기`가 아무 일도 하지 않는다. 스토어에 로그인 상태를 복사해 두지 않는 것은
   * 좌표를 두지 않는 것과 같은 이유다(위 주석).
   */
  next: (stepCount: number) => void;
  /**
   * 그 단계로 건너뛴다 — 사용자가 화면을 옮겨 뒷단계에 도착했을 때 오버레이가 부른다.
   *
   * **뒤로는 가지 않는다.** 종목 상세까지 갔다가 지구본으로 돌아온 사람을 1단계로 되돌리면
   * 본 것을 또 보게 된다. 앞으로만 따라간다.
   */
  goTo: (index: number) => void;
  /** 건너뛰기와 마지막 단계의 "시작하기"가 같은 것을 부른다 — 결과가 같다. */
  close: () => void;
}

/** 저절로 열어 준 적이 있다는 표시. 값은 뜻이 없고 있느냐 없느냐만 본다. */
const OFFERED_KEY = "tour:offered";

/**
 * 이 세션에서 이미 저절로 열어 줬는가 (FR-043).
 *
 * <p><b>세션에 적는 이유는 새로고침이다.</b> 이 기억을 {@code useRef}로만 들고 있었더니
 * 페이지가 다시 뜰 때마다 처음 값으로 돌아가, 안내를 닫고 새로고침한 사람에게 같은 안내가
 * 또 열렸다 — 스펙이 "닫은 뒤에는 다시 열리지 않는다"고 한 바로 그 자리다.
 *
 * <p><b>{@code sessionStorage}인 것은 스펙이 정한 범위다.</b> 기억은 세션 안에만 두고,
 * 브라우저를 다시 열면 한 번 더 열리는 것은 1차에서 받아들인 값이다(헌법 V).
 *
 * <p><b>저장이 막힌 브라우저에서는 기억이 없다.</b> 사파리 사생활 보호 모드가 던진다.
 * 그때는 새로고침마다 다시 열리는데, {@code CutInLayer}가 고른 것과 같은 쪽이다 —
 * 안내가 한 번 더 보이는 것이 아예 사라지는 것보다 낫다.
 */
export function tourOffered(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(OFFERED_KEY) !== null;
  } catch {
    return false;
  }
}

/** 저절로 열어 준 순간에 적는다 — 닫을 때가 아니다. 한 번 제안했다는 사실이 기억할 것이다. */
export function markTourOffered(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(OFFERED_KEY, "1");
  } catch {
    // 저장이 막혔다 — 새로고침에 한 번 더 열리는 것이 유일한 손해다.
  }
}

/**
 * 묻는 자리를 지난 **첫 단계**의 인덱스.
 *
 * 1을 박아 두지 않는 것은 묻는 자리를 없애거나 옮기는 변경이 왔을 때 여기가 조용히 어긋나기
 * 때문이다 — 그러면 아이콘을 누른 사람이 2단계부터 보게 되고, 화면은 멀쩡해 보인다.
 * 묻는 자리가 하나도 없으면 0이므로 그때도 맞는 답이 나온다.
 */
const FIRST_STEP = Math.max(
  TOUR_STEPS.findIndex((s) => s.gate !== true),
  0,
);

export const useTourStore = create<TourState>((set) => ({
  // 스스로 열리지 않는다 — 오버레이가 처음 온 방문자에게 `offer`로 열고,
  // 사람이 직접 여는 길(레일·탭 바의 화면 안내)은 `start`다.
  open: false,
  index: 0,
  run: 0,
  start: () => set((s) => ({ open: true, index: FIRST_STEP, run: s.run + 1 })),
  offer: () => set((s) => ({ open: true, index: 0, run: s.run + 1 })),
  next: (stepCount) =>
    set((s) => {
      const last = s.index >= stepCount - 1;
      // 마지막에서 `next`가 오면 닫는다. 인덱스를 범위 밖으로 올리면 오버레이가
      // 없는 단계를 찾다가 조용히 빈 화면을 덮는다.
      return last ? { open: false, index: 0 } : { index: s.index + 1 };
    }),
  goTo: (index) => set((s) => (index > s.index ? { index } : {})),
  close: () => set({ open: false, index: 0 }),
}));
