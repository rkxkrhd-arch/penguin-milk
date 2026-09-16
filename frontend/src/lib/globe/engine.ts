"use client";

import { geoOrthographic, type GeoProjection } from "d3-geo";
import { loadGlobeGeo, type GlobeGeo } from "./geo";
import { createFocus, type Focus } from "./focus";
import { createInertia, type Inertia } from "./inertia";
import { HALO_OUTER } from "./light";
import { useGlobeStore, type GlobeDensity, type GlobePlacement } from "./store";
import { readPalette } from "./palette";
import { renderGlobe } from "./render";
import { createStars, drawStars, parallaxTarget, type Star } from "./starfield";
import { reportFrame } from "@/lib/perf";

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
  /**
   * 별 배경의 캔버스 (005 FR-036 · `screens.md §2-8` ②).
   *
   * **지구본 캔버스와 따로 두는 이유는 셋이다.** ① 지구본 캔버스에는 `blur(5px)`가 걸리는데
   * 1px 별은 그 흐림에 통째로 사라진다 ② 화면마다 걸리는 진하기가 다르다 ③ 별을 그린 뒤
   * `destination-out`으로 지구본 자리를 파내야 하는데, 같은 캔버스면 지구본까지 지워진다.
   *
   * **슬롯에 이 캔버스를 먼저 붙인다** — 둘 다 `position: absolute`이므로 나중에 붙은
   * 지구본이 위에 그려진다.
   */
  starCanvas: HTMLCanvasElement;
  stars: Star[];
  /** 별을 배치한 CSS 크기. 바뀌면 다시 배치한다. */
  starWidth: number;
  starHeight: number;
  /** 감속 모드에서 다시 그릴 필요가 없는지 판단하는 서명. */
  starSignature: string;
  /**
   * 시차의 현재값(−1~1). 목표값으로 매 프레임 다가간다 — 즉시 바꾸면 포인터를 움직일 때마다
   * 배경이 튄다.
   */
  parallax: [number, number];
  /**
   * 마지막 포인터 좌표. **ref처럼 모듈 안에만 둔다** — `setState`로 받으면 포인터가 움직이는
   * 동안 초당 수십 번 리렌더가 돈다(`GlobeStage`가 드래그 상태를 ref에 둔 것과 같은 이유).
   */
  pointer: { x: number; y: number } | null;
  /** `prefers-reduced-motion: reduce`인가. 자전과 별의 세 움직임을 함께 멈춘다. */
  reducedMotion: boolean;
  detachPointer: (() => void) | null;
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
  /** 지금 아래로 가라앉은 정도 (0~1, 010 FR-003a). 같은 방식으로 다가간다. */
  sink: number;
  /**
   * 지형 프로미스가 **끝났는가** — 성공이든 실패든 (010 FR-020).
   *
   * ⚠️ **`geo !== null`로 대신할 수 없다.** 지형을 못 받으면 `geo`는 영원히 `null`이고,
   * 그 값으로 준비 신호를 만들면 랜딩의 가림막이 **열리지 않는 문**이 된다. 기다리는 것은
   * "지형이 왔는가"가 아니라 **"지형을 더 기다릴 필요가 없는가"**다.
   */
  geoSettled: boolean;
  /** 준비를 스토어에 알렸는가. rAF 루프 안에서 한 번만 알리기 위한 표시다. */
  readyReported: boolean;
  unsubscribe: (() => void) | null;
}

let engine: Engine | null = null;

/** 배경 자전 — 1회전 약 90초(FR-028). 시선을 끌면 안 되므로 이보다 빠르게 하지 않는다. */
const AUTO_SPIN_DEG_PER_SEC = 360 / 90;

/**
 * 브리핑 패널의 가로 폭 (005 FR-033).
 *
 * <h2>2026-09-15 — 고정 460px에서 화면의 40%로 (오너 요청)</h2>
 * <p>*"국가를 눌렀을 경우 지구본은 왼쪽에 두고 오른쪽 화면 약 40%는 관련 뉴스, 자료들을
 * 확인할 수 있게"*. 460px은 1920 화면에서 24%라, 기사 제목과 업종 막대가 줄마다 접혔다.
 *
 * <p><b>하한과 상한이 있다.</b> 640~1150 구간에서 40%는 256~460px로 <b>그전보다 좁아지므로</b>
 * 460을 하한으로 둔다. 상한 720은 2560 같은 화면에서 패널이 1024px까지 벌어져 지구본이
 * 구석으로 밀리는 것을 막는다.
 *
 * ⚠️ **`BriefingPanel`의 `sm:w-[clamp(...)]`과 같은 값이어야 한다.** Tailwind 클래스는
 * 리터럴이어야 해서 상수를 공유할 수 없으므로 같은 수가 두 곳에 있다. `BriefingPanel.test`가
 * 클래스 문자열에 이 수들이 들어 있는지 확인해 드리프트를 잡는다.
 */
export const PANEL_WIDTH_RATIO = 0.4;
export const PANEL_MIN_WIDTH_PX = 460;
export const PANEL_MAX_WIDTH_PX = 720;

/** 그 화면에서 패널이 실제로 먹는 폭. CSS의 `clamp`와 같은 계산이다. */
export function panelWidth(viewportWidth: number): number {
  return Math.min(
    PANEL_MAX_WIDTH_PX,
    Math.max(PANEL_MIN_WIDTH_PX, viewportWidth * PANEL_WIDTH_RATIO),
  );
}
/** 이 폭 미만에서 패널은 하단 시트라 가로를 먹지 않는다 — `BriefingPanel`의 `sm:`. */
export const PANEL_SIDE_MIN_PX = 640;

/**
 * 랜딩 나라 칸이 지구본을 왼쪽으로 비키게 할 때 **오른쪽에 비우는 폭** (010 FR-004 · 2026-09-11 오너
 * 요청 ㉕ — *"2번 슬라이드 내려오면 지구본이 좌측으로 가고 지구본 바로 우측에 나라 선택 컨테이너"*).
 *
 * 패널과 같은 장치({@link fitProjection}의 `insetRight`)를 쓰므로 지구본은 남는 영역의 중앙에 놓이고,
 * **남는 폭이 높이보다 넓은 화면에서는 반지름이 그대로다** — 400이면 1280×800·1366×768·1440×900·
 * 1536×864·1920×1080 전부 그렇다. 1440×900에서 지구본은 135~905px에 서고 그 오른쪽 목록은 937px에서
 * 시작해 인디케이터 자리(1280) 앞에서 끝난다.
 *
 * ⚠️ **`CountryTour`의 목록 위치 클래스(`lg:left-` 뒤의 `calc` 식 — 400px과 0.43)와 같은 수여야 한다.** Tailwind 클래스는 리터럴이어서 상수를 못 쓰므로 같은 수가 두 곳에 있고,
 * `LandingPage.test`가 클래스 문자열에 이 수와 `GLOBE_FILL / 2`가 들어 있는지 대조한다.
 */
export const ASIDE_INSET_PX = 400;
/** 이 폭 미만에서는 비키지 않는다 — 목록이 지구본 옆에 설 자리가 없어 아래로 쌓인다(`CountryTour`의 `lg:`). */
export const ASIDE_MIN_PX = 1024;

/**
 * 랜딩 나라 칸이 오른쪽에 비우는 폭. {@link panelInset}과 같은 꼴이고 같은 이유로 순수 함수다.
 * 둘이 동시에 참일 일은 없다 — 랜딩은 `select`가 아니라 `spotlight`를 쓴다(005 FR-033·035).
 */
export function asideInset(aside: boolean, viewportWidth: number): number {
  if (!aside || viewportWidth < ASIDE_MIN_PX) return 0;
  return ASIDE_INSET_PX;
}

/**
 * 패널이 가로로 먹는 폭. 지구본은 **남는 영역의 중앙**에 놓인다(005 FR-033).
 *
 * 순수 함수로 빼 둔 이유는 배선 안에 두면 테스트가 닿지 않기 때문이다 — 이 한 줄이 틀리면
 * 지구본이 패널 뒤로 숨거나 반대편으로 밀린다.
 */
/**
 * 지구본이 짧은 변을 얼마나 채우는가 (005 FR-035).
 *
 * <h2>2026-09-15 — 좌우 열과 겹치지 않는 크기로 (오너 요청)</h2>
 * <p>화면이 <b>세 개의 열</b>이 되면서(좌 지표 · 중앙 지구본 · 우 컨텍스트) 지구본이 양옆 카드
 * 뒤로 파고들면 안 된다. 1920×1080에서 0.86은 지름 925라 좌측 카드 끝(600)과 우측 카드
 * 시작(1540)을 각각 몇십 px씩 침범했다. <b>0.78이면 지름 842</b>로 양쪽에 각각 60px 가까이
 * 남는다 — 오너가 정한 "화면 높이의 75~80%"가 그 값이다.
 *
 * <p><b>나라를 골라도 커지지 않는다.</b> 2026-09-03~09-15에는 패널이 열리면 남는 영역을 꽉
 * 채웠는데(1.0), 그때는 좌우 카드가 사라졌기 때문이다. 이제 셋 다 남으므로 커질 자리가 없고,
 * 고르기 전후로 크기가 같아야 지구본이 제자리에 있는 것처럼 보인다.
 */
export const GLOBE_FILL = 0.78;
export const GLOBE_FILL_FOCUSED = 0.78;

/**
 * 가라앉은 지구본이 아래쪽에 남기는 몫 — **지름의 30%** (010 FR-003a).
 *
 * 랜딩 첫 칸에서 지구본을 화면 아래로 내려 **70%를 감춘다**(2026-09-09 오너 결정). 첫 화면의
 * 주어는 소개 문구이고 지구본은 그 아래에서 **다음 칸을 예고하는 그림**이다 — 나라 칸으로
 * 넘어가면 제자리로 올라온다.
 *
 * **표면을 뺀 히어로 카드가 이 값에 기대고 있다.** 지구본이 글자 뒤에 오지 않으므로 배경 없는
 * 글자를 둘 수 있다(010 FR-014의 히어로 예외). 이 값을 키우면 그 근거가 무너진다.
 */
export const GLOBE_PEEK = 0.3;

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
 * 넷으로 둔다.
 *
 * - 나라를 골랐다 — 고른 나라가 화면 밖으로 흘러가면 안 된다
 * - 누르고 있다 — 사용자가 돌리는 중이다
 * - **커서가 나라 위에 있다** — 여기서 계속 돌면 툴팁이 가리키는 나라가 커서 아래에서
 *   빠져나간다. 초당 4도면 반지름 387px에서 1초에 약 27px이 밀리므로 곧 눈에 보인다
 * - **랜딩이 나라를 비추고 있다**(010 FR-004) — 같은 이유다. 정면 회전이 끝난 뒤에도 자전이
 *   이어지면 카드가 가리키는 나라가 옆으로 흘러간다. 회전 중에는 아래 `step()`이 자전을
 *   건너뛰지만 그것은 0.6초뿐이고, 절을 읽는 시간은 그보다 길다
 */
export function shouldAutoSpin(s: {
  selectedCountry: unknown;
  spotlightCountry?: unknown;
  grabbing: boolean;
  hoveredCountry: unknown;
}): boolean {
  return (
    s.selectedCountry === null &&
    (s.spotlightCountry ?? null) === null &&
    !s.grabbing &&
    s.hoveredCountry === null
  );
}

/** 위아래 회전의 한계 — 극을 넘어가면 지구본이 뒤집혀 방향 감각을 잃는다(005 FR-002). */
export const PHI_LIMIT = 90;

export function clampPhi(phi: number): number {
  return Math.max(-PHI_LIMIT, Math.min(PHI_LIMIT, phi));
}

export function panelInset(open: boolean, viewportWidth: number): number {
  if (!open || viewportWidth < PANEL_SIDE_MIN_PX) return 0;
  return panelWidth(viewportWidth);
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

  // 별은 장식이므로 보조 기술에 아무것도 알리지 않는다.
  const starCanvas = document.createElement("canvas");
  starCanvas.setAttribute("aria-hidden", "true");

  const reducedMotion = prefersReducedMotion();

  engine = {
    canvas,
    starCanvas,
    stars: [],
    starWidth: 0,
    starHeight: 0,
    starSignature: "",
    parallax: [0, 0],
    pointer: null,
    reducedMotion,
    detachPointer: null,
    projection: geoOrthographic(),
    inertia: createInertia(),
    inertiaY: createInertia(),
    focus: createFocus([0, 0]),
    geo: null,
    frame: null,
    lastTs: 0,
    // `prefers-reduced-motion: reduce`면 **자전만 멈춘다**. 배경을 없애지 않고 드래그도 계속 된다
    // (screens.md §3) — 기능이 사라지지 않는다.
    autoSpinDegPerSec: reducedMotion ? 0 : AUTO_SPIN_DEG_PER_SEC,
    panelInset: 0,
    fill: GLOBE_FILL,
    sink: 0,
    geoSettled: false,
    readyReported: false,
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
    })
    .finally(() => {
      // **성공과 실패를 가르지 않는다**(위 `geoSettled` 주석). `then`이 먼저 도므로
      // 이 시점에는 받아 온 지형이 이미 `engine.geo`에 들어 있다.
      if (engine) engine.geoSettled = true;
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

  listenPointer();
  start();
}

/**
 * 별의 시차를 위해 포인터를 듣는다 (005 FR-036).
 *
 * **`passive`로 듣고 모듈 변수에만 적는다.** rAF 루프가 그 값을 읽어 가므로 이벤트마다 하는
 * 일이 대입 하나뿐이고, React는 이 흐름에 관여하지 않는다.
 *
 * **감속 모드에서는 아예 걸지 않는다.** `parallaxTarget`이 0을 돌려주므로 걸어도 결과가 같지만,
 * 그러면 초당 수십 번의 리스너 호출이 아무것도 하지 않고 배터리만 쓴다.
 *
 * 포인터가 문서를 벗어나면 `null`로 되돌린다 — 그러면 시차가 지수 감쇠로 제자리에 돌아온다.
 * 좌표를 그대로 붙들면 커서가 없는데도 배경이 한쪽으로 밀린 채 남는다.
 */
function listenPointer(): void {
  if (!engine || engine.reducedMotion) return;

  const onMove = (event: PointerEvent) => {
    if (engine) engine.pointer = { x: event.clientX, y: event.clientY };
  };
  const onLeave = () => {
    if (engine) engine.pointer = null;
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  window.addEventListener("blur", onLeave);

  engine.detachPointer = () => {
    window.removeEventListener("pointermove", onMove);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("blur", onLeave);
  };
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
 * 별 배경의 진하기 (`screens.md §2-8` 불투명도 표).
 *
 * 별의 알파 상한(0.28)은 `starfield.ts`가 갖고, 여기서 화면별로 한 번 더 줄인다 —
 * 밀집 화면에서 1급 숫자 뒤로 점이 지나가면 읽기를 방해한다.
 *
 * **지구본과 달리 `placement`를 보지 않는다.** 별은 뉴스 화면에서도 배경이고 조작 대상이 아니다.
 */
const STAR_OPACITY: Record<GlobeDensity, string> = {
  normal: "1",
  dense: "0.5",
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

  /*
   * **별 캔버스를 먼저 붙이고 지구본을 나중에 붙인다.**
   *
   * 둘 다 `position: absolute`다. 같은 쌓임 문맥에서 위치가 지정된 형제끼리는 **나중에 그려지는
   * 쪽이 위**이므로, DOM 순서가 그대로 층 순서가 된다. 흐름 안에 두면(`display: block`) 두
   * 캔버스가 세로로 쌓이고, 한쪽만 `absolute`로 두면 위치가 지정된 쪽이 항상 위로 올라와
   * **별이 지구본 앞을 지나간다** — 고치려던 문제가 그대로 돌아온다.
   */
  if (engine.starCanvas.parentElement !== target) target.appendChild(engine.starCanvas);
  if (engine.canvas.parentElement !== target) target.appendChild(engine.canvas);

  const backdrop = placement === "backdrop";
  layer(engine.canvas);
  engine.canvas.style.filter = backdrop ? "blur(5px)" : "none";
  engine.canvas.style.opacity = backdrop ? BACKDROP_OPACITY[density] : "1";

  layer(engine.starCanvas);
  // 별에는 흐림을 걸지 않는다 — 1px 점은 `blur(5px)`에 통째로 사라진다.
  engine.starCanvas.style.filter = "none";
  engine.starCanvas.style.opacity = STAR_OPACITY[density];
}

/** 두 캔버스가 슬롯을 똑같이 덮게 한다. */
function layer(canvas: HTMLCanvasElement): void {
  canvas.style.pointerEvents = "none";
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
}

function start(): void {
  if (!engine || engine.frame !== null) return;
  const tick = (ts: number) => {
    if (!engine) return;
    const dt = engine.lastTs ? ts - engine.lastTs : 0;
    engine.lastTs = ts;
    // 프레임 비용은 별 배경을 전 화면에 유지할지 판정하는 게이트다(005 FR-036).
    // `?perf=1`이 아니면 `reportFrame`이 곧바로 돌아온다.
    const started = performance.now();
    step(dt);
    reportFrame(performance.now() - started);
    engine.frame = requestAnimationFrame(tick);
  };
  engine.frame = requestAnimationFrame(tick);
}

function step(dtMs: number): void {
  if (!engine || dtMs <= 0) return;
  const state = useGlobeStore.getState();
  const { hoveredCountry, selectedCountry, highlightedCountries, spotlightCountry, topicCountries } =
    state;

  /*
   * 렌더러가 받는 강조 목록은 **하나다**(010 FR-004). 목록에 없는 나라는 0.22로 낮춰지므로
   * 비추는 나라만 밝게 남는다 — 랜딩이 원하는 것이 정확히 그것이고 `render.ts`가 이미 한다.
   *
   * 둘 중 비어 있지 않은 쪽을 고른다. 뉴스 화면은 `spotlightCountry`를 채우지 않고 랜딩은
   * `highlightedCountries`(업종 행 호버, 005 FR-023)를 채우지 않으므로 둘이 동시에 차는 일이
   * 없다. 합치거나 우선순위를 만들면 쓰이지 않는 분기가 생긴다.
   */
  const highlights =
    highlightedCountries.length > 0
      ? highlightedCountries
      : spotlightCountry
        ? [spotlightCountry]
        : highlightedCountries;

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

  // 패널(뉴스)과 나라 칸(랜딩)이 같은 장치로 오른쪽을 비운다 — 동시에 참인 경우는 없다.
  const insetTarget = Math.max(
    panelInset(focused, window.innerWidth),
    asideInset(state.globeAside, window.innerWidth),
  );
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

  /*
   * **아래로 가라앉는 것도 같은 방식으로 다가간다**(010 FR-003a). 랜딩 첫 칸에서 1이고 그
   * 뒤로는 0이다. 즉시 바꾸면 칸이 넘어가는 순간 지구본이 화면 아래에서 툭 튀어 오른다.
   *
   * `leaveStage`가 이 값을 비우므로(스토어) 랜딩을 떠나면 저절로 중앙으로 돌아온다 —
   * **다른 화면의 지구본 자리는 이 기능이 생겨도 그대로다.**
   */
  const sinkTarget = state.globeSunken ? 1 : 0;
  engine.sink += (sinkTarget - engine.sink) * approach;
  if (Math.abs(sinkTarget - engine.sink) < 0.001) engine.sink = sinkTarget;

  /*
   * **시차도 같은 방식으로 다가간다**(005 FR-036). 포인터 좌표를 그대로 쓰면 커서를 움직일
   * 때마다 배경이 툭 밀린다. 포인터가 문서를 벗어나면 목표가 0이 되므로 저절로 제자리로
   * 돌아온다.
   */
  const target = parallaxTarget(engine.pointer, window.innerWidth, window.innerHeight, engine.reducedMotion);
  engine.parallax[0] += (target[0] - engine.parallax[0]) * approach;
  engine.parallax[1] += (target[1] - engine.parallax[1]) * approach;

  /*
   * **상자 크기는 한 번만 읽는다.** 두 캔버스가 같은 슬롯을 쓰는데, 읽기와 쓰기를 번갈아 하면
   * 브라우저가 프레임마다 레이아웃을 다시 계산한다.
   */
  const parent = engine.canvas.parentElement;
  const cssW = parent?.clientWidth ?? 0;
  const cssH = parent?.clientHeight ?? 0;
  if (cssW === 0 || cssH === 0) return;
  const dpr = window.devicePixelRatio || 1;

  resizeToHost(cssW, cssH, dpr, engine.panelInset, engine.fill, engine.sink);
  // 별을 파내는 고리도 후광과 같은 폭이어야 둘이 맞물린다.
  drawStarLayer(cssW, cssH, dpr, HALO_OUTER);
  renderGlobe(
    engine.canvas,
    engine.projection,
    engine.geo,
    hoveredCountry,
    highlights,
    selectedCountry,
    topicCountries,
  );

  /*
   * **여기가 "지구본이 준비됐다"의 정의다** (010 FR-020 · `store.ts`의 `renderReady`).
   *
   * 랜딩은 첫 그림에 지구본이 없는 화면을 보이지 않으려고 가림막을 두는데, 그 가림막이
   * 언제 걷힐지는 **엔진만 알 수 있다.** 화면이 대신 판단하려면 지형 프로미스와 rAF 루프를
   * 둘 다 들여다봐야 하고, 그러면 `geo.ts`의 캐시 정책이 랜딩 컴포넌트로 새어 나간다.
   *
   * **`renderGlobe` 뒤에 두는 것이 요점이다.** 지형이 도착한 것만으로 알리면 가림막이
   * 걷히는 프레임에 캔버스는 아직 구체만 그려져 있다 — 지형이 실린 그림이 **이미 한 장
   * 나와 있어야** 검정이 걷히는 순간 대륙이 보인다.
   *
   * `readyReported`가 없으면 매 프레임 스토어를 건드린다. 스토어 쪽도 멱등이지만
   * (`markRenderReady`) 초당 60번 부를 이유가 없다.
   */
  if (!engine.readyReported && engine.geoSettled) {
    engine.readyReported = true;
    useGlobeStore.getState().markRenderReady();
  }
}

/**
 * 별 배경을 그린다 (005 FR-036).
 *
 * **감속 모드에서는 서명이 같으면 다시 그리지 않는다.** 그때는 움직이는 것이 없으므로 매 프레임
 * 같은 그림을 다시 칠하는 것이 순수한 낭비다. 서명에 지구본의 자리를 넣는 이유는 패널이 열려
 * 지구본이 옮겨 앉으면 **파낸 자리도 함께 움직여야** 하기 때문이다.
 */
function drawStarLayer(cssW: number, cssH: number, dpr: number, haloOuter: number): void {
  if (!engine) return;

  const backing = backingSize(cssW, cssH, dpr);
  if (engine.starCanvas.width !== backing.w || engine.starCanvas.height !== backing.h) {
    engine.starCanvas.width = backing.w;
    engine.starCanvas.height = backing.h;
    // 백킹 스토어를 바꾸면 그림이 지워지므로 서명을 비워 다시 그리게 한다.
    engine.starSignature = "";
  }

  if (engine.starWidth !== cssW || engine.starHeight !== cssH) {
    engine.starWidth = cssW;
    engine.starHeight = cssH;
    // **크기가 바뀔 때만 다시 배치한다** — 매 프레임 만들면 별이 프레임마다 다른 자리에 나타난다.
    engine.stars = createStars(cssW, cssH);
    engine.starSignature = "";
  }

  const [cx, cy] = engine.projection.translate();
  const r = engine.projection.scale();
  const signature = `${cssW}x${cssH}|${Math.round(cx)}|${Math.round(cy)}|${Math.round(r)}`;
  if (engine.reducedMotion && engine.starSignature === signature) return;
  engine.starSignature = signature;

  drawStars(engine.starCanvas, engine.stars, {
    color: readPalette()["--color-star"],
    timeMs: engine.lastTs,
    parallax: engine.parallax,
    reduced: engine.reducedMotion,
    occluder: r > 0 ? { cx, cy, r } : null,
    haloOuter,
  });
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
function resizeToHost(
  cssW: number,
  cssH: number,
  dpr: number,
  insetRight = 0,
  fill = GLOBE_FILL,
  sink = 0,
): void {
  if (!engine) return;
  if (cssW === 0 || cssH === 0) return;

  const backing = backingSize(cssW, cssH, dpr);
  if (engine.canvas.width !== backing.w || engine.canvas.height !== backing.h) {
    engine.canvas.width = backing.w;
    engine.canvas.height = backing.h;
  }
  fitProjection(engine.projection, cssW, cssH, insetRight, fill, sink);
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
  /**
   * 아래로 가라앉은 정도 (0~1, 010 FR-003a). 0이면 중앙, 1이면 아래쪽에 지름의
   * {@link GLOBE_PEEK}만 남는다. 중간값은 그 사이를 선형으로 잇는다 — 엔진이 매 프레임
   * 목표로 다가가므로 이 함수는 계산만 한다.
   */
  sink = 0,
): GeoProjection {
  // 반지름도 남는 폭을 본다 — 중심만 옮기면 좁은 화면에서 지구본이 패널 뒤로 파고든다.
  const free = cssW - insetRight;
  const radius = (Math.min(free, cssH) * fill) / 2 - 2;

  /*
   * 가라앉은 중심의 y다. 위쪽 끝(`cy - radius`)이 `cssH - PEEK × 지름`에 오게 두면 아래쪽에
   * 남는 띠가 정확히 지름의 `PEEK`가 된다. 화면 높이가 아니라 **지름**을 기준으로 삼는 것이
   * 의도다 — 높이 기준이면 짧은 화면에서 남는 몫이 지구본 크기와 무관하게 달라진다.
   */
  const sunkenY = cssH - GLOBE_PEEK * 2 * radius + radius;
  const centerY = cssH / 2;

  return projection
    .scale(radius)
    .translate([free / 2, centerY + (sunkenY - centerY) * sink]);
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
  engine.detachPointer?.();
  engine.canvas.remove();
  engine.starCanvas.remove();
  engine = null;
}
