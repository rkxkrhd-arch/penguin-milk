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
 * **캔버스는 문서 전체에 하나뿐이고, 화면을 옮겨 다닌다.** 화면 전환마다 새로 만들면
 * WebGL/2D 컨텍스트와 105KB 지형이 매번 다시 준비되고, 배경 지구본이 깜빡인다.
 * `appendChild`는 노드를 **옮기는** 연산이라 컨텍스트와 비트맵이 그대로 살아 있다.
 *
 * **React 상태를 쓰지 않는다.** rAF 루프가 60fps로 도는데 `setState`를 걸면
 * 초당 60번 리렌더다. 스토어는 `subscribe`로 읽고, 그리는 것은 캔버스뿐이다.
 */

interface Engine {
  canvas: HTMLCanvasElement;
  projection: GeoProjection;
  inertia: Inertia;
  focus: Focus;
  geo: GlobeGeo | null;
  frame: number | null;
  lastTs: number;
  /** 자동 자전(배경). `prefers-reduced-motion`이면 0. */
  autoSpinDegPerSec: number;
  unsubscribe: (() => void) | null;
}

let engine: Engine | null = null;

/** 배경 자전 — 1회전 약 90초(FR-028). 시선을 끌면 안 되므로 이보다 빠르게 하지 않는다. */
const AUTO_SPIN_DEG_PER_SEC = 360 / 90;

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
    focus: createFocus([0, 0]),
    geo: null,
    frame: null,
    lastTs: 0,
    // `prefers-reduced-motion: reduce`면 **자전만 멈춘다**. 배경을 없애지 않고 드래그도 계속 된다
    // (screens.md §3) — 기능이 사라지지 않는다.
    autoSpinDegPerSec: prefersReducedMotion() ? 0 : AUTO_SPIN_DEG_PER_SEC,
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
  attach(initial.hostEl, initial.placement, initial.density);
  let lastFocus: [number, number] | null = null;
  engine.unsubscribe = useGlobeStore.subscribe((s) => {
    attach(s.hostEl, s.placement, s.density);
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

/** 캔버스를 `hostEl`(뉴스 페이지 무대) 또는 배경 슬롯으로 **옮긴다**. */
function attach(hostEl: HTMLElement | null, placement: GlobePlacement, density: GlobeDensity): void {
  if (!engine) return;
  const target = hostEl ?? document.getElementById("globe-backdrop");
  if (!target) return;
  if (engine.canvas.parentElement !== target) target.appendChild(engine.canvas);

  const backdrop = placement === "backdrop";
  // 배경일 때는 클릭 대상이 아니다(screens.md §3). 무대일 때만 포인터를 받는다.
  engine.canvas.style.pointerEvents = backdrop ? "none" : "auto";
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
  const { placement, hoveredCountry, selectedCountry, highlightedCountries } = useGlobeStore.getState();

  /*
   * **정면 회전이 돌 때는 드래그·자전을 겹치지 않는다.** 겹치면 목표에 도착해도
   * 자전이 이어서 밀어내 클릭한 나라가 정면에서 벗어난다(FR-006).
   */
  engine.focus.advance(dtMs);
  if (engine.focus.isAnimating()) {
    engine.projection.rotate(engine.focus.rotation());
  } else {
    engine.inertia.advance(dtMs);
    const dragDelta = engine.inertia.takeDelta();
    // 배경은 자동으로, 무대는 사용자가 돌린다. 무대에서 자동 자전을 겹치면
    // 손을 뗀 지구본이 제멋대로 계속 돌아 커서와 국가가 어긋난다.
    // 패널이 열려 있는 동안에도 멈춘다 — 고른 나라가 화면 밖으로 흘러가면 안 된다.
    const idle = placement === "backdrop" && selectedCountry === null;
    const autoDelta = idle ? (engine.autoSpinDegPerSec * dtMs) / 1000 : 0;

    const [lambda, phi] = engine.projection.rotate();
    engine.projection.rotate([lambda + dragDelta + autoDelta, phi]);
  }

  /*
   * 패널이 열리면 지구본이 좌측으로 크게 걸친다 (`screens.md §3` 예외 2 — S2).
   * **같은 캔버스에 CSS transform만 건다 — 다시 그리지 않는다.** 재렌더하면
   * 60fps로 도는 루프에 프레임마다 레이아웃 계산이 붙는다.
   */
  const panelOpen = selectedCountry !== null;
  const transform = panelOpen ? "scale(1.35) translate(-26%, 4%)" : "none";
  if (engine.canvas.style.transform !== transform) {
    engine.canvas.style.transform = transform;
    engine.canvas.style.transition = "transform 0.6s var(--ease-out-expo, ease-out)";
  }

  resizeToHost();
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
function resizeToHost(): void {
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
  fitProjection(engine.projection, cssW, cssH);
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
export function fitProjection(projection: GeoProjection, cssW: number, cssH: number): GeoProjection {
  return projection
    .scale(Math.min(cssW, cssH) / 2 - 2)
    .translate([cssW / 2, cssH / 2]);
}

/** 무대 컴포넌트가 포인터 이벤트를 넘길 때 쓴다. */
export function getEngine(): {
  canvas: HTMLCanvasElement;
  projection: GeoProjection;
  inertia: Inertia;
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
