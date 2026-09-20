import { create } from "zustand";
import { useGlobeStore } from "@/lib/globe/store";

/**
 * 랜딩 첫 화면의 층 가운데 **그리는 데 시간이 걸리는 것**의 목록과, 각각이 그려졌는지
 * (010 FR-020 · 2026-09-10 오너 요청 ㉒).
 *
 * <p>가림막(`LandingLoader`)은 2026-09-09까지 지구본 하나만 기다렸다(`lib/globe/store`의
 * `renderReady`). 그런데 첫 칸에는 늦게 오는 층이 둘 더 있다 — 걷힌 뒤에 그것이 뒤늦게
 * 나타나면 가림막이 가리려던 일이 그대로 일어난다.
 *
 * <ul>
 *   <li><b>`aurora`</b> — 히어로의 오로라(`HeroAurora`). `ogl`을 화면에 붙은 뒤에 동적으로 받아
 *       셰이더를 컴파일하고 첫 프레임을 그린다. 가림막이 그 전에 걷히면 하늘이 비어 있다가
 *       오로라가 700ms에 걸쳐 나중에 들어온다.</li>
 *   <li><b>`fonts`</b> — Pretendard. `font-display: swap`이라 늦게 오면 <b>대체 글꼴로 그린
 *       워드마크가 걷힌 뒤에 바뀐다.</b> 서비스에서 가장 큰 글자가 눈앞에서 바뀌는 것이다.</li>
 * </ul>
 *
 * <h2>층이 스스로 알린다 — 가림막은 목록을 셀 뿐이다</h2>
 * <p>지구본과 같은 구조다(FR-020: *"그 판정은 엔진이 하고 화면은 불리언 하나만 본다"*).
 * 가림막이 `ogl`의 프로미스나 `document.fonts`를 직접 들여다보면 그 층의 사정이 가림막으로
 * 새어 나오고, 두 곳이 각자 "그려졌다"를 판정하게 된다. 그래서 각 층이 {@link markPainted}를
 * 부르고 가림막은 {@link PAINT_LAYERS}가 전부 참인지만 본다.
 *
 * <p><b>그리는 데 오래 걸리는 층을 더하면 이 목록에 넣고 그 층이 알리게 한다.</b> 목록에
 * 없는 층은 기다리지 않고, 목록에 있는데 알리지 않는 층은 가림막을 한도(6초)까지 붙잡는다.
 *
 * <h2>⚠️ 그릴 수 없는 환경은 곧바로 "그려진 것"이다</h2>
 * <p>WebGL2가 없으면 오로라는 영영 오지 않고, `document.fonts`가 없으면(jsdom) 기다릴 신호가
 * 없다. 그런 환경에서 층을 열어 두면 가림막이 **오지 않을 것을 6초 동안 기다린다.** 그래서
 * 각 층은 "그렸다"가 아니라 <b>"더 그릴 것이 없다"</b>를 알린다 — 실패도 포함된다.
 *
 * <h2>⚠️ 한 번 그려진 것은 그려진 상태다 — 되돌리지 않는다</h2>
 * <p>`renderReady`와 같은 판단이다. 오로라는 랜딩을 떠나면 내려가고 되돌아오면 다시 받아
 * 오지만, **되돌아올 때 가림막은 애초에 그려지지 않는다**(FR-020 — 가릴지 말지는 지구본
 * 하나로 정한다). 그러니 이 값을 비워도 읽을 사람이 없고, 비우는 코드는 "되돌아올 때도
 * 기다려야 하나"라는 질문을 다시 열 뿐이다.
 */

/** 지구본 말고 가림막이 기다리는 층. 순서는 뜻이 없다. */
export const PAINT_LAYERS = ["aurora", "fonts"] as const;

export type PaintLayer = (typeof PAINT_LAYERS)[number];

interface PaintGateState {
  painted: Readonly<Record<PaintLayer, boolean>>;
  /**
   * 그 층이 **더 그릴 것이 없다**고 알린다 — 첫 프레임을 그렸거나, 그릴 수 없음을 알았을 때.
   *
   * 두 번째 호출은 아무 일도 하지 않는다. 같은 상태 객체를 돌려주면 zustand가 알리지
   * 않으므로(`lib/globe/store`의 `markRenderReady`와 같은 수단) 구독자가 헛되이 깨지 않는다.
   */
  markPainted(layer: PaintLayer): void;
}

/** 테스트가 스토어를 되돌릴 때 쓴다 — 모듈 하나라 테스트끼리 샌다. */
export const NONE_PAINTED: Readonly<Record<PaintLayer, boolean>> = Object.freeze({
  aurora: false,
  fonts: false,
});

export const usePaintGates = create<PaintGateState>((set) => ({
  painted: NONE_PAINTED,
  markPainted: (layer) =>
    set((s) => (s.painted[layer] ? s : { painted: { ...s.painted, [layer]: true } })),
}));

/**
 * 첫 화면의 층이 **전부** 그려졌는가 — 지구본(`renderReady`)과 {@link PAINT_LAYERS} 모두.
 * 가림막이 걷히는 조건이다.
 */
export function isFirstPaintDone(): boolean {
  if (!useGlobeStore.getState().renderReady) return false;
  const { painted } = usePaintGates.getState();
  return PAINT_LAYERS.every((layer) => painted[layer]);
}

/**
 * 모든 층이 그려지는 순간 `callback`을 **한 번** 부른다. 이미 그려져 있으면 곧바로 부른다.
 *
 * <p>스토어 둘을 구독한다 — rAF 루프에서 폴링하지 않는다. 폴링하면 동작 줄이기에서도 루프를
 * 돌려야 하고(그때는 그릴 것이 없다), 마지막 층이 참이 되는 프레임과 마감이 시작되는
 * 프레임이 한 프레임 어긋난다.
 *
 * <p>⚠️ <b>구독 전에 현재 값을 한 번 본다.</b> 가림막이 "가려야 한다"를 판정한 렌더와 이
 * 호출 사이에 마지막 층이 참이 될 수 있다 — 지형이 캐시에서 곧바로 왔다면 구독 콜백은
 * 영영 오지 않는다.
 *
 * @returns 구독을 푸는 함수. 이미 불렀거나 풀린 뒤에는 아무 일도 하지 않는다.
 */
export function onFirstPaintDone(callback: () => void): () => void {
  if (isFirstPaintDone()) {
    callback();
    return () => {};
  }

  let settled = false;
  const unsubscribers: (() => void)[] = [];
  const unsubscribe = () => {
    for (const off of unsubscribers) off();
    unsubscribers.length = 0;
  };
  const check = () => {
    if (settled || !isFirstPaintDone()) return;
    settled = true;
    unsubscribe();
    callback();
  };
  unsubscribers.push(useGlobeStore.subscribe(check), usePaintGates.subscribe(check));
  return unsubscribe;
}

/**
 * 글꼴 층 — `document.fonts.ready`가 풀리면 그려진 것으로 알린다.
 *
 * <p>가림막이 마운트한 뒤에 부른다. 그때 히어로의 글자는 이미 문서에 있어(가림막 뒤에서
 * 레이아웃이 끝났다) 필요한 subset 요청이 나가 있으므로, `ready`는 <b>그 요청들이 끝난 뒤에</b>
 * 풀린다. 아직 요청이 없다면 곧바로 풀리고, 그것도 맞다 — 기다릴 글꼴이 없다.
 *
 * <p><b>`document.fonts`가 없으면 곧바로 그려진 것이다</b>(jsdom · 아주 오래된 브라우저).
 * 실패로 끝나도 마찬가지다 — 글꼴이 안 오는 것은 가림막이 고칠 수 있는 일이 아니고, 그때
 * 문을 붙잡으면 대체 글꼴로라도 읽을 수 있는 화면을 6초 동안 가린다.
 */
export function trackFontsPainted(): void {
  const mark = () => usePaintGates.getState().markPainted("fonts");
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!fonts) {
    mark();
    return;
  }
  void fonts.ready.then(mark, mark);
}
