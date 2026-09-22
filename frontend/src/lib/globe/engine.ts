"use client";

import { geoOrthographic, type GeoProjection } from "d3-geo";
import type { CountryCode } from "@/api/news";
import { loadGlobeGeo, type GlobeGeo } from "./geo";
import { flagsVersion, loadGlobeFlags } from "./flags";
import { paletteVersion } from "./palette";
import { createFocus, type Focus } from "./focus";
import { createInertia, type Inertia } from "./inertia";
import { useGlobeStore, type GlobeDensity, type GlobePlacement } from "./store";
import { renderGlobe } from "./render";
import { prefersReducedMotion } from "@/lib/motion";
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
  /**
   * 캔버스에 마지막으로 반영한 배치와 진하기 (005 FR-028 · 2026-09-21).
   *
   * <p>⚠️ <b>모듈 변수가 아니라 엔진의 수명에 묶는다.</b> `destroyGlobeEngine()`이 엔진을
   * 버릴 때 이 값도 사라져야 다음 `initGlobeEngine()`이 새 캔버스에 처음부터 스타일을 반영한다.
   * `backdropLayers.test.ts`가 실제로 엔진을 정리하고 다시 만드는 길을 지난다. 바깥에 남기면
   * 새 캔버스가 이미 반영됐다고 오인한다. 아직 한 번도 반영하지 않았으면 `null`이다.
   */
  applied: { placement: GlobePlacement; density: GlobeDensity } | null;
  /**
   * 아직 `step()`에 넘기지 않고 쌓아 둔 시간 (ms).
   *
   * <p>건너뛴 프레임의 몫도 `step(dt)`에 넘겨야 자전과 패널 애니메이션이 느려지지 않는다.
   * 그래서 배경에서 그리지 않은 시간을 이 값에 모은다.
   *
   * <p>⚠️ `applied`와 같은 이유로 모듈 변수가 아니라 엔진에 둔다. `destroyGlobeEngine()`이
   * 엔진을 버릴 때 함께 사라져야 다음 `initGlobeEngine()`이 0에서 시작한다.
   */
  pendingMs: number;
  /**
   * 캔버스에 마지막으로 그린 그림의 서명 ({@link globeRenderSignature} · 2026-09-21).
   *
   * <p>같은 서명이면 `renderGlobe`를 건너뛴다. 아직 한 장도 그리지 않았으면 `null`이라
   * 첫 프레임은 반드시 그려진다.
   *
   * <p>⚠️ `applied`·`pendingMs`와 같은 이유로 모듈 변수가 아니라 엔진에 둔다.
   * `destroyGlobeEngine()`이 엔진을 버릴 때 함께 사라져야 다음 `initGlobeEngine()`이
   * 새 캔버스를 이미 그린 것으로 오인하지 않는다.
   */
  rendered: string | null;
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

/**
 * 렌더러가 받는 **강조 목록 하나**를 정한다 — 목록 밖은 `light.ts`의 `COUNTRY_FILL_ALPHA.dimmed`로
 * 낮춰지므로, 여기서 고른 나라만 밝게 남는다(005 FR-023 · 010 FR-004).
 *
 * <p><b>비어 있지 않은 쪽 하나를 고른다.</b> 셋을 합치거나 서로 섞으면 "업종 행을 가리키는 동안
 * 고른 나라도 같이 밝은" 상태가 생겨 무엇을 묻고 있는지가 흐려진다.
 *
 * <p>★ <b>`selectedCountry`가 2026-09-22에 들어왔다</b>(오너 보고 — *"뉴스 페이지 지구본은
 * 안 되어 있다"*). 나라를 고르면 물러나는 그림은 랜딩에만 있었고 `/news`에는 없었다. 두 화면이
 * 같은 렌더러를 쓰는데도 갈렸던 이유는 <b>고르는 통로가 달라서다</b> — 랜딩은 `spotlight()`,
 * 뉴스는 `select()`를 쓴다(그 둘을 나눈 이유는 `store.ts`의 `spotlightCountry` 주석에 있다).
 * 나뉜 것은 <b>자리와 크기</b>이고 강조까지 나눌 이유는 없었다.
 *
 * <p><b>가리킨 나라는 고름이 흐릴 때만 함께 남긴다.</b> `/news`의 지구본은 조작 대상이라, 고른
 * 나라를 보는 동안에도 다른 나라를 가리켜 견주고 그 자리에서 바꾼다(그래서 `shouldLabelCountry`가
 * 그때 코드를 둘 다 적는다). 가리킨 나라까지 물러나게 하면 <b>커서가 닿은 것이 물러나는</b>
 * 그림이 되어, 국기가 옅어지는 것 말고는 손이 닿았다는 신호가 테두리 0.2px뿐이다.
 *
 * <p>⚠️ <b>업종 행(`highlightedCountries`)에서는 가리킴을 빼 주지 않는다.</b> 그 목록은 "이 업종
 * 토픽이 있는 나라"라는 <b>답</b>이고, 목록 밖을 가리켰다고 밝히면 커서가 답을 뒤집는다 —
 * 그쪽에서 흐림이 이기는 이유는 `light.ts`의 `countryPaint` 주석에 있다.
 */
export function highlightList(s: {
  highlightedCountries: readonly CountryCode[];
  spotlightCountry: CountryCode | null;
  selectedCountry: CountryCode | null;
  hoveredCountry: CountryCode | null;
}): readonly CountryCode[] {
  if (s.highlightedCountries.length > 0) return s.highlightedCountries;
  if (s.spotlightCountry) return [s.spotlightCountry];
  if (!s.selectedCountry) return s.highlightedCountries;
  // 같은 나라를 두 번 넣지 않는다 — 서명이 목록을 그대로 이어 붙이므로(`globeRenderSignature`)
  // `kr`과 `kr,kr`이 다른 문자열이 되어, 고른 나라에 커서를 올리기만 해도 다시 그린다.
  return s.hoveredCountry && s.hoveredCountry !== s.selectedCountry
    ? [s.selectedCountry, s.hoveredCountry]
    : [s.selectedCountry];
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

  const reducedMotion = prefersReducedMotion();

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
    autoSpinDegPerSec: reducedMotion ? 0 : AUTO_SPIN_DEG_PER_SEC,
    panelInset: 0,
    fill: GLOBE_FILL,
    sink: 0,
    geoSettled: false,
    readyReported: false,
    applied: null,
    pendingMs: 0,
    rendered: null,
    unsubscribe: null,
  };

  // 지형은 첫 페인트 이후 idle에 온다. 오기 전에는 구체만 그린다.
  loadGlobeGeo()
    .then((geo) => {
      if (engine) engine.geo = geo;
      /*
       * 국기는 **지형이 온 뒤에** 받는다(2026-09-17). 지형 없이는 그릴 영토가 없으므로
       * 먼저 받아 봐야 쓸 데가 없고, 이 시점이면 LCP가 지난 뒤라 이미지 디코드가 첫 페인트를
       * 막지 않는다. 받을 나라도 여기서 정해진다 — `geo`가 못 찾은 나라는 애초에 안 그린다.
       *
       * **`await`하지 않는다.** 국기가 늦거나 실패해도 지구본은 식별색으로 돌아간다
       * (`render.ts`의 국기 없을 때 분기).
       */
      loadGlobeFlags(geo.countries.map((c) => c.code));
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

  start();
}

/**
 * 배경 불투명도 (FR-028 · `screens.md §3`).
 *
 * <p>뉴스를 떠나면 지구본이 흐려지면서 진하기가 이 값까지 내려간다. 검은 하늘 위에
 * 얹히므로 <b>낮을수록 지구본에 어두운 막이 두꺼운 것처럼 보인다.</b>
 * 정보 밀도가 높은 화면이 한 단 낮은 것이 그 이유다 — 1급 숫자의 배경 대비를 해치면
 * 안 된다(§1 ⑥).
 *
 * <p><b>2026-09-17에 두 번 올렸다.</b> 16%·10% → 28%·18% → **36%·24%**(둘 다 오너 요청).
 * 두 번째 요청은 *"카드 배경에 반투명 blur로 뒷 우주가 흐릿하게 보이도록"*이었는데,
 * <b>카드만 얇게 해서는 되지 않는 일이었다.</b> `glass`를 90%에서 85%로 내려도 22개 화면에서는
 * 아무것도 달라지지 않았다 — 카드 뒤에 있던 것(28%의 구체)이 바탕과 채널차 12.6이라
 * <b>비쳐 봐야 같은 색</b>이었기 때문이다. 유리는 뒤에 볼 것이 있어야 유리가 된다.
 *
 * <p>올리는 쪽은 대비를 깎아먹으므로 상한이 있다 — 맨몸 3급(`ink-faint`)이 이 층 위에서
 * 4.5:1을 잃는 지점이 **44%**다(40%는 지나고 44%에서 `light.test.ts`가 빨개진다. 실측했다).
 * 36%는 그 아래에 한 단 여유를 두고 선 값이다.
 *
 * <p><b>둘의 간격은 유지한다.</b> 밀집 화면이 한 단 낮은 이유(1급 숫자의 배경 대비)는 그대로라
 * 같은 비율로 함께 올렸다 — 한쪽만 올리면 두 모드가 다른 화면처럼 보인다.
 */
export const BACKDROP_OPACITY: Record<GlobeDensity, string> = {
  normal: "0.36",
  dense: "0.24",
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
 *
 * <p><b>같은 배치와 진하기는 다시 쓰지 않는다</b>(2026-09-21). 선택자 없는
 * `useGlobeStore.subscribe`는 스토어의 모든 `set`에 이 함수를 부른다. 포인터를 흘리면
 * `layer()`의 인라인 스타일 여섯 줄과 필터·불투명도, `<html>`의 `data-globe-placement`까지
 * 같은 값으로 다시 적히고, 실측에서 포인터 이동 400번에 `<html>` 속성 쓰기가 400번 따라붙었다.
 *
 * <p>⚠️ <b>다만 그 쓰기가 비쌌던 것은 아니다.</b> `--glass-alpha`가 이 속성을 선택자로 읽으므로
 * 문서 전체의 스타일 재계산을 부를 것으로 보고 가드를 걸었는데, <b>재 보니 그렇지 않았다</b> —
 * 같은 값을 다시 적는 동안 `RecalcStyleCount`는 가드 전에도 0이었다(Chrome 140 · CDP
 * `Performance.getMetrics`). 브라우저가 이미 흡수하고 있었다. 그러므로 이 가드가 지운 것은
 * <b>측정된 비용이 아니라 불필요한 DOM 쓰기</b>다. 되돌릴 이유는 없지만, 여기서 성능 개선을
 * 주장하지는 않는다. 이 변경에서 실제로 줄어든 시간은 `GlobeStage` 쪽에 있다.
 *
 * <p>⚠️ <b>캔버스 재부착은 이 가드보다 먼저 한다.</b> 슬롯이 교체됐는데 값만 같다고 먼저
 * 돌아가면 캔버스는 새 슬롯에 영영 붙지 않는다. 스타일 쓰기만 건너뛰고 DOM 귀속은 늘 확인한다.
 */
function attach(placement: GlobePlacement, density: GlobeDensity): void {
  if (!engine) return;
  const target = document.getElementById("globe-backdrop");
  if (!target) return;

  if (engine.canvas.parentElement !== target) target.appendChild(engine.canvas);

  const applied = engine.applied;
  if (applied !== null && applied.placement === placement && applied.density === density) return;
  engine.applied = { placement, density };

  const backdrop = placement === "backdrop";
  layer(engine.canvas);
  engine.canvas.style.filter = backdrop ? "blur(5px)" : "none";
  engine.canvas.style.opacity = backdrop ? BACKDROP_OPACITY[density] : "1";

  /*
   * 카드의 알파가 이 표시를 읽는다 (`globals.css`의 `--glass-alpha`).
   *
   * **여기서 적는 이유는 이 함수가 이미 답을 알기 때문이다.** 지구본이 무대에 서는지 배경으로
   * 깔리는지에 따라 캔버스 불투명도를 바로 윗줄에서 정하고 있고, 카드가 얼마나 투명해도 되는지는
   * **정확히 같은 질문**에 달려 있다 — 카드 뒤가 100%의 구체인가 36%의 배경인가. 두 값을 다른
   * 곳에서 정하면 한쪽만 바뀌는 날이 온다.
   *
   * `<html>`에 적는 것은 `--nav-w`(레일 접힘)와 같은 방식이다. React 상태로 나르면 값 하나
   * 때문에 22개 화면의 카드가 리렌더된다.
   */
  document.documentElement.dataset.globePlacement = placement;
}

/** 캔버스가 슬롯을 그대로 덮게 한다. */
function layer(canvas: HTMLCanvasElement): void {
  canvas.style.pointerEvents = "none";
  canvas.style.position = "absolute";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
}

/**
 * 배치별 그리기 간격 (005 FR-028).
 *
 * <p><b>`backdrop`은 초당 24장이면 충분하다.</b> 한 장마다 육지 177개 feature를 다시 투영해
 * path를 만들고 두 번 채운 뒤 한 번 스트로크한다(`render.ts`). `/stocks`에서는 그 위에
 * `backdrop-filter: blur(22px)`인 유리 카드가 5~7개 놓여, 캔버스가 바뀔 때마다 카드의
 * backdrop-filter도 다시 계산한다. 반면 자동 자전은 초당 4도라 24장으로 나누면 한 장에
 * 0.17도이고, `attach()`가 건 `blur(5px)`와 36% 이하의 불투명도에서는 구분할 수 없다.
 *
 * <p><b>`stage`는 줄이지 않는다.</b> `/news`와 랜딩(`/`)에서는 `filter: none`·`opacity: 1`인
 * 지구본을 직접 드래그하고 정면 회전이 손을 따라와야 하므로 간격 0으로 매 프레임 그린다.
 * 랜딩도 `stage`라 배경의 첫 장이 최대 41.7ms 늦어지는 것과 무관하고, 배경에서는
 * `markRenderReady()`가 지형 조회 완료(`geoSettled`)까지 함께 기다리므로 가림막(010 FR-020)에
 * 영향을 주지 않는다.
 *
 * <p>⚠️ 이 값은 움직임의 속도가 아니라 <b>그림을 새로 만드는 장수</b>만 줄인다. 건너뛴 시간은
 * {@link planGlobeTick}이 다음 `step(dt)`로 넘긴다. 120장의 평균을 8ms 예산과 견주는
 * `reportFrame` 게이트(005 FR-036)를 바꾸거나, 배경의 blur·불투명도를 걷어 디테일이 보이게
 * 만들면 이 상한도 다시 잰다.
 */
export const GLOBE_DRAW_INTERVAL_MS: Record<GlobePlacement, number> = {
  backdrop: 1000 / 24,
  stage: 0,
};

/**
 * `placement`가 바뀐 바로 그 틱에 간격도 바뀌어야 하므로 현재 배치에서 직접 찾는다.
 *
 * <p>{@link globeDpr}과 같은 이유로 순수 함수다 — 배선 안에 두면 테스트가 닿지 않는다.
 */
export function globeDrawIntervalMs(placement: GlobePlacement): number {
  return GLOBE_DRAW_INTERVAL_MS[placement];
}

/** rAF 배선과 시간 누적 규칙을 갈라 테스트하기 위한 {@link planGlobeTick}의 결과다. */
export interface GlobeTick {
  /** 이번 틱에 `step()`을 돌리는가. */
  draw: boolean;
  /** 돌린다면 `step()`에 넘길 시간. 건너뛴 프레임의 몫이 들어 있다. */
  dtMs: number;
  /** 다음 틱으로 넘길 시간. */
  pendingMs: number;
}

/**
 * 건너뛴 시간까지 모아 `step(dt)`에 넘기되, 목표 간격을 넘은 몫은 다음 장으로 이월한다.
 *
 * <p>⚠️ 초과분을 0으로 버리면 60Hz에서 41.67ms를 처음 넘는 세 번째 프레임(50.0ms)마다
 * 그려 초당 20장으로 떨어진다. 다음 장으로 넘기면 5프레임에 2장, 곧 초당 24장이 되고
 * 30·50·120·144Hz에서도 같은 장수를 지킨다. 프레임당 `delta`만 `step()`에 넘기는 쪽도
 * 고르지 않았다 — 자동 자전과 `approach = 1 - Math.pow(0.001, dtMs / 600)`인 패널
 * 애니메이션이 함께 느려지기 때문이다.
 *
 * <p><b>남길 몫은 한 간격까지만 둔다.</b> 상한이 없으면 5초 멈춘 탭이 돌아온 뒤 밀린
 * 4,958ms를 60Hz에서 약 197프레임(3.3초) 동안 나눠 쓰며, 그동안 자전이 2.5배 속도로 몰아친다
 * (매 프레임 16.7ms가 흐르는데 `dt`는 41.7ms씩 나간다). 상한을 두면 밀린 시간은
 * 그 한 장의 `dt`로 나가고 곧바로 초당 24장으로 돌아온다. 여기서 자르는 것은 시간이 아니다 —
 * `dtMs + pendingMs`는 들어온 누적값과 항상 같고, 남긴 몫도 다음 장의 `dt`로 흘러간다.
 *
 * <p>은하(`components/shell/GalaxyBackground.tsx`)는 `elapsed`와 `sinceDraw`를 따로 두지만,
 * 지구본은 이 누적값 하나가 흐른 시간과 그릴 간격을 함께 맡으므로 `dt = 쌓인 시간 - 남길 시간`으로
 * 나눈다. `stage`의 간격 0에서는 남길 몫도 0이라 배경에서 넘어올 때 쌓여 있던 시간까지 그
 * 프레임에 함께 나간다.
 */
export function planGlobeTick(pendingMs: number, intervalMs: number): GlobeTick {
  if (pendingMs < intervalMs) return { draw: false, dtMs: 0, pendingMs };
  const carry = Math.min(pendingMs - intervalMs, intervalMs);
  return { draw: true, dtMs: pendingMs - carry, pendingMs: carry };
}

function start(): void {
  if (!engine || engine.frame !== null) return;
  const tick = (ts: number) => {
    if (!engine) return;
    const delta = engine.lastTs ? ts - engine.lastTs : 0;
    engine.lastTs = ts;
    // 프레임 비용은 별 배경을 전 화면에 유지할지 판정하는 게이트다(005 FR-036).
    // `?perf=1`이 아니면 `reportFrame`이 곧바로 돌아온다.
    const started = performance.now();
    const plan = planGlobeTick(
      engine.pendingMs + delta,
      globeDrawIntervalMs(useGlobeStore.getState().placement),
    );
    engine.pendingMs = plan.pendingMs;
    if (plan.draw) step(plan.dtMs);
    // 건너뛴 틱의 실제 비용(거의 0)도 넘긴다. 그린 장만 재면 120장 평균이 "그린 장의 평균"으로
    // 바뀌어 8ms 예산 게이트(005 FR-036)가 실제보다 나쁘게 나온다.
    reportFrame(performance.now() - started);
    engine.frame = requestAnimationFrame(tick);
  };
  engine.frame = requestAnimationFrame(tick);
}

/**
 * 이번 프레임의 그림을 정하는 값 전부 ({@link globeRenderSignature}).
 *
 * <p>`renderGlobe`가 읽는 것을 하나도 빠뜨리지 않는 것이 이 타입의 일이다. 빠뜨리면
 * 그 값이 바뀐 프레임이 조용히 건너뛰어지고, 화면은 낡은 그림인 채로 콘솔은 조용하다.
 */
export interface GlobeRenderInputs {
  /** `projection.rotate()`의 경도. */
  lambda: number;
  /** `projection.rotate()`의 위도. `gamma`는 엔진이 건드리지 않으므로 넣지 않는다. */
  phi: number;
  /** `projection.translate()` — 구의 중심(CSS px). 패널·나라 칸이 열리면 옮겨 앉는다. */
  translateX: number;
  translateY: number;
  /** `projection.scale()` — 구의 반지름(CSS px). */
  scale: number;
  hovered: CountryCode | null;
  selected: CountryCode | null;
  /** 밝게 남길 나라(005 FR-023 · 010 FR-004). 목록 밖은 `light.ts`의 `COUNTRY_FILL_ALPHA.dimmed`로 낮춰진다. */
  highlights: readonly CountryCode[];
  /**
   * 지형이 도착했는가.
   *
   * <p>지형 자체를 서명에 풀지 않는다. `engine.geo`는 `loadGlobeGeo()`가 한 번 채우고
   * 그 뒤로 바뀌지 않으므로(위 `initGlobeEngine`) 도착 여부 한 비트로 충분하다.
   */
  hasGeo: boolean;
  /** `palette.ts`의 `paletteVersion()` — 테마가 바뀌면 오른다. */
  palette: number;
  /** `flags.ts`의 `flagsVersion()` — 국기가 한 장 도착할 때마다 오른다. */
  flags: number;
  /**
   * 캔버스 백킹 스토어 크기 (`canvas.width` · `canvas.height`).
   *
   * <p>⚠️ <b>이 둘이 서명에서 빠지면 빈 캔버스가 화면에 남는다.</b> `resizeToHost`가
   * `canvas.width`/`height`에 값을 쓰는 순간 캔버스가 지워지는데, 창 크기·DPR·패널 폭이
   * 바뀐 프레임에서 그리기를 건너뛰면 그 지워진 상태가 그대로 보인다. 특히 DPR만 바뀌는
   * 경로(모니터를 옮기거나 브라우저 확대)는 투영이 CSS 픽셀 기준이라 `translate`·`scale`이
   * 그대로여서, 이 두 값 말고는 달라지는 것이 없다.
   */
  backingW: number;
  backingH: number;
}

/**
 * 같은 그림인지 가리는 서명 (005 FR-028 · 2026-09-21).
 *
 * <p><b>왜 필요한가.</b> `shouldAutoSpin`이 거짓이면 지구본은 완전히 멈춘다 — 나라를
 * 골랐거나, 누르고 있거나, 커서가 나라 위에 있거나, 랜딩이 나라를 비추는 동안이다.
 * `prefers-reduced-motion: reduce`에서는 `autoSpinDegPerSec`가 0이라 처음부터 끝까지
 * 멈춰 있다. 그런데도 `step()`이 조건 없이 `renderGlobe`를 부르면 육지 177개 feature를
 * 초당 24~60번 다시 투영해 두 번 채우고 한 번 스트로크한다(`render.ts`) — 화면에는
 * 아무 변화도 없는 일이다.
 *
 * <p><b>왜 문자열인가.</b> 값을 필드마다 견주는 쪽도 된다. 다만 그러면 직전 프레임의 값을
 * 담을 객체를 엔진에 두고 필드가 늘 때마다 비교문도 함께 늘려야 하므로, 넣는 자리와 견주는
 * 자리가 둘로 갈린다. 문자열은 그 둘을 이 함수 하나로 합치고 엔진은 지난 문자열만 들고 있다.
 * <b>필드를 빠뜨리는 것을 문자열이 막아 주지는 않는다</b> — 이 배열에서 빠뜨려도 결과는 같다.
 * 그래서 {@link GlobeRenderInputs}의 필드를 빠짐없이 넣었는지는 테스트가 지킨다
 * (`__tests__/renderSignature.test.ts`의 "모든 입력이 서명에 들어 있다").
 *
 * <p><b>반올림하지 않는다.</b> `0.0001`도 바뀌면 다른 서명이어야 한다. 뭉개면 그 자릿수
 * 아래의 움직임이 통째로 사라지는데, 이 엔진에는 끝으로 갈수록 한없이 작아지는 움직임이
 * 셋 있다 — `focus`의 정면 회전 마지막 구간, `inertia`가 잦아드는 꼬리, 그리고 패널·크기·
 * 가라앉기의 지수 감쇠(`approach`)다. 뒤의 것들은 0.5px·0.001에서 목표에 붙이지만
 * 붙기 전까지는 그보다 잘게 움직인다. 그리고 뭉개서 얻을 것도 없다: 여기서 걸러 내려는
 * 것은 "거의 같은 프레임"이 아니라 <b>아무것도 바뀌지 않은 프레임</b>이고, 그 프레임은
 * 반올림 없이도 완전히 같은 값을 낸다.
 */
export function globeRenderSignature(i: GlobeRenderInputs): string {
  return [
    i.lambda,
    i.phi,
    i.translateX,
    i.translateY,
    i.scale,
    // `null`과 빈 문자열을 가르려고 `-`를 쓴다. 나라 코드는 두 글자라 섞이지 않는다.
    i.hovered ?? "-",
    i.selected ?? "-",
    i.highlights.join(","),
    i.hasGeo ? 1 : 0,
    i.palette,
    i.flags,
    i.backingW,
    i.backingH,
  ].join("|");
}

function step(dtMs: number): void {
  if (!engine || dtMs <= 0) return;
  const state = useGlobeStore.getState();
  const { hoveredCountry, selectedCountry, highlightedCountries, spotlightCountry } =
    state;

  // 어느 나라를 밝게 남길지는 `highlightList`가 정한다 — 셋이 들어오는 자리라 분기를
  // 캔버스 루프 안에 두면 테스트로 잴 수 없다(`__tests__/highlightList.test.ts`).
  const highlights = highlightList({
    highlightedCountries,
    spotlightCountry,
    selectedCountry,
    hoveredCountry,
  });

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
   * **상자 크기는 한 번만 읽는다.** 읽기와 쓰기를 번갈아 하면 브라우저가 프레임마다
   * 레이아웃을 다시 계산한다.
   */
  const parent = engine.canvas.parentElement;
  const cssW = parent?.clientWidth ?? 0;
  const cssH = parent?.clientHeight ?? 0;
  if (cssW === 0 || cssH === 0) return;

  /*
   * ⚠️ **DPR은 여기서 한 번만 정하고 렌더러에 넘긴다.** 그전에는 이 함수와
   * `render.ts`의 `renderGlobe`가 각자 `window.devicePixelRatio`를 읽었다. 그 상태로
   * 한쪽에만 상한을 걸면 백킹 스토어 배율(`resizeToHost`)과 컨텍스트 배율
   * (`ctx.setTransform`)이 어긋나 **그려지는 자리와 눌리는 자리가 달라진다.**
   *
   * 배율이 어긋나면 어디까지 밀리는지는 아래 `resizeToHost`의 경고에 실측이 남아 있다 —
   * DPR 1.5에서 클릭 판정이 구 반지름의 47%만큼 밀렸다(2026-09-02). 화면은 멀쩡해 보여
   * 알아채기 어려우므로, 배율을 두 곳에서 읽는 구조로 되돌리지 않는다.
   */
  const dpr = globeDpr(state.placement, window.devicePixelRatio);

  resizeToHost(cssW, cssH, dpr, engine.panelInset, engine.fill, engine.sink);

  /*
   * **그림이 그대로면 다시 그리지 않는다** (005 FR-028 · 2026-09-21).
   *
   * 서명은 `resizeToHost` **뒤에** 만든다. 그 함수가 `fitProjection`으로 투영을 옮기고
   * 백킹 스토어 크기를 바꾸므로, 앞에서 만들면 이번 프레임이 아니라 지난 프레임의 그림을
   * 재는 꼴이 된다. 크기를 바꾼 프레임은 캔버스가 지워진 상태라 반드시 다시 그려야 하는데,
   * 서명이 그 크기를 담고 있으니 저절로 그렇게 된다.
   */
  const [rotLambda, rotPhi] = engine.projection.rotate();
  const [centerX, centerY] = engine.projection.translate();
  const signature = globeRenderSignature({
    lambda: rotLambda,
    phi: rotPhi,
    translateX: centerX,
    translateY: centerY,
    scale: engine.projection.scale(),
    hovered: hoveredCountry,
    selected: selectedCountry,
    highlights,
    hasGeo: engine.geo !== null,
    palette: paletteVersion(),
    flags: flagsVersion(),
    backingW: engine.canvas.width,
    backingH: engine.canvas.height,
  });
  if (signature !== engine.rendered) {
    engine.rendered = signature;
    renderGlobe(
      engine.canvas,
      dpr,
      engine.projection,
      engine.geo,
      hoveredCountry,
      highlights,
      selectedCountry,
    );
  }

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
   * ⚠️ **위의 서명 분기 안으로 들여놓지 않는다.** 건너뛴 프레임에서도 여기는 지나가야
   * 한다. 안 그러면 지형이 도착한 뒤 아무것도 바뀌지 않는 화면 — `prefers-reduced-motion`이나
   * 랜딩이 나라를 비추는 동안 — 에서 이 분기가 영영 오지 않아 랜딩 가림막이 **열리지 않는
   * 문**이 된다(010 FR-020). 건너뛰었다는 것은 그림이 이미 나와 있다는 뜻이므로,
   * 바로 위 문단이 요구하는 "한 장 나와 있어야 한다"는 그대로 지켜진다.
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
 * 배치별 DPR 상한 (005 FR-028).
 *
 * <p><b>`backdrop`은 DPR 1이면 충분하다.</b> `attach()`가 캔버스에 `blur(5px)`를 걸고
 * 진하기를 {@link BACKDROP_OPACITY}(36%, 밀집 화면 24%)까지 내리므로, 해상도로 얻은
 * 디테일을 블러가 도로 지운다. 1920×1080·DPR 2면 백킹 스토어가 3840×2160(830만 픽셀)이고
 * 그 결과가 블러를 지나 36%로 깔린다 — 상한을 걸면 207만 픽셀이다.
 *
 * <p><b>반면 `stage`에서는 낮추지 않는다.</b> `/news`의 지구본은 같은 `attach()`가
 * `filter: none`·`opacity: 1`로 세우는 1급 요소다. 지워 줄 블러가 없으므로 여기서 DPR을
 * 내리면 해안선 계단이 그대로 보인다.
 */
export const GLOBE_DPR_CAP: Record<GlobePlacement, number> = {
  backdrop: 1,
  stage: 2,
};

/**
 * 이 프레임에 쓸 배율. **{@link step}과 {@link renderGlobe}가 함께 보는 단일 출처다.**
 *
 * <p>{@link fitProjection}·{@link backingSize}와 같은 이유로 순수 함수다 — 틀리면 화면이
 * 조용히 어긋나는 계산이고, 배선 안에 두면 테스트가 닿지 않는다.
 *
 * <p>`window.devicePixelRatio`가 0·음수·NaN·Infinity면 1로 떨어뜨린다. 0을 그대로 넘기면
 * 백킹 스토어가 0×0이 되어 캔버스가 통째로 사라진다.
 */
export function globeDpr(placement: GlobePlacement, devicePixelRatio: number): number {
  const raw =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(raw, GLOBE_DPR_CAP[placement]);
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
  engine.canvas.remove();
  engine = null;
}
