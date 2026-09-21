"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { placeTooltip } from "@/components/ui/Tooltip";
import {
  TOUR_AREA,
  TOUR_LABEL,
  tourProgress,
  tourSteps,
  tourTotal,
  type TourArea,
  type TourStep,
} from "@/lib/tutorial/steps";
import { useGlobeStore } from "@/lib/globe/store";
import { useAuth } from "@/lib/session";
import { markTourOffered, tourOffered, useTourStore } from "@/lib/tutorial/store";

/**
 * 구멍이 대상 둘레에 남기는 여백 (px).
 *
 * 딱 맞게 뚫으면 테두리가 대상 위에 얹혀 잘려 보이고, 넓으면 그 틈으로 **어두워지지 않은
 * 배경이 드러나 지저분하다.** 8에서 내렸다 — 테두리 2px를 빼면 2px만 남는 선이다.
 */
const HALO = 4;

/**
 * 바깥을 얼마나 덮나 (%).
 *
 * **가리키는 곳 말고도 보여야 한다.** 이 서비스의 첫 화면은 지구본이고, 그것을 눌러 보라고
 * 하면서 지구본을 어둠에 묻으면 말과 화면이 어긋난다. 45%에서 내렸다 — 대비는 남기되
 * 뒤가 무엇인지는 계속 읽히는 선이다.
 */
const DIM = 22;

/** 어둠 한 겹의 색. 구멍이 있는 층과 없는 층이 같은 값을 써야 전환이 끊기지 않는다. */
const DIM_COLOR = `color-mix(in srgb, var(--color-ink) ${DIM}%, transparent)`;

/** 빛이 켜지고 말풍선이 뜨기까지의 사이 (ms). 한 박자 — 없으면 단계가 통째로 갈아 끼워진다. */
const BUBBLE_BEAT_MS = 260;

/**
 * 과거 모의투자 **세션 주차 화면**의 주소 — `/replay/42`.
 *
 * 마지막 단계가 스스로 닫히는 신호다(`waitFor: "replayStarted"`). 숫자 하나로 끝나는 것만
 * 잡으므로 채점표(`/replay/runs/{runId}`)와 시나리오 목록(`/replay`)은 걸리지 않는다 —
 * 지난 회차의 결과를 열어 본 것을 "구간을 골랐다"로 세면 안내가 엉뚱한 때 닫힌다.
 */
const REPLAY_SESSION_PATH = /^\/replay\/\d+$/;

/**
 * 대상이 붙기를 몇 프레임까지 기다리나.
 *
 * 60fps에서 약 2초다. 그 안에 안 붙으면 그 화면에는 대상이 없는 것이고(데이터가 비었거나
 * 앵커가 사라졌거나), 계속 찾아 봐야 배터리만 쓴다.
 */
export const SEEK_FRAMES = 120;

/**
 * 이 링크가 그 구역으로 가나.
 *
 * `onNext`가 누를 링크를 고르는 데 쓰고, **강조한 자리가 비었는지 판정하는 데도** 쓴다
 * (같은 질문이므로 한 함수여야 한다 — 갈라지면 버튼은 갈 곳이 있다고 보고 문구는 없다고 본다).
 */
function linkGoesTo(link: HTMLAnchorElement, area: TourArea): boolean {
  try {
    // 쿼리까지 본다 — 종목 상세는 이제 `?company=`로 구분된다(`TOUR_AREA.stock`).
    const url = new URL(link.href, window.location.origin);
    return TOUR_AREA[area](url.pathname, url.searchParams);
  } catch {
    return false;
  }
}

/**
 * 가리킬 요소를 찾는다 — **같은 이름이 둘이면 화면에 실제로 서 있는 쪽이다.**
 *
 * <p>`data-tour` 하나가 <b>DOM에 두 번 있는 것이 정상인 경우</b>가 있다. 폭에 따라 한쪽만
 * 보이는 짝이 그렇다: 화면 안내 입구는 좌측 레일(`hidden sm:flex`)과 하단 탭 바(`sm:hidden`)에
 * 하나씩 있고, 주문 패널(`hidden lg:block`)과 모바일 주문 바(`lg:hidden`)도 그 관계다.
 *
 * <p><b>`querySelector` 하나로는 그 짝을 가릴 수 없다.</b> 숨긴 쪽도 DOM에는 남아 있으므로
 * 문서 순서로 먼저 나온 것이 잡히고, `display:none`인 요소의 좌표는 전부 0이다 — 스포트라이트가
 * 화면 왼쪽 위 구석의 0×0을 뚫는다. 대비책(`fallback`)도 이때는 돌지 않는다. 주 대상이
 * "없는" 것이 아니라 "안 보이는" 것이기 때문이다.
 *
 * <p>그래서 <b>레이아웃이 있는 것</b>(`getClientRects()`가 비지 않은 것)을 먼저 고르고, 주
 * 대상과 대비책을 한 줄로 이어 같은 기준으로 본다.
 *
 * <p>⚠️ <b>아무것도 배치되지 않았으면 첫 번째를 돌려준다.</b> jsdom에는 레이아웃 엔진이 없어
 * 모든 요소의 `getClientRects()`가 비어 있다 — 여기서 `null`을 돌려주면 테스트에서는 이 오버레이가
 * 영영 대상을 못 찾는다. 브라우저에서는 보이는 것이 하나라도 있으면 이 가지로 오지 않는다.
 */
function findTarget(target: string, fallback?: string): HTMLElement | null {
  const named = (name: string) => [
    ...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`),
  ];
  const all = fallback === undefined ? named(target) : [...named(target), ...named(fallback)];
  return all.find((el) => el.getClientRects().length > 0) ?? all[0] ?? null;
}

/**
 * 대상의 위치가 몇 프레임 같아야 "자리를 잡았다"로 보나.
 *
 * 3프레임(60fps에서 50ms)이면 늦게 오는 쿼리가 밀어내는 것과 진짜 정지를 가른다. 1로 두면
 * 두 번 연속 같은 값이 우연히 나올 수 있고, 크게 잡으면 나타나기까지가 길어 보인다.
 *
 * **시간이 아니라 이것으로 판정한다.** 고정 지연(예전의 1.1초)은 빠른 화면에서는 쓸데없이
 * 기다리고 느린 화면에서는 모자란다.
 */
const STEADY_FRAMES = 3;

/** 눌리면 화면이 흐르는 키들. 잠근 단계에서 막는다. */
const SCROLL_KEYS = new Set([
  " ",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);

/**
 * 화면이 미끄러지는 시간 (ms).
 *
 * 브라우저의 `scrollIntoView({ behavior: "smooth" })`는 **시간을 정할 수 없어** 직접 민다.
 *
 * **이 시간 동안 빛은 가만히 있는다.** 측정 루프가 도착 전까지 멈춰 있어서(아래 effect)
 * 스포트라이트가 대상을 쫓아가지 않는다. 그래서 화면에서는 *빛이 대상을 찾아가는* 것이 아니라
 * **가리킬 것이 빛 아래로 들어오는** 것으로 보인다 — 사용자가 볼 곳은 처음부터 끝까지 한 자리다.
 */
const GLIDE_MS = 600;

/**
 * 말풍선의 겉모습. 들어오는 것과 물러나는 것이 **한 글자도 다르지 않아야** 한다 — 어느 한쪽만
 * 고치면 물러나는 순간 상자가 다른 모양으로 바뀐다.
 *
 * `glass`를 쓰지 않는다. 반투명(85%)이라 딤 위에 얹히면 그 어둠을 받아 더 어두워지고, 본문
 * (`ink-dim`)의 대비가 `screens.md §2-9`의 AA 기준 아래로 떨어질 수 있다. 말풍선은 딤 위에 서는
 * 유일한 표면이므로 여기만 **불투명한 `void-lit`**(배경 광원의 밝은 쪽, #0d1430)을 쓴다 — 그 위
 * `ink-dim` 7.72:1 · `ink-faint` 5.56:1(-224). 라이트 때는 같은 이유로 불투명 흰색이었다.
 */
const BUBBLE_SKIN =
  "fixed max-w-[340px] rounded-xl border border-glass-border bg-void-lit p-5 shadow-lg";

/**
 * 물러나는 한 벌을 붙들어 두는 시간 (ms).
 *
 * 말풍선은 마운트하자마자 0.24초에 걸쳐 가라앉고, 스포트라이트는 <b>새 빛이 켜질 때</b>
 * 0.28초에 걸쳐 녹는다. 그 "켜질 때"가 언제인지는 대상이 얼마나 빨리 붙느냐에 달려 있어서
 * 미리 알 수 없으므로, 넉넉히 잡아 두고 끝나면 치운다. 다 녹은 뒤에는 투명하므로 남아 있어도
 * 보이지 않는다.
 */
const LEAVE_MS = 600;

/**
 * "이미 다 보인다"고 인정하는 가장자리 여백 (px).
 *
 * 대상이 화면 위아래 끝에 아슬아슬하게 걸쳐 있으면 보이긴 해도 읽히지 않는다. 이만큼은
 * 안쪽에 들어와 있어야 그 자리를 가리켜도 자연스럽다.
 */
const VIEW_MARGIN = 24;

/**
 * 대상이 화면 안에 넉넉히 들어와 있나.
 *
 * <b>들어와 있으면 밀지 않는다.</b> 미는 동안에는 구멍을 닫아 두므로(아래 렌더) 화면이
 * 통째로 어두워지는데, 이미 보이는 것을 가운데로 옮기자고 그 암전을 {@link GLIDE_MS}만큼
 * 치르는 것은 손해다. 4단계(참고 지표)와 5단계(주문 패널)가 그렇다 — 둘 다 이미 화면에
 * 있어서, 건너뛰면 암전이 한두 프레임으로 줄고 구멍이 그냥 옮겨 열리는 것처럼 보인다.
 *
 * 화면보다 큰 대상은 어차피 다 담기지 않으므로 여기서 걸러져 가운데로 간다.
 */
function inView(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.top >= VIEW_MARGIN && rect.bottom <= window.innerHeight - VIEW_MARGIN;
}

/**
 * 화면을 `to`까지 부드럽게 민다. 되돌려 주는 함수를 부르면 도중에 멈춘다.
 *
 * 감속 곡선은 `globals.css`의 `--ease-out-expo`(`cubic-bezier(0.22, 1, 0.36, 1)`)와 같은
 * 성격이다 — 처음에 붙고 끝에서 길게 놓는다. 화면마다 다른 커브를 쓰면 같은 서비스로
 * 안 느껴진다.
 */
function glide(to: number, done: () => void): () => void {
  const from = window.scrollY;
  const distance = to - from;

  // 갈 데가 없으면 애니메이션을 만들지 않는다 — 한 프레임 헛돌고 끝나는 대신 바로 넘긴다.
  if (Math.abs(distance) < 1) {
    done();
    return () => {};
  }

  const startedAt = performance.now();
  let frame = requestAnimationFrame(function tick(now) {
    const t = Math.min(1, (now - startedAt) / GLIDE_MS);
    window.scrollTo(0, from + distance * (1 - Math.pow(1 - t, 5)));
    if (t < 1) frame = requestAnimationFrame(tick);
    else done();
  });

  return () => cancelAnimationFrame(frame);
}

/** 요소를 화면 한가운데 두려면 어디까지 내려야 하나. 문서 밖으로는 나가지 않는다. */
function centerOf(el: Element): number {
  const rect = el.getBoundingClientRect();
  const wanted = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2;
  const most = document.documentElement.scrollHeight - window.innerHeight;
  return Math.max(0, Math.min(wanted, most));
}

/** 한 프레임에 재서 그리는 것 전부. 셋이 함께 바뀌므로 상태도 하나다. */
interface Frame {
  /** 몇 번째 화면 안내에서 잰 것인가. 지난 회차 값은 쓰지 않는다. */
  readonly run: number;
  /** 어느 단계의 대상을 잰 것인가. 단계가 넘어가면 옛 좌표를 쓰지 않기 위해 함께 든다. */
  readonly target: string;
  readonly spot: { left: number; top: number; width: number; height: number };
  readonly bubble: { left: number; top: number };
}

/**
 * 튜토리얼 오버레이 (S15P21E103-168).
 *
 * <p>화면을 덮고 <b>한 곳만 밝게 남긴 뒤</b> 그 옆에 말풍선을 붙인다. 사용자는 읽고 넘긴다.
 *
 * <h4>어떻게 뚫는가 — 대상의 z를 올리지 않는다</h4>
 *
 * <p>흔한 방법은 가리킬 요소를 오버레이 위로 끌어올리는 것인데, 그러면 그 요소의 부모가
 * 만든 쌓임 맥락·{@code overflow}·{@code backdrop-filter}에 전부 걸린다. 여기서는 <b>대상
 * 자리에 놓은 빈 상자에 아주 넓은 {@code box-shadow}를 준다</b> — 그림자가 바깥 전체를 덮으므로
 * 상자 안쪽만 원래 밝기로 남는다. 대상은 손대지 않으므로 어느 화면에 붙여도 같게 동작한다.
 *
 * <h4>재는 것은 effect가 아니라 프레임 루프다</h4>
 *
 * <p>대상은 <b>늦게 붙고 스스로 움직인다</b> — 스켈레톤이 실제 내용으로 바뀌고, 지구본 아래
 * 칩 줄은 데이터가 오면 폭이 변한다. {@code scroll}·{@code resize}만 들으면 그 움직임을 놓친다.
 *
 * <p>그래서 좌표·자리 계산을 <b>{@code requestAnimationFrame} 하나에 모았다.</b> effect 본문에서
 * {@code setState}를 부르지 않으므로 렌더가 연쇄하지 않는다({@code AGENTS.md §8} ·
 * {@code react-hooks/set-state-in-effect}). 값이 그대로면 같은 객체를 돌려주어 렌더도 돌지 않는다.
 *
 * <h4>클릭을 가로채지 않는다</h4>
 *
 * <p>덮는 상자는 {@code pointer-events-none}이고 말풍선만 되살린다({@code AGENTS.md §7}).
 * 오버레이가 투명한 부분까지 클릭을 먹으면 본문 링크와 텍스트 선택이 전부 죽는다.
 *
 * <p>⚠️ <b>z는 {@code #tour-root}가 갖는다.</b> 여기서 임의 z를 걸지 않는다 —
 * {@code screens.md §3}의 표 밖에서 층을 만들면 컷인이 다이얼로그 밑으로 가는 식의 사고가 난다.
 */
export function TutorialOverlay() {
  const open = useTourStore((s) => s.open);
  const index = useTourStore((s) => s.index);
  const next = useTourStore((s) => s.next);
  const offer = useTourStore((s) => s.offer);
  const goTo = useTourStore((s) => s.goTo);
  const close = useTourStore((s) => s.close);
  const run = useTourStore((s) => s.run);

  const pathname = usePathname();
  /*
   * 종목 상세는 이제 경로가 아니라 `?company=`로 구분된다(`TOUR_AREA.stock`) — 4·5단계가
   * 그 판정에 매달려 있다.
   *
   * ⚠️ **`Suspense` 경계는 `app/layout.tsx`가 갖는다.** 이 오버레이는 전역 셸이라 경계 없이
   * `useSearchParams`를 쓰면 정적으로 미리 그려지던 화면이 전부 클라이언트 렌더로
   * 내려간다(`AGENTS.md §8`).
   */
  const params = useSearchParams();
  const router = useRouter();

  /*
   * **처음 온 사람에게는 저절로 열린다.**
   *
   * 로그인하지 않은 방문자가 그 대상이다 — 계정을 만들지 정하기 전에 무엇을 하는 곳인지
   * 먼저 보여 준다. 로그인한 사람은 이미 한 바퀴 돈 사람이므로 열지 않고, 다시 보고 싶으면
   * 전역 내비의 "화면 안내"로 연다 — 레일 아래쪽의 줄과 하단 탭 바다.
   *
   * ⚠️ **여는 것과 보이는 것이 갈린다.** 2026-09-09부터 첫 화면은 랜딩(S12)이고 1단계가 사는
   * 구역은 `/news`다(010 FR-001). 그래서 방문자가 도착하는 순간 이 투어는 <b>열리지만 아무것도
   * 그리지 않고</b>(`active`가 거짓이라 아래 effect가 전부 이른 반환을 한다), 지구본에 들어서는
   * 순간 그 자리에서 모습을 드러낸다. **소개는 랜딩이 하고 안내는 앱 안에서 시작한다** —
   * 랜딩 위에 딤을 얹으면 아무것도 누르지 않은 방문자의 화면을 가리는 셈이다(001 FR-007).
   *
   * **한 번만 연다.** 닫은 사람에게 화면을 옮길 때마다 다시 들이밀면 그건 안내가 아니라
   * 방해다. **새로고침도 화면을 옮기는 것과 같다** — 이 기억을 `useRef`로만 들었더니
   * 페이지가 다시 뜰 때마다 처음 값으로 돌아가 같은 안내가 또 열렸다. 그래서 세션에
   * 적는다(`tourOffered`).
   *
   * **적는 시점은 여기가 아니다.** 위의 갈림 때문이다 — 랜딩에 도착하면 열리기만 하고
   * 아무것도 그려지지 않는데, 그 순간 적으면 화면을 한 번도 못 본 사람에게 "봤다"는 기억이
   * 남는다. 그 사람이 `/news`를 새로 불러 들어오면 스토어는 비어 있고 세션 기억은 남아 있어
   * **1단계를 영영 놓친다.** 그래서 한 단계라도 실제로 그려진 뒤에 적는다(아래).
   *
   * **ref를 함께 남기는 것은 저장이 막힌 브라우저 때문이다.** 거기서는 세션 기억이 비므로,
   * 이 화면이 살아 있는 동안 다시 열리는 것을 ref가 막는다.
   */
  const { authenticated, isLoading: authLoading } = useAuth();
  /*
   * **이 사람이 실제로 도는 단계들** (001 FR-043b). 과거 모의투자 단계는 로그인한 사람에게만
   * 붙는다 — 비로그인 방문자에게 보이면 `RequireAuth`가 되돌려 안내가 막다른 길이 된다.
   *
   * 걸러지는 단계가 배열 뒤쪽에만 있어 **앞의 인덱스는 두 경우가 같다**(`tourSteps`). 그래서
   * 도는 중에 로그인 상태가 바뀌어도 보고 있던 단계가 딴 것으로 바뀌지 않는다.
   */
  const steps = useMemo(() => tourSteps(authenticated), [authenticated]);
  const step = steps[index];
  const offered = useRef(false);

  useEffect(() => {
    if (authLoading || authenticated || offered.current || tourOffered()) return;
    offered.current = true;
    // **`start`가 아니라 `offer`다** — 저절로 열린 사람은 아직 보기로 정하지 않았으므로
    // 무엇인지 알리고 묻는 자리에서 연다(FR-043a). 아이콘을 직접 누른 사람만 `start`다.
    offer();
  }, [authLoading, authenticated, offer]);
  /*
   * **사용자가 앞선 화면에 도착하면 그 단계로 따라간다.** 브리핑에서 토픽 카드를 누르면
   * `/topics/…`로 가는데, 그 이동을 투어가 시키지 않았어도 3단계로 넘어가야 한다.
   *
   * 지금 인덱스보다 **뒤에 있는** 단계 중 이 화면에 맞는 첫 번째를 찾는다. 뒤로는 가지
   * 않는다(`goTo`가 막는다) — 종목까지 갔다가 지구본으로 돌아온 사람을 1단계로 되돌리면
   * 본 것을 또 보게 된다.
   */
  useEffect(() => {
    if (!open || step === undefined) return;
    // **지금 단계가 이 화면에 살아 있으면 건드리지 않는다.** 이 가드가 없으면 같은 구역에
    // 여러 단계가 있을 때(종목 상세의 지표·주문) 도착하자마자 그 구역의 마지막까지 밀려
    // 중간 단계를 통째로 건너뛴다. 따라가기는 **다른 화면에 발이 묶였을 때만** 하는 일이다.
    if (TOUR_AREA[step.area](pathname, params)) return;
    const ahead = steps.findIndex((s, i) => i > index && TOUR_AREA[s.area](pathname, params));
    if (ahead >= 0) goTo(ahead);
  }, [open, step, steps, index, pathname, params, goTo]);

  const upcoming = step === undefined ? undefined : steps[index + 1];
  /** 다음 단계가 **다른 화면**에 사는가. 그때만 "갈 링크"라는 개념이 성립한다. */
  const crosses = step !== undefined && upcoming !== undefined && upcoming.area !== step.area;

  // 단계가 사는 화면이 아니면 그리지 않는다. 도중에 딴 데로 가면 엉뚱한 곳을 가리키느니
  // 조용히 비켜서는 편이 낫다.
  const active = open && step !== undefined && TOUR_AREA[step.area](pathname, params);

  /*
   * **강조한 자리가 비어 있는가.** 대상이 <b>없는</b> 것과 <b>비어 있는</b> 것은 다르다 —
   * 브리핑 패널은 그 나라의 토픽이 0건이어도 그려지므로 빛은 제대로 켜지는데 안에 누를 것이
   * 없다(S15P21E103-190).
   *
   * 판정은 `onNext`가 쓰는 것과 **같은 질문**이다: 다음 구역으로 가는 링크가 있는가.
   * 그래서 `linkGoesTo`를 함께 쓴다.
   *
   * <b>몇 번 더 본다.</b> 카드는 조회가 도착한 뒤에 붙으므로 한 번만 보면 아직 안 온 것을
   * 비었다고 판정한다. 붙으면 그 다음 관찰에서 풀린다.
   */
  const [stranded, setStranded] = useState(false);
  /*
   * ⚠️ **effect 몸통에서 `setState`를 부르지 않는다**(`AGENTS.md §8`). 판정은 DOM을 읽어야
   * 알 수 있으므로 렌더 뒤로 미루고, 이 파일의 측정 루프가 이미 쓰는 방식대로 프레임
   * 콜백에서만 값을 넣는다.
   */
  useEffect(() => {
    if (!active || !crosses || step === undefined || upcoming === undefined) {
      const clear = requestAnimationFrame(() => setStranded(false));
      return () => cancelAnimationFrame(clear);
    }
    const area = upcoming.area;
    const look = () => {
      // 보이는 쪽을 본다 — 숨은 짝 안의 링크를 세면 "갈 곳이 있다"가 거짓이 된다(`findTarget`).
      const scope = findTarget(step.target, step.fallback);
      // 대상이 아직 없으면 "비었다"가 아니다 — 그건 `fallback`과 탐색 루프가 맡는다.
      if (scope === null) return;
      const links = [...scope.querySelectorAll<HTMLAnchorElement>("a[href]")];
      setStranded(!links.some((l) => linkGoesTo(l, area)));
    };
    const first = requestAnimationFrame(look);
    const id = window.setInterval(look, 400);
    return () => {
      cancelAnimationFrame(first);
      window.clearInterval(id);
    };
  }, [active, crosses, step, upcoming, pathname, run]);

  /** 비었을 때 쓸 문구와 대상. 없으면 평소대로 간다. */
  const emptyCopy = active && crosses && stranded ? step?.whenEmpty : undefined;

  // 비어 있어도 **대상은 옮기지 않는다.** 빈 안내 문장이 그 안에 적혀 있고, 빛이 딴 데로
  // 가면 단계가 뒤로 돌아간 것처럼 보인다(`steps.ts`의 `whenEmpty`).
  const target = active ? step.target : null;
  const placement = active ? (step.placement ?? "top") : "top";
  const locked = active && step.lockScroll === true;
  const fallback = active ? step.fallback : undefined;

  /*
   * **한 단계라도 그려졌으면 세션에 적는다** (FR-043 · 010 FR-019 · US6 시나리오 1a).
   *
   * 여는 자리에서 적지 않는 이유는 위에 있다. `active`는 단계가 사는 구역에 **실제로**
   * 들어섰을 때만 참이므로, 랜딩에서 열린 채 기다리는 동안에는 적히지 않는다.
   *
   * 같은 값으로 여러 번 불려도 상관없다 — 세션에 있는지 없는지만 보는 표시라 덮어써도
   * 결과가 같다. 여기서 회차나 단계를 세지 않는 것도 그래서다.
   */
  useEffect(() => {
    if (active) markTourOffered();
  }, [active]);

  const bubbleRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  /*
   * **잠근 단계에서는 다 재고 나면 멈춘다.**
   *
   * 프레임 루프는 대상이 움직일 수 있기 때문에 도는 것인데, 화면을 잠그면 더는 움직이지
   * 않는다. 그런데도 계속 재면 소수점 아래 흔들림이 그대로 말풍선 좌표가 되어 상자가
   * 자잘하게 떨린다. 얼려 두면 그 떨림이 사라지고 루프도 놀지 않는다.
   *
   * 어느 단계에서 얼었는지를 함께 든다 — 단계가 바뀌면 값이 어긋나 저절로 다시 돈다.
   */
  const [readyFor, setReadyFor] = useState<string | null>(null);
  /** 말풍선이 앉아도 되는 단계. 빛보다 `BUBBLE_BEAT_MS`만큼 늦다. */
  const [bubbleFor, setBubbleFor] = useState<string | null>(null);

  /*
   * **물러나기를 이미 마친 단계.**
   *
   * 이것이 없으면 <b>물러난 것이 되살아난다.</b> 물러나는 한 벌은 "마지막으로 앉은 말풍선이
   * 지금 단계와 다르다"에서 나오는데, 그 조건은 다음 단계가 앉을 때까지 계속 참이다. 그 사이에
   * 오버레이가 한 번 접혔다 펴지면(다른 화면으로 나갔다 돌아오면 `active`가 그렇게 된다)
   * 같은 한 벌이 새로 태어나 처음부터 다시 물러난다 — **지나간 말풍선이 다시 떠올랐다 사라진다.**
   *
   * 한 번 끝난 것은 여기 적어 두고 두 번 만들지 않는다. 회차까지 함께 적는 것은, 화면 안내를
   * 다시 열면 같은 단계를 또 지나가기 때문이다.
   */
  const [sunk, setSunk] = useState<string | null>(null);
  const markSunk = useCallback((id: string) => setSunk(id), []);

  /**
   * **끝내 찾지 못한 단계** (2026-09-17).
   *
   * <p>⚠️ <b>이것이 없으면 딤만 남는 화면이 된다.</b> 아래 탐색 루프는 {@link SEEK_FRAMES}를 다
   * 쓰고도 대상이 없으면 <b>조용히 멈춘다</b> — `setFrame`이 불리지 않으므로 `measured`는 영원히
   * `null`이고, 렌더는 그 상태를 "아직 재는 중"으로 읽어 <b>구멍 없는 어둠</b>을 계속 칠한다.
   * 그 어둠은 화면 전환의 몇 프레임을 메우라고 만든 것인데, 대상이 아예 없으면 걷히지 않는다.
   *
   * <p>실제로 오너가 *"뉴스에서 다른 페이지로 가면 지구본과 컨텐츠 사이에 오버레이가 생긴다"*로
   * 이것을 보았다. 화면 전체가 `ink` 22%로 덮여 바탕이 `#08090c`에서 `#383a3d`로 뜬 상태였고,
   * 정작 말풍선은 `invisible`이었다 — <b>안내는 없고 어둠만 있는</b> 화면이다.
   *
   * <p><b>회차와 단계를 함께 담으므로 되돌릴 필요가 없다.</b> 단계가 바뀌면 값이 저절로 어긋나
   * 어둠이 돌아온다 — effect에서 `null`로 지우면 `set-state-in-effect`가 잡는 연쇄 렌더가 되고,
   * 지우는 시점과 다시 찾는 시점이 어긋나면 어둠이 한 번 깜빡인다. `sunk`가 같은 꼴이다.
   */
  const [lost, setLost] = useState<string | null>(null);

  useEffect(() => {
    /*
     * **도착하기 전에는 돌지 않는다.** 단계가 바뀌자마자 새 대상을 재기 시작하면, 스포트라이트가
     * 스크롤이 뛰기 **전** 좌표로 출발했다가 뛴 **뒤** 좌표로 방향을 바꾼다 — 그것이 "박스를
     * 따라가는" 것으로 보인다. 도착 시점에 `arrive()`가 한 번 재고, 빛은 거기로 한 번만 간다.
     *
     * 도착한 뒤에는 잠그지 않는 단계에서만 계속 돈다 — 거기서는 사용자가 스크롤할 수 있어
     * 대상이 실제로 움직인다.
     */
    if (target === null || readyFor !== target || locked) return;

    let id = 0;
    const tick = () => {
      id = requestAnimationFrame(tick);

      const el = findTarget(target, fallback);
      const spot = el?.getBoundingClientRect();
      const panel = bubbleRef.current?.getBoundingClientRect();
      if (!spot || !panel) return;

      const bubble = placeTooltip(
        spot,
        panel,
        { width: window.innerWidth, height: window.innerHeight },
        placement,
      );
      setFrame((prev) => (same(prev, target, spot, bubble) ? prev : { run, target, spot, bubble }));
    };

    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [target, placement, readyFor, locked, fallback, run]);

  /*
   * **어느 단계든 같은 방식으로 자리를 잡는다.**
   *
   *   ① 대상이 자리를 잡을 때까지 기다린다 — 차트·뉴스·지표가 제각각 도착하며 서로를 민다.
   *   ② 화면을 즉시 그 자리로 옮긴다. **그동안 말풍선은 보이지 않는다** — 따라다니게 두면
   *      대상이 밀릴 때마다 함께 움찔거린다. 스포트라이트는 켜 둔다: 딤이 그 상자의 그림자라
   *      끄면 어둠까지 사라져 화면이 툭 끊긴다.
   *   ③ 도착하면 (잠그는 단계는 화면을 잠그고) 최종 좌표를 재서 말풍선을 그 자리에 낸다.
   *
   * **시간이 아니라 "멈췄나"로 넘어간다.** 고정 지연은 빠른 화면에서 쓸데없이 기다리고 느린
   * 화면에서는 모자란다.
   *
   * **잴 값을 여기서 직접 잰다.** 측정 루프가 남긴 마지막 값을 쓰면 그것이 언제 잰 것인지
   * 보장할 수 없다 — 실제로 말풍선 폭을 471로 잡은 옛 측정이 남아 주문 패널에서 139px 떨어진
   * 자리에 붙었다(제자리는 8px 옆이다).
   */
  useEffect(() => {
    if (target === null) return;

    const root = document.documentElement;
    /*
     * 주 대상이 없으면 대비책을 찾는다. 랭킹의 "내 순위" 줄은 로그인해야 생기므로,
     * 비로그인 방문자에게는 표 전체가 대신 강조된다.
     */
    const find = () => findTarget(target, fallback);

    let frame = 0;
    let tries = 0;
    let steady = 0;
    let last = Number.NaN;
    let stopGlide = () => {};
    let beat = 0;

    const arrive = () => {
      if (locked) {
        /*
         * 스크롤바가 사라지며 생기는 폭 변화를 미리 메운다. 안 메우면 잠기는 순간 본문이
         * 오른쪽으로 밀려 스포트라이트와 실제 요소가 어긋난다.
         */
        const gutter = window.innerWidth - root.clientWidth;
        root.style.overflow = "hidden";
        if (gutter > 0) root.style.paddingRight = `${gutter}px`;
      }

      // 한 프레임 뒤에 잰다 — 잠금이 레이아웃에 반영된 다음이어야 한다.
      frame = requestAnimationFrame(() => {
        const spot = find()?.getBoundingClientRect();
        const panel = bubbleRef.current?.getBoundingClientRect();
        if (spot && panel) {
          setFrame({
            run,
            target,
            spot,
            bubble: placeTooltip(
              spot,
              panel,
              { width: window.innerWidth, height: window.innerHeight },
              placement,
            ),
          });
        }
        setReadyFor(target);

        /*
         * **말풍선은 한 박자 뒤에 앉는다.** 빛과 함께 나오면 단계가 "툭" 갈아 끼워진 것처럼
         * 보인다. 먼저 볼 곳이 정해지고 그다음 설명이 오는 순서라야 눈이 따라간다.
         */
        beat = window.setTimeout(() => setBubbleFor(target), BUBBLE_BEAT_MS);
      });
    };

    const waitThenGlide = () => {
      const el = find();
      const top = el?.getBoundingClientRect().top ?? Number.NaN;
      steady = el !== null && top === last ? steady + 1 : 0;
      last = top;

      const giveUp = ++tries > SEEK_FRAMES;
      if (el === null || (steady < STEADY_FRAMES && !giveUp)) {
        if (!giveUp) {
          frame = requestAnimationFrame(waitThenGlide);
          return;
        }
        /*
         * 다 찾아보고도 없다 — **포기했다는 사실을 남긴다.**
         *
         * 여기서 그냥 돌아가면 `measured`가 영원히 `null`이라 렌더가 구멍 없는 어둠을 계속
         * 칠한다(`lost` 선언의 ⚠️ 문단). 이 단계가 이 화면에서는 가리킬 것이 없다는 뜻이므로
         * 어둠도 걷는다 — 가리킬 것이 없는데 덮을 이유도 없다.
         *
         * **투어를 닫지는 않는다.** 대상이 늦게 오는 화면(종목 상세는 차트·뉴스·지표가 제각각
         * 도착한다)에서 닫아 버리면 사용자가 아무것도 안 했는데 안내가 사라진다. 다음 단계로
         * 넘어가거나 화면을 옮기면 이 effect가 다시 돌면서 `lost`가 풀린다.
         */
        if (el === null) setLost(`${run}:${target}`);
        return;
      }

      /*
       * **가리킬 것이 빛 아래로 들어온다.**
       *
       * 화면을 부드럽게 밀되, 그동안 빛은 이전 자리에 가만히 있는다 — 측정 루프가 도착 전까지
       * 멈춰 있기 때문이다. 예전에는 루프가 매 프레임 따라가서 빛이 스크롤을 타고 **쫓아다니는**
       * 것으로 보였다. 지금은 반대다: 사용자가 볼 곳은 한 자리에 고정되고 내용이 그리로 온다.
       *
       * 움직임을 줄여 달라고 한 사람에게는 미끄러뜨리지 않는다 — `globals.css`가 애니메이션
       * 넷을 같은 이유로 멈춘다.
       */
      // 이미 다 보이는 것은 밀지 않는다 — 미는 시간이 그대로 암전이다.
      if (inView(el) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        if (!inView(el)) window.scrollTo(0, centerOf(el));
        arrive();
        return;
      }
      stopGlide = glide(centerOf(el), arrive);
    };
    frame = requestAnimationFrame(waitThenGlide);

    return () => {
      cancelAnimationFrame(frame);
      stopGlide();
      clearTimeout(beat);
      root.style.overflow = "";
      root.style.paddingRight = "";
    };
  }, [target, locked, placement, fallback, run]);

  /*
   * **가리키는 동안 화면이 흘러가지 않게 잡는다** — `lockScroll`을 켠 단계에서만.
   *
   * 스포트라이트는 한 곳을 가리키는데 그 뒤로 화면이 움직이면 상자가 따라 흔들려 어디를
   * 보라는 것인지 흐려진다. 잠그면 **건너뛰기·다음·Escape 셋만** 화면을 바꾼다.
   *
   * `overflow: hidden`(위 effect)이 스크롤바·휠·키를 한꺼번에 막지만, 요소 안의 스크롤
   * 컨테이너와 터치 관성은 그대로 남는다. 그래서 휠·터치도 함께 잡는다.
   *
   * **말풍선 안은 예외다.** 버튼에 포커스가 간 상태의 `Space`까지 막으면 눌리지 않는다 —
   * 잠그려던 것은 화면이 흐르는 일이지 버튼이 아니다.
   *
   * `passive: false`가 아니면 브라우저가 `preventDefault()`를 무시한다 — 스크롤 성능을 위해
   * 휠·터치 리스너를 기본 passive로 다루기 때문이다.
   */
  useEffect(() => {
    if (!locked) return;

    const inBubble = (node: EventTarget | null) =>
      node instanceof Node && bubbleRef.current?.contains(node) === true;

    const hold = (e: Event) => {
      if (inBubble(e.target)) return;
      e.preventDefault();
    };
    const holdKeys = (e: KeyboardEvent) => {
      if (inBubble(e.target) || !SCROLL_KEYS.has(e.key)) return;
      e.preventDefault();
    };

    window.addEventListener("wheel", hold, { passive: false });
    window.addEventListener("touchmove", hold, { passive: false });
    window.addEventListener("keydown", holdKeys);
    return () => {
      window.removeEventListener("wheel", hold);
      window.removeEventListener("touchmove", hold);
      window.removeEventListener("keydown", holdKeys);
    };
  }, [locked]);

  /*
   * **같은 화면 안에서 사용자가 하면 스스로 넘어간다.** 지금 조건은 하나뿐이라
   * `selectedCountry`를 직접 본다 — 늘어나면 그때 `waitFor` 값별로 가른다.
   *
   * ⚠️ **들어올 때 이미 조건이 참이면** 곧바로 넘어가 버린다. 그래서 들어온 시점의 값을
   * 기준으로 "바뀌었는가"를 본다 — 나라를 골라 둔 채 화면 안내를 다시 누른 사람이 1단계를
   * 못 보는 일이 없어야 한다.
   */
  const selectedCountry = useGlobeStore((s) => s.selectedCountry);
  const waitFor = active ? step.waitFor : undefined;
  const entrySelection = useRef(selectedCountry);

  useEffect(() => {
    if (waitFor === undefined) return;
    entrySelection.current = useGlobeStore.getState().selectedCountry;
  }, [waitFor, index]);

  useEffect(() => {
    if (waitFor !== "countrySelected") return;
    if (selectedCountry === null || selectedCountry === entrySelection.current) return;
    next(steps.length);
  }, [waitFor, selectedCountry, next, steps.length]);

  /*
   * **시나리오를 골라 주차 화면으로 옮겨 갔으면 안내가 스스로 닫힌다** (001 FR-043b).
   *
   * 위의 `countrySelected`와 갈리는 것은 **이것이 화면을 건너는 신호**라는 점이다. 그래서
   * `active`를 지난 `waitFor`를 볼 수 없다 — 주차 화면은 `replay` 구역이 아니므로 옮겨 가는
   * 순간 `active`가 거짓이 되고 그 값이 사라진다. 단계의 값을 직접 본다.
   *
   * **닫지 않으면 끝낸 안내가 되살아난다.** 마지막 단계라 따라갈 뒷단계가 없어서, 그냥 두면
   * 스토어는 열린 채 남고 사용자가 시나리오 목록으로 돌아오는 순간 같은 말풍선이 다시 뜬다.
   *
   * ⚠️ **채점표는 세지 않는다.** 시나리오 목록에서 지난 회차를 눌러도 `/replay/runs/…`로
   * 가는데, 그것은 구간을 고른 것이 아니라 결과를 본 것이다. 세션 주소는 숫자
   * 하나다(`replaySessionHref`).
   */
  const awaitingReplay = open && step?.waitFor === "replayStarted";

  useEffect(() => {
    if (!awaitingReplay || !REPLAY_SESSION_PATH.test(pathname)) return;
    next(steps.length);
  }, [awaitingReplay, pathname, next, steps.length]);


  // Escape로 닫는다. 덮는 것에는 빠져나갈 길이 있어야 한다.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  const root = useSyncExternalStore(NO_SUBSCRIBE, getRoot, () => null);

  if (!root || !active || step === undefined) return null;

  // 이번 단계를 아직 재지 않았으면 말풍선은 감춰 두되 **렌더는 한다** — 재려면 DOM에 있어야
  // 한다(`Tooltip`의 `measurePanel`과 같은 사정이다). 스포트라이트는 좌표가 없으면 그리지 않는다.
  /*
   * 이번 단계를 재서 얻은 값인가. **스포트라이트는 이것을 보지 않는다** — 단계가 바뀌는 동안
   * 옛 자리에 남아 있어야 딤이 끊기지 않고, 도착할 때 새 값으로 한 번 미끄러진다.
   * 말풍선만 이 값을 본다.
   */
  const measured = frame?.run === run && frame.target === target ? frame : null;

  /*
   * **말풍선은 도착한 뒤에 보인다** — 모든 단계에서.
   *
   * 그 전에 그리면 늦게 오는 쿼리가 대상을 밀 때마다 말풍선이 따라 움찔거린다. 종목 상세는
   * 차트·뉴스·지표가 제각각 도착해서 그 흔들림이 1초 넘게 이어졌다. 잠깐 늦게 나타나더라도
   * **한 자리에 한 번** 나타나는 편이 낫다.
   *
   * **스포트라이트는 그동안에도 계속 켜 둔다.** 딤은 그 상자의 그림자라, 안 그리면 어둠까지
   * 함께 사라져 화면이 툭 끊긴다. 켜 두면 페이지가 미끄러지는 내내 빛이 대상을 물고 따라가
   * "저기로 가는구나"가 보인다.
   */
  const placed = measured !== null && bubbleFor === target;

  /*
   * **물러나는 말풍선.**
   *
   * `bubbleFor`는 *마지막으로 앉은* 말풍선이 어느 단계 것인지를 든다. 그것이 지금 단계와
   * 어긋나 있는 동안이 곧 "앞 단계는 나갔는데 새 말풍선은 아직 안 앉은" 사이이고, 그 사이에
   * 앞 단계의 사본을 놓아 내려보낸다.
   *
   * 사본인 이유는 진짜 말풍선이 `key` 때문에 단계마다 새로 태어나기 때문이다(아래) — 태어나는
   * 요소에 퇴장을 시킬 수는 없다.
   *
   * **`measured`로 판정하지 않는다.** 그러면 새 좌표가 들어오는 순간 사본이 사라지는데,
   * 이미 다 보이는 대상은 그 순간이 대여섯 프레임 뒤라 퇴장이 절반에서 잘린다. `bubbleFor`로
   * 재면 새 말풍선이 앉을 때까지({@link BUBBLE_BEAT_MS}) 남으므로 어느 쪽이든 다 내려간다.
   *
   * 회차가 다르면 만들지 않는다 — 닫았다 다시 연 사람에게 지난 회차의 말풍선이 번쩍이면 안 된다.
   * 이미 물러나기를 마친 것도 만들지 않는다(`sunk`).
   */
  const leaveId = `${run}:${bubbleFor ?? ""}`;
  const leaving =
    bubbleFor !== null &&
    bubbleFor !== target &&
    frame !== null &&
    frame.run === run &&
    sunk !== leaveId
      ? steps.findIndex((s) => s.target === bubbleFor)
      : -1;
  const leavingStep = leaving < 0 ? undefined : steps[leaving];

  /*
   * **빛이 옮겨 앉는가, 아니면 꺼졌다 켜지는가.**
   *
   * 같은 화면 안에서 넘어가면(지구본의 1→2, 종목 상세의 4→5) 옛 빛을 끄지 않고 붙들었다가
   * 새 빛이 켜지는 순간 둘을 교차시킨다. 그러면 <b>중간에 캄캄해지는 구간이 없다</b> — 어제까지
   * "툭 떨어진다"고 하신 것이 그 암전이다.
   *
   * 화면이 바뀌는 전환은 그렇게 하지 않는다. 옛 자리의 구멍은 새 화면에서 아무 상관없는 것을
   * 비추게 되므로, 그때는 지금처럼 구멍 없는 어둠으로 덮어 두었다가 자리가 정해지면 연다.
   *
   * ⚠️ 구역이 같으면 화면도 같다는 전제다 — 지금 여섯 단계가 그렇다(`steps.ts`). 한 구역에
   * 서로 다른 주소를 쓰는 단계를 넣게 되면 여기도 함께 봐야 한다.
   */
  const dissolving = leavingStep !== undefined && leavingStep.area === step.area;

  const last = upcoming === undefined;
  /*
   * **"다음"은 그 단계가 요구하는 행동을 대신 해 준다.**
   *
   * 나라를 고르라고 해 놓고 "다음"이 그냥 넘어가면, 나라가 안 골라진 채 2단계로 가서
   * 브리핑 패널이 빈 껍데기로 강조된다. 화면을 건널 때도 같다 — 인덱스만 올리면 오버레이는
   * 옛 화면에 남아 사라진다.
   *
   * 그래서 <b>스포트라이트 안의 첫 조작 대상을 실제로 누른다.</b> 사용자가 직접 눌러도 같은
   * 일이 일어나므로 버튼은 안내지 우회로가 아니다. 넘어가는 것은 그 결과를 보고
   * `waitFor`나 화면 따라가기가 한다 — 여기서 `next()`를 함께 부르면 두 칸이 넘어간다.
   *
   * 링크를 먼저 찾는다. 패널의 닫기(×)가 DOM에서 앞설 수 있어 `button`부터 집으면 튜토리얼이
   * 스스로 패널을 닫는다.
   */
  const needsAction = (crosses && step.nextHref === undefined) || step.waitFor !== undefined;

  const onNext = () => {
    /*
     * **마지막에는 단계가 정한 곳으로 돌려보낸다**(`doneHref`).
     *
     * 랭킹에서 끝난 사람은 시작한 화면으로 보낸다 — 거기 두고 끝내면 방금 배운 것을 써 볼
     * 곳이 아니라 결과표 앞에 남는다. 그 시작점은 **`/news`**다(010 FR-001). 2026-09-09까지
     * `/`였는데 그 자리는 서비스를 소개하는 랜딩이 갖게 되었고, <b>둘러보기를 마친 사람을
     * 소개 화면으로 보내면</b> 방금 본 것을 다시 소개받는다.
     *
     * ⚠️ **어디로 갈지를 단계가 갖는 이유는 마지막이 하나가 아니게 됐기 때문이다**
     * (001 FR-043b). 로그인한 사람은 시나리오 목록에서 끝나는데, 거기서 뉴스로 보내면 방금
     * "구간을 골라 보세요"라고 해 놓고 고를 화면을 치우는 셈이다. 갈 곳이 없으면 그 자리에
     * 두고 닫기만 한다.
     */
    if (last) {
      close();
      if (step.doneHref !== undefined) router.push(step.doneHref);
      return;
    }
    /*
     * **묻는 자리에서는 그냥 넘어간다**(`gate`).
     *
     * ⚠️ 아래의 대신 눌러 주기를 타면 안 된다. 이 단계는 `waitFor`를 갖고 있어
     * `needsAction`이 참인데, 강조된 영역 안에 있는 유일한 조작 대상이 **화면 안내를 여는
     * 그 아이콘**이다 — 그것을 누르면 안내가 자기를 처음부터 다시 연다. `waitFor`를 준 것은
     * 사용자가 먼저 나라를 골랐을 때 따라가려는 것이지 버튼이 대신 누르라는 뜻이 아니다.
     */
    if (step.gate === true) {
      next(steps.length);
      return;
    }
    /*
     * **강조한 자리가 비었으면 쓸 만한 것이 있는 항목을 눌러 준다.**
     *
     * 그 나라에 토픽이 0건이면 이 단계는 갈 링크가 없다. 버튼을 감추면 넘어갈 방법이
     * 사라지므로(2026-09-09 사용자 지적), 대신 `다른 나라 보기`가 되어 **뉴스가 있는 나라**를
     * 고른다. 무엇이 쓸 만한지는 화면이 `data-topics`로 알려 주므로 오버레이는 숫자만 본다 —
     * 조회를 다시 하지 않고, 나라라는 것도 모른다.
     *
     * 누른 뒤에 인덱스를 올리지 않는다. 카드가 생기면 이 상태가 저절로 풀리고, 넘어가는 것은
     * 그 뒤 사용자의 `다음`이 한다 — 여기서 함께 올리면 두 칸이 넘어간다(FR-039).
     */
    if (emptyCopy !== undefined) {
      const from = document.querySelector(`[data-tour="${emptyCopy.pickFrom}"]`);
      const usable = [...(from?.querySelectorAll<HTMLElement>("[data-topics]") ?? [])].find(
        (el) => Number(el.dataset.topics ?? "0") > 0,
      );
      usable?.querySelector<HTMLElement>("button")?.click();
      return;
    }
    // 스포트라이트 안에 갈 링크가 없는 단계는 갈 곳을 직접 적어 둔다(주문 패널 → 랭킹).
    if (step.nextHref !== undefined) {
      router.push(step.nextHref);
      return;
    }
    if (!needsAction) {
      next(steps.length);
      return;
    }
    const scope = findTarget(step.target, step.fallback);

    /*
     * **다음 단계로 가는 링크를 고른다.** 그냥 첫 링크를 누르면 엉뚱한 데로 간다 — 브리핑
     * 패널의 첫 링크는 토픽이 아니라 **업종 배지**이고, 그것은 스크리너로 나간다
     * (S15P21E103-166). 목적지가 다음 단계의 구역인 링크라야 한다.
     */
    const toNextArea = (link: HTMLAnchorElement) =>
      upcoming !== undefined && linkGoesTo(link, upcoming.area);

    // 실제로 누른다 — `router.push`로 흉내 내면 `next/link`의 프리페치·스크롤 복원을
    // 건너뛰어 사용자가 누른 것과 다르게 동작한다.
    const links = [...(scope?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])];

    /*
     * **버튼 대체는 제자리에서 눌러야 하는 단계에만 쓴다**(`waitFor`가 있는 단계).
     *
     * ⚠️ 위 주석이 걱정한 것이 링크가 **아예 없을 때** 실제로 일어났다(S15P21E103-190).
     * 2단계에서 그 나라의 토픽이 0건이면 `TopicCard`가 하나도 그려지지 않아 링크가 없고,
     * `[data-tour="briefing"]` 안에 남는 버튼은 **패널의 닫기(✕) 하나뿐이다.** 그것을 누르면
     * 안내가 자기가 가리키던 패널을 스스로 닫고, 대상이 사라져 딤도 말풍선도 그려지지 않는다
     * — `다음`조차 없어져 진행할 방법이 사라진다.
     *
     * 1단계는 대체가 필요하다: 나라 목록은 진짜 `<button>`이라 링크로는 찾을 수 없다. 그
     * 단계에는 `waitFor`가 있고, **다른 화면으로 건너가는 단계에는 없다** — 그래서 이 값이
     * 둘을 가른다. 건너가는 단계는 목적지로 가는 링크만 인정한다.
     */
    const inPlace = step.waitFor !== undefined;
    const hit: HTMLElement | undefined =
      links.find(toNextArea) ??
      (inPlace ? (scope?.querySelector<HTMLElement>("button") ?? undefined) : undefined);

    if (hit) {
      hit.click();
      return;
    }

    /*
     * **건너가는 단계에서 갈 링크가 없으면 그대로 둔다.**
     *
     * 여기서 `next()`를 부르면 인덱스만 올라가고, 다음 단계는 **이 화면에 살지 않으므로**
     * 아무것도 그려지지 않는다 — 말풍선까지 사라져 안내가 조용히 없어진 것처럼 보인다.
     * 그대로 두면 말풍선이 남아 `건너뛰기`가 살아 있고, 딤이 클릭을 가로채지 않으므로
     * (FR-037) 사용자가 **다른 나라를 골라** 카드를 만들면 그때 `다음`이 동작한다.
     *
     * 같은 화면 안에서 누를 것이 없는 경우는 FR-039대로 그냥 넘긴다 — 거기서는 넘어가도
     * 다음 단계가 이 화면에 있어 말풍선이 남는다.
     */
    if (!crosses) next(steps.length);
  };

  return createPortal(
    <div
      className="pointer-events-none fixed inset-0"
      role="dialog"
      aria-modal="false"
      aria-label="화면 안내"
    >
      {/*
        스포트라이트. 인라인 style은 허용된 예외다 — **데이터가 정하는 기하**이고
        (`AGENTS.md §0`) 좌표가 런타임에 정해져 Tailwind 임의값으로는 쓸 수 없다.
        그림자 색은 리터럴이 아니라 토큰에서 섞는다.
      */}
      {/*
        **어둠과 테두리를 따로 그린다.**

        예전에는 그림자 하나가 둘을 겸했다. 그래서 자리를 바꾸려면 상자를 옮기거나(따라다닌다)
        두 겹을 겹쳐야 했고(밝은 상자가 둘로 보인다) 어느 쪽도 자연스럽지 않았다.

        나누면 각자에게 맞는 방식을 줄 수 있다.
        · 어둠 — 자리를 옮겨도 눈에 띄지 않는다. 어디나 같은 색이라 밝은 구멍만 갈린다.
        · 테두리 — **스르륵** 밝아진다. 단계마다 새로 태어나므로(`key`) 그때마다 다시 돈다.

        **넘어가는 방식은 두 가지다.**

        · 같은 화면 안이면(`dissolving`) 구멍을 닫지 않는다. 옛 빛을 그대로 붙들고 있다가 새
          빛이 켜지는 순간 둘을 교차시킨다 — 두 겹 다 같은 짙기라 바깥의 어둠은 22%에서 거의
          움직이지 않고, **빛만 옛 자리에서 녹아 새 자리에 맺힌다.** 중간에 캄캄해지지 않는다.
        · 화면이 바뀌면 구멍을 닫는다. 옛 자리의 구멍은 새 화면에서 아무 상관없는 것을 비추게
          되고, **엉뚱한 자리에 선이 남는다**(3→4는 페이지까지 넘어간다). 그동안은 구멍 없는
          어둠으로 덮어 두었다가 자리가 정해지면 연다 — 짙기가 같으므로 화면이 끊기지 않는다.
      */}
      {measured !== null ? (
        <Spotlight
          key={`${measured.run}:${measured.target}`}
          f={measured}
          enter
          className={dissolving ? "animate-spot-in" : undefined}
        />
      ) : dissolving || lost === `${run}:${target}` ? null : (
        <div
          data-testid="tour-dim"
          className="absolute inset-0"
          style={{ backgroundColor: DIM_COLOR }}
        />
      )}

      {/*
        **단계마다 새로 태어난다.** `key`가 없으면 같은 요소가 남아 이전 단계의 `left`·`top`에서
        새 자리로 전환한다 — 아래로 갔다가 옆으로 꺾이는 "ㄴ자" 이동이 그것이다. 새 요소는
        처음부터 제자리에 나므로 꺾일 구간이 없고, `animate-slide-in`도 단계마다 다시 돈다
        (같은 요소로 두면 첫 등장 한 번만 돌고 만다).
      */}
      <div
        key={step.target}
        ref={bubbleRef}
        /*
          **`left`·`top`에 전환을 걸지 않는다.** 새로 태어난 말풍선은 좌표가 `0,0`으로 시작하는데,
          전환이 걸려 있으면 재고 나서 제자리로 **화면 구석에서 날아온다.** 실제로 그랬다 —
          중간 좌표가 `502,242`, `571,276`으로 원점에서 정확히 비례했다.

          자리를 따라가는 것은 프레임 루프가 이미 매 프레임 하고 있어서 전환이 없어도 매끄럽다.
          오히려 전환은 대상보다 늦게 따라오게 만든다.

          `animate-rise-in`은 `globals.css`의 공용 등장 애니메이션이다(0.6s, `--ease-out-expo` · 랜딩 히어로와 함께 쓴다) —
          살짝 떠오르며 밝아진다. 옆으로 미끄러지던 `slide-in`은 자리를 옮기는 것처럼 보였다.
          `prefers-reduced-motion`에서 멈추는 것도 거기가 챙긴다.

          ⚠️ **보일 때 붙인다.** 이 클래스를 처음부터 달아 두면 <b>애니메이션이 안 보이는 동안
          혼자 다 돌아 버린다</b> — `visibility: hidden`은 애니메이션을 멈추지 않는다. 말풍선이
          드러나는 것은 재고 나서 다시 `BUBBLE_BEAT_MS`가 지난 뒤(≈0.33초)라, 0.4초짜리 등장이
          81% 지점에서 공개된다. 즉 **다 떠오른 상태로 튀어나온다** — "툭 뜬다"던 것이 이것이다.
          `placed`가 참이 될 때 클래스를 붙이면 그 순간부터 처음부터 돈다.
        */
        className={`${BUBBLE_SKIN} pointer-events-auto ${placed ? "animate-rise-in" : "invisible"}`}
        style={{ left: measured?.bubble.left ?? 0, top: measured?.bubble.top ?? 0 }}
      >
        <TourCard
          step={step}
          index={index}
          steps={steps}
          onSkip={close}
          onNext={onNext}
          copy={emptyCopy}
        />
      </div>

      {leavingStep !== undefined && frame !== null ? (
        <Leaving
          key={leaveId}
          id={leaveId}
          step={leavingStep}
          steps={steps}
          index={leaving}
          from={frame}
          spotlight={dissolving}
          fade={measured !== null}
          onDone={markSunk}
        />
      ) : null}
    </div>,
    root,
  );
}

/**
 * 스포트라이트 한 벌 — 어둠에 뚫린 구멍과 그 테두리.
 *
 * <b>둘을 한 상자에 담는다.</b> 교차시킬 때 투명도를 따로 주면 빛과 선이 어긋나 녹는다.
 * 감싸는 상자는 자리를 잡지 않으므로({@code static}) 안의 두 겹은 그대로 오버레이 기준으로
 * 놓인다 — {@code opacity}만 얹힌다.
 */
function Spotlight({
  f,
  enter = false,
  className,
}: {
  readonly f: Frame;
  /**
   * 테두리를 밝히며 들어오나. <b>물러나는 쪽에는 주지 않는다</b> — 이미 켜져 있던 선을 0에서
   * 다시 밝히면 나가는 길에 한 번 깜빡인다.
   */
  readonly enter?: boolean;
  readonly className?: string;
}) {
  return (
    <div className={className}>
      {/*
        **테두리와 같은 곡률이어야 한다.** 구멍이 각지면 둥근 테두리 밖으로 밝은 모서리가
        네 군데 삐져나온다 — `rounded-2xl`을 빼먹어 실제로 그렇게 보였다.
      */}
      <div className="absolute rounded-2xl" style={dimStyle(f)} />
      <div
        className={`absolute rounded-2xl border-2 border-neon-blue${enter ? " animate-fade-in" : ""}`}
        style={ringStyle(f)}
      />
    </div>
  );
}

/**
 * 물러나는 한 벌 — 앞 단계의 말풍선과, 같은 화면 안일 때는 그 빛까지.
 *
 * <b>자리를 처음 한 번만 붙잡는다.</b> 넘겨받는 {@code from}은 살아 있는 상태라 다음 단계가
 * 도착하면 새 자리로 갈린다. 그때 이 사본까지 따라가면 <b>사라지는 도중에 순간이동한다.</b>
 * {@code useState}의 초깃값은 다시 계산되지 않으므로 마운트한 순간의 자리에 그대로 남는다 —
 * 뒤에 오는 {@code from} 갱신을 무시하는 것이 여기서는 의도다.
 *
 * <h4>말풍선과 빛은 물러나는 시점이 다르다</h4>
 *
 * <p>말풍선은 곧바로 가라앉는다 — 앞 단계의 설명이므로 오래 붙들 이유가 없다.
 *
 * <p>빛은 <b>새 빛이 켜질 때까지 기다렸다가</b> 녹는다({@code fade}). 먼저 꺼 버리면 그
 * 사이가 캄캄해지는데, 그 암전이 곧 "툭 떨어지는" 느낌이다. 둘이 같은 순간에 같은 길이로
 * 교차하면 바깥의 어둠은 22%에서 거의 움직이지 않고, <b>빛만 옛 자리에서 새 자리로 녹아
 * 옮겨 간다.</b>
 *
 * <p>다 끝나면 {@code onDone}으로 알린다 — 부모가 두 번 만들지 않기 위해서다.
 *
 * 읽어 줄 것은 없다 — 스크린 리더에는 이미 지나간 단계의 문장이다.
 */
function Leaving({
  id,
  step,
  index,
  steps,
  from,
  spotlight,
  fade,
  onDone,
}: {
  readonly id: string;
  readonly step: TourStep;
  readonly index: number;
  /** 끝인지와 몇 개인지를 재는 목록 — 살아 있는 말풍선과 같은 것을 그려야 한다. */
  readonly steps: readonly TourStep[];
  readonly from: Frame;
  readonly spotlight: boolean;
  readonly fade: boolean;
  readonly onDone: (id: string) => void;
}) {
  const [frozen] = useState(from);

  /*
   * 다 물러났다고 알린다. **떼어질 때도 알린다** — 오버레이는 단계가 사는 화면을 벗어나면
   * 통째로 접히는데(`active`), 접혔다 펴질 때 이 한 벌이 새로 태어나면 <b>이미 지나간 말풍선이
   * 다시 떠올랐다 사라진다.</b> 한 번 나간 것은 그것으로 끝이어야 한다.
   */
  useEffect(() => {
    const t = window.setTimeout(() => onDone(id), LEAVE_MS);
    return () => {
      clearTimeout(t);
      onDone(id);
    };
  }, [id, onDone]);

  return (
    <>
      {spotlight ? <Spotlight f={frozen} className={fade ? "animate-spot-out" : undefined} /> : null}
      <div aria-hidden className={`${BUBBLE_SKIN} animate-sink-out`} style={frozen.bubble}>
        <TourCard step={step} index={index} steps={steps} />
      </div>
    </>
  );
}

/**
 * 말풍선 속 내용 — 제목, 설명, 진행 표시, 버튼 두 개.
 *
 * <b>들어오는 말풍선과 물러나는 말풍선이 같은 것을 그린다.</b> 물러나는 쪽에 손잡이를 주지
 * 않는 것이 유일한 차이다 — 사라지는 중인 버튼이 눌리면 방금 넘긴 단계로 다시 들어간다.
 * 겉의 상자는 감싸는 쪽이 그린다({@link BUBBLE_SKIN}).
 */
function TourCard({
  step,
  index,
  steps,
  onSkip,
  onNext,
  copy,
}: {
  readonly step: TourStep;
  readonly index: number;
  /**
   * 이 사람이 실제로 도는 단계들. **끝인지와 몇 개인지를 둘 다 여기서 답한다.**
   *
   * 모듈의 `TOUR_STEPS`를 직접 보지 않는 이유는 그 목록이 로그인 여부로 갈리기 때문이다
   * (`tourSteps` · 001 FR-043b). 비로그인 방문자에게 전체를 보이면 랭킹에서 `6 / 7`이 뜨고
   * 버튼도 `다음`으로 남아, 닿을 수 없는 단계 앞에서 안내가 멈춘다.
   */
  readonly steps: readonly TourStep[];
  readonly onSkip?: () => void;
  readonly onNext?: () => void;
  /** 강조한 자리가 비었을 때의 문구. 넘어오면 그것을 그리고 `다음`을 감춘다. */
  readonly copy?: TourStep["whenEmpty"];
}) {
  const gate = step.gate === true;
  /*
   * ⚠️ **`tourTotal`로 재지 않는다.** 그 값은 묻는 자리를 빼고 세므로 배열의 끝 인덱스보다
   * 하나 작다. 그것으로 재면 진짜 마지막 단계에서 버튼이 `다음`으로 남아, 마지막을 본
   * 사람이 끝나지 않는 안내 앞에 선다. 끝인지를 묻는 것은 세는 것과 다른 질문이다.
   */
  const last = index === steps.length - 1;
  /** 묻는 자리에서는 `null`이고, 그때는 진행 표시를 그리지 않는다. */
  const progress = tourProgress(index);
  /**
   * 주 버튼의 이름. 빈 상태 → 묻는 자리 → 마지막 → 평소 순으로 갈린다.
   *
   * 마지막에서는 단계가 이름을 따로 줄 수 있다(`doneLabel`) — 시나리오 목록처럼 화면에 이미
   * `시작`이 여럿인 자리에서 `시작하기`가 그중 하나로 읽히는 것을 막는다.
   */
  const primary =
    copy?.action ??
    (gate ? TOUR_LABEL.begin : last ? (step.doneLabel ?? TOUR_LABEL.done) : TOUR_LABEL.next);

  return (
    <>
      <p className="text-base font-bold text-ink">{copy?.title ?? step.title}</p>
      <p className="mt-2 text-sm leading-relaxed text-ink-dim">{copy?.body ?? step.body}</p>

      {/*
        **진행 표시가 없으면 `justify-end`다.** `justify-between`은 자식이 하나뿐이면 그것을
        시작 쪽에 붙이므로, 묻는 자리에서 버튼 두 개가 왼쪽으로 쏠린다(뉴스 첫 화면의 개인 열이
        좌상단에 붙던 것과 같은 사정이다).
      */}
      <div
        className={`mt-4 flex items-center gap-3 ${progress === null ? "justify-end" : "justify-between"}`}
      >
        {progress !== null && (
          <span className="text-xs tabular-nums text-ink-faint">
            {progress} / {tourTotal(steps)}
          </span>
        )}
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onSkip}>
            {gate ? TOUR_LABEL.later : TOUR_LABEL.skip}
          </Button>
          {/*
            **비었을 때도 버튼은 남는다.** 감추면 넘어갈 방법이 사라진다 — 이름만 바뀌고,
            누르면 쓸 만한 것이 있는 자리로 데려간다(`whenEmpty.action`).
          */}
          <Button size="sm" onClick={onNext}>
            {primary}
          </Button>
        </div>
      </div>
    </>
  );
}

/**
 * 어둠 — 대상 자리에 뚫린 구멍과 그 바깥을 덮는 그림자.
 *
 * <b>전환을 걸지 않는다.</b> 어둠은 어디나 같은 색이라 자리가 바뀌어도 눈에 띄지 않고,
 * 밝은 구멍만 한 프레임에 갈린다 — 옮기거나 겹치지 않으므로 남는 상자가 없다.
 *
 * 인라인 style은 허용된 예외다 — **데이터가 정하는 기하**이고() 좌표가
 * 런타임에 정해져 Tailwind 임의값으로는 쓸 수 없다. 색은 리터럴이 아니라 토큰에서 섞는다.
 */
function dimStyle(f: Frame): CSSProperties {
  return {
    left: f.spot.left - HALO,
    top: f.spot.top - HALO,
    width: f.spot.width + HALO * 2,
    height: f.spot.height + HALO * 2,
    boxShadow: [0, 0, 0, "9999px", DIM_COLOR].join(" "),
  };
}

/**
 * 테두리 — "여기를 누르라"고 말하는 유일한 표시.
 *
 * 어둠과 같은 사각형이지만 <b>따로 그린다.</b> 이것만 부드럽게 밝아지면 되고, 어둠은 즉시
 * 옮겨야 한다 — 둘을 한 요소로 두면 어느 한쪽을 포기해야 했다.
 *
 * 테두리를 가 아니라 로 그리므로 상자 크기에서 두께를 빼 준다. 안 빼면
 * 테두리가 대상 위로 2px 겹쳐 앉는다.
 */
function ringStyle(f: Frame): CSSProperties {
  return {
    left: f.spot.left - HALO,
    top: f.spot.top - HALO,
    width: f.spot.width + HALO * 2,
    height: f.spot.height + HALO * 2,
  };
}

/**
 * 잰 값이 지난 프레임과 같은가. 같으면 호출부가 <b>같은 객체를 그대로 돌려주어</b> 렌더가
 * 돌지 않는다 — 매 프레임 새 객체를 넣으면 초당 60번 렌더한다.
 */
function same(
  prev: Frame | null,
  target: string,
  spot: DOMRect,
  bubble: { left: number; top: number },
): boolean {
  return (
    prev !== null &&
    prev.target === target &&
    prev.spot.left === spot.left &&
    prev.spot.top === spot.top &&
    prev.spot.width === spot.width &&
    prev.spot.height === spot.height &&
    prev.bubble.left === bubble.left &&
    prev.bubble.top === bubble.top
  );
}

const NO_SUBSCRIBE = () => () => {};

const getRoot = () => document.getElementById("tour-root");
