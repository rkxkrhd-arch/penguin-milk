"use client";

import { geoOrthographic, type GeoProjection } from "d3-geo";
import { loadGlobeGeo, type GlobeGeo } from "./geo";
import { createFocus, type Focus } from "./focus";
import { createInertia, type Inertia } from "./inertia";
import { useGlobeStore, type GlobeDensity, type GlobePlacement } from "./store";
import { renderGlobe } from "./render";

/**
 * 지구본 엔진 (T020 · FR-001·028 · research.md R-02).
 *
 * **캔버스는 문서 전체에 하나뿐이고, 배경 슬롯(`#globe-backdrop`)을 떠나지 않는다.**
 * 화면 전환마다 새로 만들면 2D 컨텍스트와 105KB 지형이 매번 다시 준비되고 배경이 깜빡인다.
 *
 * 예전에는 뉴스 페이지가 캔버스를 자기 무대(620px 상자)로 `appendChild`해 데려갔다.
 * 그러면 화면을 옮길 때마다 **지구본이 620에서 뷰포트 크기로 튀어 보였다** — 1440×900에서
 * 620 → 약 896이다. 크기가 달라지는 것 자체가 나쁜 경험이라 옮기는 것을 그만두었다
 * (005 FR-028). 화면에 따라 달라지는 것은 **진하기와 조작 가능성뿐**이다.
 *
 * **React 상태를 쓰지 않는다.** rAF 루프가 60fps로 도는데 `setState`를 걸면
 * 초당 60번 리렌더다. 스토어는 `subscribe`로 읽고, 그리는 것은 캔버스뿐이다.
 */

interface Engine {
  canvas: HTMLCanvasElement;
  projection: GeoProjection;
  /** 좌우 회전(경도)의 관성. */
  inertia: Inertia;
  /**
   * 위아래 회전(위도)의 관성 (005 FR-002).
   *
   * **축마다 인스턴스를 따로 둔다.** `Inertia`를 2차원으로 고치는 대신 검증된 스칼라 구현을
   * 두 벌 쓰는 쪽을 골랐다 — 감속 규칙은 축과 무관하고, 기존 테스트가 그대로 유효하다.
   */
  inertiaY: Inertia;
  focus: Focus;
  geo: GlobeGeo | null;
  frame: number | null;
  lastTs: number;
  /** 자동 자전(배경). `prefers-reduced-motion`이면 0. */
  autoSpinDegPerSec: number;
  /**
   * 브리핑 패널이 지금 가로로 먹고 있는 폭 (005 FR-033).
   * 목표값으로 매 프레임 다가간다 — 즉시 바꾸면 지구본이 툭 옮겨 앉는다.
   */
  panelInset: number;
  /** 지금 지구본이 차지하는 비율 (005 FR-035). 패널 여백과 같은 방식으로 다가간다. */
  fill: number;
  unsubscribe: (() => void) | null;
}

let engine: Engine | null = null;

/** 배경 자전 — 1회전 약 90초(FR-028). 시선을 끌면 안 되므로 이보다 빠르게 하지 않는다. */
const AUTO_SPIN_DEG_PER_SEC = 360 / 90;

/**
 * 브리핑 패널의 가로 폭 (005 FR-033).
 *
 * ⚠️ **`BriefingPanel`의 `sm:w-[min(460px,calc(100vw-2rem))]`과 같은 값이어야 한다.**
 * Tailwind 클래스는 리터럴이어야 해서 상수를 공유할 수 없으므로 같은 수가 두 곳에 있다.
 * `BriefingPanel.test`가 클래스 문자열에 이 수들이 들어 있는지 확인해 드리프트를 잡는다.
 */
export const PANEL_WIDTH_PX = 460;
/** 이 폭 미만에서 패널은 하단 시트라 가로를 먹지 않는다 — `BriefingPanel`의 `sm:`. */
export const PANEL_SIDE_MIN_PX = 640;

/**
 * 패널이 가로로 먹는 폭. 지구본은 **남는 영역의 중앙**에 놓인다(005 FR-033).
 *
 * 순수 함수로 빼 둔 이유는 배선 안에 두면 테스트가 닿지 않기 때문이다 — 이 한 줄이 틀리면
 * 지구본이 패널 뒤로 숨거나 반대편으로 밀린다.
 */
/**
 * 지구본이 짧은 변을 얼마나 채우는가 (005 FR-035).
 *
 * **기본값은 위아래 여백을 남긴다.** 1에 가까우면 1440×900에서 지름이 896이 되어 위아래
 * 여백이 2px씩만 남는다 — 지구본이 화면을 꽉 메워 답답하다. 0.86은 1440×900에서 지름 774,
 * 위아래 여백 63px씩이 된다(2026-09-03 오너 결정, 0.78에서 올렸다).
 *
 * **브리핑 패널이 열렸을 때만 남는 영역을 꽉 채운다.** 그때는 지구본과 패널만 남으므로
 * 여백을 아낄 이유가 없고, 고른 나라를 크게 보는 것이 그 화면의 목적이다.
 */
export const GLOBE_FILL = 0.86;
export const GLOBE_FILL_FOCUSED = 1;

/**
 * 화면 픽셀 하나가 몇 도인가 (005 FR-002).
 *
 * **지구본 크기에 따라 달라진다.** 반지름 r인 구의 중앙에서 1px은 `(180/π)/r`도에 해당하고,
 * 그 값을 쓰면 **커서 아래의 지점이 손을 그대로 따라온다.** 상수로 박아 두면 지구본이 커질
 * 때 같은 손짓이 더 많은 표면을 지나가 빠르게 느껴진다 — 실제로 지구본이 620px 상자에서
 * 뷰포트 크기로 커지면서 예전 값(0.28)이 과했다.
 *
 * 1440×900 기준으로 기본 크기에서 약 0.15, 패널이 열린 크기에서 약 0.13이다.
 */
export function degPerPx(radius: number): number {
  return radius > 0 ? 180 / Math.PI / radius : 0;
}

/**
 * 지금 자동 자전을 해야 하는가 (005 FR-028).
 *
 * **뉴스 화면에서도 돈다**(2026-09-03 오너 결정). 예전에는 배경일 때만 돌렸는데, 그 이유는
 * 손을 뗀 지구본이 제멋대로 돌아 커서와 국가가 어긋난다는 것이었다. 그래서 멈추는 조건을
 * 셋으로 둔다.
 *
 * - 나라를 골랐다 — 고른 나라가 화면 밖으로 흘러가면 안 된다
 * - 누르고 있다 — 사용자가 돌리는 중이다
 * - **커서가 나라 위에 있다** — 여기서 계속 돌면 툴팁이 가리키는 나라가 커서 아래에서
 *   빠져나간다. 초당 4도면 반지름 387px에서 1초에 약 27px이 밀리므로 곧 눈에 보인다
 */
export function shouldAutoSpin(s: {
  selectedCountry: unknown;
  grabbing: boolean;
  hoveredCountry: unknown;
}): boolean {
  return s.selectedCountry === null && !s.grabbing && s.hoveredCountry === null;
}

/** 위아래 회전의 한계 — 극을 넘어가면 지구본이 뒤집혀 방향 감각을 잃는다(005 FR-002). */
export const PHI_LIMIT = 90;

export function clampPhi(phi: number): number {
  return Math.max(-PHI_LIMIT, Math.min(PHI_LIMIT, phi));
}

export function panelInset(open: boolean, viewportWidth: number): number {
  if (!open || viewportWidth < PANEL_SIDE_MIN_PX) return 0;
  // 패널 클래스의 `min(460px, 100vw-2rem)`에서 뒷항은 492px 미만에서만 작아지는데 그 폭에서는
  // 이미 하단 시트다. 그래서 여기서는 460 하나로 충분하다 — 닿지 않는 분기를 두지 않는다.
  return PANEL_WIDTH_PX;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * 엔진을 한 번만 만든다. `providers.tsx`가 부르므로 **22개 화면 전부에 배경 지구본이 깔린다**(FR-028).
 * SSR에서는 아무것도 하지 않는다 — `document`가 없다.
 */
export function initGlobeEngine(): void {
  if (typeof document === "undefined" || engine) return;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  // 보이는 값을 덮지 않는 설명만 준다(AGENTS.md §6). 국가·건수는 툴팁과 폴백 목록이 읽어 준다.
  canvas.setAttribute("aria-label", "회전하는 지구본. 나라별 오늘의 뉴스를 고를 수 있습니다.");

  engine = {
    canvas,
    projection: geoOrthographic(),
    inertia: createInertia(),
    inertiaY: createInertia(),
    focus: createFocus([0, 0]),
    geo: null,
    frame: null,
    lastTs: 0,
    // `prefers-reduced-motion: reduce`면 **자전만 멈춘다**. 배경을 없애지 않고 드래그도 계속 된다
    // (screens.md §3) — 기능이 사라지지 않는다.
    autoSpinDegPerSec: prefersReducedMotion() ? 0 : AUTO_SPIN_DEG_PER_SEC,
    panelInset: 0,
    fill: GLOBE_FILL,
    unsubscribe: null,
  };

  // 지형은 첫 페인트 이후 idle에 온다. 오기 전에는 구체만 그린다.
  loadGlobeGeo()
    .then((geo) => {
      if (engine) engine.geo = geo;
    })
    .catch(() => {
      // 지형을 못 받아도 구체는 돈다. 조회 실패 안내는 화면(AreaState)이 맡는다 —
      // 여기서 throw하면 rAF 루프가 죽어 배경이 통째로 멈춘다.
    });

  const initial = useGlobeStore.getState();
  attach(initial.placement, initial.density);
  let lastFocus: [number, number] | null = null;
  engine.unsubscribe = useGlobeStore.subscribe((s) => {
    attach(s.placement, s.density);
    if (!engine) return;
    // 목표가 바뀐 순간에만 회전을 건다 — 매 구독 호출마다 걸면 애니메이션이 다시 시작한다.
    if (s.focusLonLat !== lastFocus) {
      lastFocus = s.focusLonLat;
      if (s.focusLonLat) {
        engine.focus.to(s.focusLonLat);
      } else {
        engine.focus.restore();
      }
    }
  });

  start();
}

/**
 * 배경 불투명도 (FR-028 · `screens.md §3`).
 * 정보 밀도가 높은 화면은 10% — 1급 숫자의 배경 대비를 해치면 안 된다(§1 ⑥).
 */
const BACKDROP_OPACITY: Record<GlobeDensity, string> = {
  normal: "0.16",
  dense: "0.10",
};

/**
 * 캔버스를 배경 슬롯에 붙이고 진하기를 맞춘다.
 *
 * **옮기지 않는다.** 슬롯은 항상 `#globe-backdrop` 하나다(005 FR-028) — 그래서 화면을
 * 옮겨도 크기가 그대로다. `placement`가 바꾸는 것은 흐림과 불투명도뿐이다.
 *
 * **포인터는 항상 받지 않는다.** 뉴스 페이지의 드래그는 캔버스가 아니라 `GlobeStage`가 깔아
 * 두는 투명한 판이 받는다 — 캔버스는 콘텐츠(z-20) 아래에 있어서 그 위의 카드를 지나온
 * 이벤트가 여기까지 내려오지 않는다.
 */
function attach(placement: GlobePlacement, density: GlobeDensity): void {
  if (!engine) return;
  const target = document.getElementById("globe-backdrop");
  if (!target) return;
  if (engine.canvas.parentElement !== target) target.appendChild(engine.canvas);

  const backdrop = placement === "backdrop";
  engine.canvas.style.pointerEvents = "none";
  engine.canvas.style.filter = backdrop ? "blur(5px)" : "none";
  engine.canvas.style.opacity = backdrop ? BACKDROP_OPACITY[density] : "1";
  engine.canvas.style.width = "100%";
  engine.canvas.style.height = "100%";
  engine.canvas.style.display = "block";
}

function start(): void {
  if (!engine || engine.frame !== null) return;
  const tick = (ts: number) => {
    if (!engine) return;
    const dt = engine.lastTs ? ts - engine.lastTs : 0;
    engine.lastTs = ts;
    step(dt);
    engine.frame = requestAnimationFrame(tick);
  };
  engine.frame = requestAnimationFrame(tick);
}

function step(dtMs: number): void {
  if (!engine || dtMs <= 0) return;
  const state = useGlobeStore.getState();
  const { hoveredCountry, selectedCountry, highlightedCountries } = state;

  /*
   * **정면 회전이 돌 때는 드래그·자전을 겹치지 않는다.** 겹치면 목표에 도착해도
   * 자전이 이어서 밀어내 클릭한 나라가 정면에서 벗어난다(FR-006).
   */
  engine.focus.advance(dtMs);
  if (engine.focus.isAnimating()) {
    engine.projection.rotate(engine.focus.rotation());
  } else {
    engine.inertia.advance(dtMs);
    engine.inertiaY.advance(dtMs);
    const dragDelta = engine.inertia.takeDelta();
    const dragDeltaY = engine.inertiaY.takeDelta();
    // 멈추는 조건은 `shouldAutoSpin`이 정한다 — 나라를 골랐거나, 누르고 있거나,
    // 커서가 나라 위에 있을 때다(005 FR-028).
    const autoDelta = shouldAutoSpin(state) ? (engine.autoSpinDegPerSec * dtMs) / 1000 : 0;

    // 위아래는 극에서 멈춘다(005 FR-002) — 넘어가면 지구본이 뒤집혀 방향 감각을 잃는다.
    // 좌우는 한 바퀴를 계속 돌 수 있으므로 감싸지도 자르지도 않는다.
    const [lambda, phi] = engine.projection.rotate();
    engine.projection.rotate([lambda + dragDelta + autoDelta, clampPhi(phi + dragDeltaY)]);
  }

  /*
   * **패널이 열리면 지구본이 남는 영역의 중앙으로 옮겨 앉는다**(005 FR-033).
   *
   * 캔버스에 CSS transform을 걸지 않는다(005 FR-028) — 예전의 `scale(1.35) translate(-26%, 4%)`는
   * 지구본이 620px 상자에 갇혀 있을 때 화면을 채우려던 장치였고, 이제는 처음부터 뷰포트를
   * 채우므로 확대할 여지가 없다. 대신 **투영의 중심과 반지름을 옮긴다** — 그래야 그려지는
   * 자리와 눌리는 자리가 저절로 같이 움직인다(`fitProjection`이 둘의 단일 출처다).
   *
   * 목표값으로 **매 프레임 다가간다.** 즉시 바꾸면 패널이 밀려 들어오는 0.28초 동안
   * 지구본만 툭 옮겨 앉아 두 움직임이 어긋난다. 약 0.6초에 목표에 닿는 지수 감쇠다.
   */
  const focused = selectedCountry !== null;
  const approach = 1 - Math.pow(0.001, dtMs / 600);

  const insetTarget = panelInset(focused, window.innerWidth);
  engine.panelInset += (insetTarget - engine.panelInset) * approach;
  // 0.5px 안이면 붙인다 — 영원히 수렴만 하면 매 프레임 투영을 다시 만든다.
  if (Math.abs(insetTarget - engine.panelInset) < 0.5) engine.panelInset = insetTarget;

  /*
   * **크기도 같은 방식으로 다가간다**(005 FR-035). 기본값은 위아래 여백을 남기고,
   * 나라를 골라 패널이 열렸을 때만 남는 영역을 꽉 채운다. 뉴스 화면이 아닌 곳에서는
   * `leaveStage`가 선택을 비우므로 저절로 기본값이 되고, **모든 화면의 지구본 크기가 같다.**
   */
  const fillTarget = focused ? GLOBE_FILL_FOCUSED : GLOBE_FILL;
  engine.fill += (fillTarget - engine.fill) * approach;
  if (Math.abs(fillTarget - engine.fill) < 0.001) engine.fill = fillTarget;

  resizeToHost(engine.panelInset, engine.fill);
  renderGlobe(engine.canvas, engine.projection, engine.geo, hoveredCountry, highlightedCountries);
}

/**
 * 캔버스 백킹 스토어를 DPR 배율로 맞춘다.
 *
 * ⚠️ **투영은 CSS 픽셀 좌표계다.** 백킹 스토어(= CSS × DPR)에 맞추면 히트 테스트가
 * 어긋난다 — 포인터 이벤트는 CSS 픽셀로 오는데 `projection.invert`는 백킹 좌표를 기대하게 되어,
 * **DPR 1.5에서 클릭 판정이 구 반지름의 47%만큼 좌상단으로 밀린다**(2026-09-02 실측).
 * 눈에 보이는 나라와 눌리는 나라가 달라지는데 화면은 멀쩡해 보여 알아채기 어렵다.
 *
 * 해상도는 렌더 쪽에서 컨텍스트를 `scale(dpr)` 해서 얻는다 — 그리는 좌표는 CSS 픽셀 그대로이고
 * 백킹 스토어만 커진다.
 */
function resizeToHost(insetRight = 0, fill = GLOBE_FILL): void {
  if (!engine) return;
  const parent = engine.canvas.parentElement;
  if (!parent) return;
  const dpr = window.devicePixelRatio || 1;
  const cssW = parent.clientWidth;
  const cssH = parent.clientHeight;
  if (cssW === 0 || cssH === 0) return;

  const backing = backingSize(cssW, cssH, dpr);
  if (engine.canvas.width !== backing.w || engine.canvas.height !== backing.h) {
    engine.canvas.width = backing.w;
    engine.canvas.height = backing.h;
  }
  fitProjection(engine.projection, cssW, cssH, insetRight, fill);
}

/** 백킹 스토어 크기 — 해상도만 담당한다. 투영은 이 값을 보지 않는다. */
export function backingSize(cssW: number, cssH: number, dpr: number): { w: number; h: number } {
  return { w: Math.round(cssW * dpr), h: Math.round(cssH * dpr) };
}

/**
 * 투영을 컨테이너에 맞춘다 — **CSS 픽셀 기준이고 DPR을 곱하지 않는다**.
 *
 * 포인터 이벤트가 CSS 픽셀로 오므로 투영도 같은 좌표계여야 클릭 판정이 그림과 맞는다.
 * 순수 함수로 빼 둔 이유: 이 한 줄이 틀려서 히트 영역이 밀렸는데, 배선 안에 있어서
 * 어떤 테스트도 잡지 못했다.
 */
export function fitProjection(
  projection: GeoProjection,
  cssW: number,
  cssH: number,
  /** 우측에서 패널이 먹는 폭. 지구본은 남는 영역의 중앙에 놓인다(005 FR-033). */
  insetRight = 0,
  /** 짧은 변을 얼마나 채우는가 (005 FR-035). 1이면 여백이 없다. */
  fill = GLOBE_FILL,
): GeoProjection {
  // 반지름도 남는 폭을 본다 — 중심만 옮기면 좁은 화면에서 지구본이 패널 뒤로 파고든다.
  const free = cssW - insetRight;
  return projection
    .scale((Math.min(free, cssH) * fill) / 2 - 2)
    .translate([free / 2, cssH / 2]);
}

/** 무대 컴포넌트가 포인터 이벤트를 넘길 때 쓴다. */
export function getEngine(): {
  canvas: HTMLCanvasElement;
  projection: GeoProjection;
  inertia: Inertia;
  inertiaY: Inertia;
  focus: Focus;
  geo: GlobeGeo | null;
} | null {
  return engine;
}

/** 테스트·HMR 정리용. 프로덕션 경로에서는 부르지 않는다. */
export function destroyGlobeEngine(): void {
  if (!engine) return;
  if (engine.frame !== null) cancelAnimationFrame(engine.frame);
  engine.unsubscribe?.();
  engine.canvas.remove();
  engine = null;
}
