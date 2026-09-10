"use client";

import { create } from "zustand";
import type { CountryCode } from "@/api/news";

/**
 * 지구본의 UI 상태 (T019 · AGENTS.md §4).
 *
 * **UI 상태만 담는다.** 토픽 카드·건수 같은 서버 응답을 여기 복사하지 않는다 —
 * 그건 `useNewsGlobe`·`useCountryTopics`가 소유한다. 사본을 두면 쿼리 캐시가 갱신돼도
 * 스토어만 옛 값을 들고 있고, 지구본 툴팁과 패널이 다른 건수를 보인다.
 *
 * **국가 선택을 URL에 두지 않는다** — `useSearchParams`가 Suspense 경계를 요구해
 * 뉴스 페이지가 통째로 CSR로 내려간다(AGENTS.md §8 · research.md R-08).
 * 공유 가능한 링크가 필요해지면 그때 토픽 레포트 URL로 푼다.
 */

/**
 * ⚠️ 필드 이름이 `mode`가 아니라 **`placement`**다.
 * `glossary.md §8`이 "모드"를 금지어로 두었고 헌법 VIII은 코드에도 적용된다 —
 * 화면에 모드 토글이 없다는 결정(`screens.md §3`)을 코드 이름이 배신하면 안 된다.
 *
 * - `backdrop` — 화면 뒤에서 흐리게 자전하는 배경 (005 FR-028)
 * - `stage` — 흐림을 걷고 진하기를 100%로 올린 상태
 *
 * **이 값이 정하는 것은 흐림과 불투명도뿐이다**(`attach()`). 조작 가능성은 여기에 없다 —
 * 드래그와 클릭은 `components/news/GlobeStage`가 따로 얹는 투명한 판이 받는다. 그래서
 * **무대이면서 조작을 받지 않는 화면이 있을 수 있고, 랜딩(S12)이 그 화면이다**(010 FR-003·005).
 * 랜딩에 그 판을 얹지 않는 이유는 `touch-action: none`이 좁은 폭에서 스크롤을 막기 때문이다.
 *
 * **크기는 어느 쪽에서도 같다**(005 FR-028). 예전에는 뉴스 페이지가 캔버스를 620px 무대로
 * 데려갔는데, 화면을 옮길 때마다 지구본이 620에서 뷰포트 크기로 튀어 보였다. 캔버스는 이제
 * 배경 슬롯을 떠나지 않는다.
 */
export type GlobePlacement = "backdrop" | "stage";

/**
 * 배경 지구본의 진하기 (005 FR-028 · `screens.md §3`).
 *
 * - `normal` — 16%. 대부분의 화면
 * - `dense` — **10%**. 정보 밀도가 높은 화면(S5 차트·지표, S7 다이얼로그)
 *
 * 1급 숫자의 배경 대비를 해치면 안 된다(`screens.md §1 ⑥`) — 차트와 지표가 빽빽한 화면에서
 * 16%는 읽기를 방해한다. 화면이 스스로 선언한다.
 */
export type GlobeDensity = "normal" | "dense";

/**
 * 대기 후광의 폭 (`screens.md §2-8` ③ · 2026-09-10 오너 요청).
 *
 * - `normal` — `r`에서 `1.18r`까지. **밝은 배경(`void`) 위의 값**이다 — 밝은 쪽 경계를 배경에
 *   녹이는 층이라 22개 화면에서는 거의 드러나지 않는다
 * - `thin` — **랜딩(S12)이 선언한다.** 그 화면의 하늘은 검정이라(`landing-sky`) 같은 고리가
 *   구체보다 한 뼘 넓은 빛무리로 드러나고, 구가 아니라 발광체로 읽힌다. 구로 보이게 하는 데
 *   필요한 만큼만 남긴다
 *
 * 고리의 실제 비율과 진하기는 `lib/globe/light.ts`의 `HALO`가 갖는다 — 스토어는 어느 쪽인지만
 * 든다. `density`와 같은 형태다: 화면이 선언하고 떠날 때 되돌린다.
 */
export type GlobeHalo = "normal" | "thin";

interface GlobeState {
  placement: GlobePlacement;
  density: GlobeDensity;
  /**
   * 대기 후광의 폭. 랜딩이 `thin`으로 두고 떠날 때 `normal`로 되돌린다(`LandingRoot`).
   *
   * ⚠️ **`leaveStage`가 이 값을 비우지 않는다.** 그 액션은 랜딩 **안에서** 불린다 — 나라
   * 칸을 지나 흐름 칸으로 넘어갈 때(`LandingGlobeStage`)이고, 그 뒤로도 랜딩 네 칸이
   * 남는다. 거기서 되돌리면 랜딩 후반의 후광이 다시 넓어진다. 이 값의 주인은 무대가 아니라
   * **화면**이므로 화면의 뿌리가 켜고 끈다.
   */
  halo: GlobeHalo;
  /** 클릭으로 고른 나라. 브리핑 패널(US2)이 이 값을 본다. */
  selectedCountry: CountryCode | null;
  /**
   * 랜딩이 스크롤에 따라 비추는 나라 (010 FR-004).
   *
   * **`selectedCountry`와 나눠 둔 것이 이 필드의 존재 이유다.** 그 값이 차면 엔진이 브리핑
   * 패널 자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다(005 FR-033·035).
   * 랜딩에는 패널이 없으므로 필요한 것은 **정면 회전과 강조뿐**이고, 자리와 크기는 그대로
   * 있어야 한다. 하나로 합치면 랜딩에서 지구본이 이유 없이 옮겨 앉는다.
   */
  spotlightCountry: CountryCode | null;
  /** 커서 아래의 나라. 렌더러가 밝기를, 툴팁이 내용을 결정한다. */
  hoveredCountry: CountryCode | null;
  /**
   * 업종 통계 행에 호버 중일 때 그 업종 토픽이 있는 국가들 (005 FR-023).
   * 렌더러가 이 목록에 든 국가만 밝게 그린다 — 업종명 자체는 지구본이 모른다.
   */
  highlightedCountries: readonly CountryCode[];
  /**
   * 지구본을 누르고 있는 중인가 (005 FR-032).
   *
   * 뉴스 페이지가 이 값을 보고 콘텐츠를 반투명하게 만든다 — 지구본이 뷰포트를 채우게 되면서
   * 카드가 그 위를 덮으므로, 돌리는 동안에는 돌리는 대상이 보여야 한다.
   */
  grabbing: boolean;
  /** 클릭한 국가의 위경도 — 엔진이 정면 회전에 쓴다. 패널을 닫으면 null. */
  focusLonLat: [number, number] | null;
  /**
   * 지구본이 화면 아래로 가라앉아 있는가 (010 FR-003a).
   *
   * 랜딩 첫 칸에서만 참이다 — 그 칸의 주어는 소개 문구이고 지구본은 아래에서 다음 칸을
   * 예고하는 그림이다. 나라 칸으로 넘어가면 제자리로 올라온다.
   *
   * **엔진이 이 값을 목표로 매 프레임 다가간다**(`step`) — 즉시 옮기면 칸이 넘어가는 순간
   * 지구본이 화면 아래에서 툭 튀어 오른다.
   */
  globeSunken: boolean;
  /**
   * 지구본이 **왼쪽으로 비켜서 있는가** (010 FR-004 · 2026-09-11 오너 요청 ㉕).
   *
   * 랜딩 나라 칸에서만 참이다 — 그 칸은 지구본 바로 오른쪽에 나라 목록을 세우므로 지구본이
   * 가운데에 있으면 글자가 그 위에 얹힌다. 다른 칸으로 넘어가면 가운데로 돌아온다.
   *
   * **옮기는 장치는 브리핑 패널의 것과 같다**(`engine.ts`의 `asideInset` → `fitProjection`의
   * `insetRight`). 오른쪽에 폭을 비우고 남는 영역의 중앙에 놓으므로, 남는 폭이 높이보다 넓은
   * 화면에서는 반지름이 그대로다. 매 프레임 목표로 다가간다 — `globeSunken`과 같은 이유다.
   */
  globeAside: boolean;
  /**
   * 지구본이 **그려질 준비가 끝났는가** (010 FR-020).
   *
   * 랜딩의 가림막(`LandingLoader`)이 이 값 하나를 기다린다. 참이 되는 순간은 **지형이
   * 도착하거나 실패한 뒤 엔진이 프레임을 한 번 그린 시점**이고, 그 판단은 엔진이 한다
   * (`engine.ts`의 `step`) — 화면은 `geo`가 무엇인지 몰라도 된다.
   *
   * ⚠️ **`leaveStage`가 이 값을 비우지 않는다.** 지형은 모듈에 한 번만 받아 두고
   * (`geo.ts`의 `pending`) 캔버스는 배경 슬롯을 떠나지 않으므로(005 FR-028), 한 번 준비된
   * 것은 화면을 옮겨도 준비된 상태다. 비우면 랜딩으로 되돌아올 때 가림막이 **이미 그려져
   * 있는 지구본**을 다시 기다린다.
   *
   * **엔진이 뜨기 전에도 거짓이다.** 엔진은 `Providers`의 effect에서 뜨므로(005 T020)
   * 서버 렌더와 첫 프레임에서는 준비되지 않은 것이 맞다 — 그때가 가림막이 필요한 시점이다.
   */
  renderReady: boolean;

  /** 뉴스 페이지가 마운트되며 부른다. 캔버스를 옮기지는 않는다 — 진하기와 조작만 바뀐다. */
  enterStage(): void;
  setDensity(density: GlobeDensity): void;
  /** 랜딩이 마운트하며 `thin`으로, 떠나며 `normal`로 되돌린다. */
  setHalo(halo: GlobeHalo): void;
  leaveStage(): void;
  setGrabbing(grabbing: boolean): void;

  select(country: CountryCode | null, lonLat?: [number, number] | null): void;
  hover(country: CountryCode | null): void;
  highlight(countries: readonly CountryCode[]): void;
  /** 랜딩이 그 나라를 정면으로 돌리고 밝힌다. `null`이면 원래 회전으로 돌아간다. */
  spotlight(country: CountryCode | null, lonLat?: [number, number] | null): void;
  /** 랜딩 첫 칸이 지구본을 아래로 내린다. */
  setGlobeSunken(sunken: boolean): void;
  /** 랜딩 나라 칸이 지구본을 왼쪽으로 비킨다. */
  setGlobeAside(aside: boolean): void;
  /**
   * 엔진이 **한 번만** 부른다 — 지형이 실린 첫 프레임을 그린 뒤다(010 FR-020).
   *
   * **두 번째 호출은 아무 일도 하지 않는다.** 엔진의 rAF 루프 안에서 불리는 값이라
   * 매 프레임 `set`이 돌면 스토어 구독자 전부가 초당 60번 깨어난다.
   */
  markRenderReady(): void;
}

export const useGlobeStore = create<GlobeState>((set) => ({
  placement: "backdrop",
  density: "normal",
  halo: "normal",
  selectedCountry: null,
  spotlightCountry: null,
  hoveredCountry: null,
  highlightedCountries: [],
  grabbing: false,
  focusLonLat: null,
  globeSunken: false,
  globeAside: false,
  renderReady: false,

  enterStage: () => set({ placement: "stage" }),

  /** 정보 밀도가 높은 화면이 마운트하며 부른다. 떠날 때 `normal`로 되돌린다. */
  setDensity: (density) => set({ density }),

  /** 랜딩이 마운트하며 부른다. 떠날 때 `normal`로 되돌린다(`LandingRoot`). */
  setHalo: (halo) => set({ halo }),

  /**
   * 무대를 떠난다. **선택·호버를 함께 비운다** — 다시 들어왔을 때 이전 나라가 골라진 채
   * 패널만 없는 상태로 남으면, 클릭해도 같은 나라라 아무 일도 안 일어난 것처럼 보인다.
   * `grabbing`도 함께 내린다 — 드래그 중에 화면을 옮기면 참으로 굳는다.
   * `globeSunken`도 비운다 — 남기면 랜딩을 한 번 지난 뒤로 모든 화면의 지구본이 아래에
   * 잠긴 채로 남는다.
   *
   * ⚠️ **`halo`는 건드리지 않는다.** 이 액션은 랜딩 안에서도 불리고(나라 칸 → 흐름 칸) 그 뒤로
   * 랜딩 네 칸이 남는다 — 여기서 되돌리면 랜딩 후반의 후광이 다시 넓어진다. 그 값은 화면의
   * 뿌리(`LandingRoot`)가 켜고 끈다(위 `halo` 주석).
   */
  leaveStage: () =>
    set({
      placement: "backdrop",
      selectedCountry: null,
      spotlightCountry: null,
      hoveredCountry: null,
      highlightedCountries: [],
      grabbing: false,
      focusLonLat: null,
      globeSunken: false,
      globeAside: false,
    }),

  setGrabbing: (grabbing) => set({ grabbing }),

  select: (selectedCountry, lonLat = null) => set({ selectedCountry, focusLonLat: lonLat }),
  hover: (hoveredCountry) => set({ hoveredCountry }),
  highlight: (highlightedCountries) => set({ highlightedCountries }),

  /**
   * **`selectedCountry`를 건드리지 않는다.** 그것이 `select`와 이 액션을 나눈 이유 전부다
   * (위 `spotlightCountry` 주석). 엔진은 `focusLonLat`이 바뀌는 것만 보고 정면 회전을 걸므로
   * (`engine.ts`의 구독), 회전 연출은 나라를 골랐을 때와 똑같은 커브로 돌아간다.
   */
  spotlight: (spotlightCountry, lonLat = null) =>
    set({ spotlightCountry, focusLonLat: lonLat }),

  setGlobeSunken: (globeSunken) => set({ globeSunken }),
  setGlobeAside: (globeAside) => set({ globeAside }),

  /**
   * ⚠️ **같은 상태 객체를 그대로 돌려주는 것이 멱등성의 수단이다.** zustand는
   * `Object.is(next, current)`가 참이면 병합도 알림도 하지 않는다 — `set({ renderReady: true })`로
   * 두면 매번 새 객체가 만들어져 **값이 그대로인데도 구독자가 깨어난다.**
   */
  markRenderReady: () => set((s) => (s.renderReady ? s : { renderReady: true })),
}));
