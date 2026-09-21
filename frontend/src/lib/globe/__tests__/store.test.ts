import { beforeEach, describe, expect, it } from "vitest";
import { useGlobeStore } from "../store";

/**
 * 지구본 스토어의 상태 전이 (005 FR-028·032).
 *
 * ⚠️ **여기서 지키는 것은 "무대를 떠날 때 아무것도 굳지 않는다"다.** 뉴스 페이지를 벗어날 때
 * 되돌리지 않는 값이 하나라도 있으면 다른 화면이 그 값을 물려받는다 — 흐리지 않은 배경 지구본,
 * 30%로 굳은 콘텐츠, 열리지 않은 패널을 위한 국가 선택이 전부 그런 사고다.
 */

beforeEach(() => {
  useGlobeStore.getState().leaveStage();
  useGlobeStore.getState().setDensity("normal");
});

describe("placement — 무대와 배경", () => {
  it("기본값은 배경이다 — 22개 화면 뒤에 깔린다 (005 FR-028)", () => {
    expect(useGlobeStore.getState().placement).toBe("backdrop");
  });

  it("무대로 올리면 placement만 바뀐다 — 크기를 바꾸는 값은 스토어에 없다 (005 FR-028)", () => {
    useGlobeStore.getState().enterStage();

    expect(useGlobeStore.getState().placement).toBe("stage");
    // 캔버스를 옮길 곳(`hostEl`)이 사라진 것이 이 개편의 핵심이다. 그 필드가 되살아나면
    // 화면을 옮길 때 지구본 크기가 다시 튄다.
    expect(useGlobeStore.getState()).not.toHaveProperty("hostEl");
  });
});

describe("leaveStage — 떠날 때 되돌린다", () => {
  it("★ 누르고 있던 중에 떠나도 grabbing이 굳지 않는다 (005 FR-032)", () => {
    useGlobeStore.getState().enterStage();
    useGlobeStore.getState().setGrabbing(true);

    useGlobeStore.getState().leaveStage();

    // 참으로 남으면 다음 화면의 콘텐츠가 30% 불투명도로 굳는다.
    expect(useGlobeStore.getState().grabbing).toBe(false);
  });

  it("선택·호버·강조를 함께 비운다 — 다시 들어왔을 때 유령 선택이 남지 않는다", () => {
    const s = useGlobeStore.getState();
    s.enterStage();
    s.select("us", [-98, 39]);
    s.hover("de");
    s.highlight(["kr", "jp"]);

    useGlobeStore.getState().leaveStage();

    const after = useGlobeStore.getState();
    expect(after.placement).toBe("backdrop");
    expect(after.selectedCountry).toBeNull();
    expect(after.hoveredCountry).toBeNull();
    expect(after.highlightedCountries).toEqual([]);
    expect(after.focusLonLat).toBeNull();
  });

  it("★ 가라앉힌 지구본도 함께 올린다 — 남으면 모든 화면의 지구본이 아래에 잠긴다", () => {
    useGlobeStore.getState().setGlobeSunken(true);

    useGlobeStore.getState().leaveStage();

    // 랜딩을 한 번 지난 뒤로 다른 21개 화면의 지구본이 화면 밖으로 내려가 있게 된다.
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });

  it("★ 랜딩이 비추던 나라도 함께 비운다 — 남으면 다음 화면의 자전이 멈춘 채로 굳는다", () => {
    useGlobeStore.getState().spotlight("us", [-98, 39]);

    useGlobeStore.getState().leaveStage();

    const after = useGlobeStore.getState();
    expect(after.spotlightCountry).toBeNull();
    expect(after.focusLonLat).toBeNull();
  });
});

/**
 * 랜딩이 스크롤에 따라 나라를 비춘다 (010 FR-004).
 *
 * ⚠️ **`selectedCountry`를 건드리지 않는 것이 이 액션의 존재 이유다.** 그 값이 차면 엔진이
 * 브리핑 패널 자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다
 * (005 FR-033·035 · `panelInset`·`GLOBE_FILL_FOCUSED`). 랜딩에는 패널이 없으므로 지구본이
 * 이유 없이 옮겨 앉는다. **화면은 그럴듯하게 그려지므로 여기서 지키지 않으면 아무도 못 잡는다.**
 */
describe("spotlight — 랜딩이 나라를 비춘다 (010 FR-004)", () => {
  it("★ 회전 목표만 갱신하고 선택은 비워 둔다 — 지구본이 밀리거나 커지지 않는다", () => {
    useGlobeStore.getState().spotlight("us", [-98, 39]);

    const s = useGlobeStore.getState();
    expect(s.spotlightCountry).toBe("us");
    expect(s.focusLonLat).toEqual([-98, 39]);
    // 이 한 줄이 지구본의 자리와 크기를 지킨다.
    expect(s.selectedCountry).toBeNull();
  });

  it("나라를 옮기면 목표도 함께 옮겨진다 — 스크롤이 다음 카드로 넘어가는 경우다", () => {
    useGlobeStore.getState().spotlight("kr", [127, 37]);
    useGlobeStore.getState().spotlight("jp", [138, 36]);

    const s = useGlobeStore.getState();
    expect(s.spotlightCountry).toBe("jp");
    expect(s.focusLonLat).toEqual([138, 36]);
  });

  it("null이면 비추기를 끝낸다 — 엔진이 원래 회전으로 되돌린다", () => {
    useGlobeStore.getState().spotlight("de", [10, 51]);

    useGlobeStore.getState().spotlight(null);

    const s = useGlobeStore.getState();
    expect(s.spotlightCountry).toBeNull();
    // `focusLonLat`이 null이 되어야 엔진의 구독이 `focus.restore()`를 부른다.
    expect(s.focusLonLat).toBeNull();
  });

  it("좌표를 모르면 나라만 비춘다 — 지형이 아직 오지 않은 경우다", () => {
    useGlobeStore.getState().spotlight("cn");

    const s = useGlobeStore.getState();
    expect(s.spotlightCountry).toBe("cn");
    expect(s.focusLonLat).toBeNull();
  });
});

describe("grabbing", () => {
  it("누르면 참, 놓으면 거짓이다", () => {
    useGlobeStore.getState().setGrabbing(true);
    expect(useGlobeStore.getState().grabbing).toBe(true);

    useGlobeStore.getState().setGrabbing(false);
    expect(useGlobeStore.getState().grabbing).toBe(false);
  });
});

describe("hover — 커서 아래 나라", () => {
  it("★ 같은 나라를 다시 넘기면 구독자를 깨우지 않는다 — 포인터 이동마다 엔진을 다시 그리지 않는다", () => {
    useGlobeStore.getState().hover("kr");

    let woke = 0;
    const unsubscribe = useGlobeStore.subscribe(() => {
      woke += 1;
    });
    useGlobeStore.getState().hover("kr");
    useGlobeStore.getState().hover("kr");
    unsubscribe();

    expect(woke).toBe(0);
  });

  it("★ 다른 나라를 넘기면 구독자를 깨운다 — 멱등 가드가 새 호버까지 막지 않는다", () => {
    useGlobeStore.getState().hover("kr");

    let woke = 0;
    const unsubscribe = useGlobeStore.subscribe(() => {
      woke += 1;
    });
    useGlobeStore.getState().hover("us");
    unsubscribe();

    expect(woke).toBe(1);
    expect(useGlobeStore.getState().hoveredCountry).toBe("us");
  });

  it("★ null을 다시 넘기면 구독자를 깨우지 않는다 — 지구본 바깥을 지나는 가장 흔한 경로다", () => {
    expect(useGlobeStore.getState().hoveredCountry).toBeNull();

    let woke = 0;
    const unsubscribe = useGlobeStore.subscribe(() => {
      woke += 1;
    });
    useGlobeStore.getState().hover(null);
    useGlobeStore.getState().hover(null);
    unsubscribe();

    expect(woke).toBe(0);
  });
});

/**
 * 랜딩 첫 칸이 지구본을 아래로 내린다 (010 FR-003a).
 *
 * **표면을 뺀 히어로가 이 값에 기대고 있다.** 지구본이 글자 뒤에 오지 않는다는 사실이 배경 없는
 * 글자를 두는 근거이므로(`LandingHero`의 대비 문단), 이 값이 켜지지 않으면 가독성이 무너진다.
 * 내려가는 양과 그 기하는 `fitProjection`이 갖는다 — 스토어는 목표만 든다.
 */
describe("globeSunken — 첫 칸에서만 잠긴다 (010 FR-003a)", () => {
  it("기본값은 잠기지 않은 것이다 — 22개 화면의 지구본은 화면 가운데에 있다", () => {
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });

  it("켜고 끄는 것뿐이다 — 자리와 크기를 정하는 값은 스토어에 없다", () => {
    useGlobeStore.getState().setGlobeSunken(true);
    expect(useGlobeStore.getState().globeSunken).toBe(true);

    useGlobeStore.getState().setGlobeSunken(false);
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });

  it("★ 비추던 나라를 건드리지 않는다 — 첫 칸에서 나라 칸으로 넘어가는 순간이 그 경우다", () => {
    useGlobeStore.getState().spotlight("kr", [127, 37]);

    useGlobeStore.getState().setGlobeSunken(false);

    const s = useGlobeStore.getState();
    expect(s.spotlightCountry).toBe("kr");
    expect(s.focusLonLat).toEqual([127, 37]);
  });
});

/**
 * 지구본이 그려질 준비가 끝났는가 (010 FR-020).
 *
 * ⚠️ **여기서 지키는 것은 "한 번 준비된 것은 계속 준비된 상태다"다.** 랜딩의 가림막이 이 값
 * 하나를 기다리는데(`LandingLoader`), 화면을 옮길 때 비워지면 랜딩으로 되돌아온 방문자가
 * **이미 그려져 있는 지구본**을 다시 기다린다. 지형은 모듈에 한 번만 받아 두고(`geo.ts`)
 * 캔버스는 배경 슬롯을 떠나지 않으므로(005 FR-028) 다시 준비할 것이 없다.
 */
describe("renderReady — 준비 신호 (010 FR-020)", () => {
  beforeEach(() => {
    // 다른 describe와 달리 `leaveStage`가 이 값을 비우지 않으므로 직접 되돌린다.
    useGlobeStore.setState({ renderReady: false });
  });

  it("기본값은 거짓이다 — 엔진은 Providers의 effect에서 뜨므로 첫 렌더에는 준비되지 않았다", () => {
    expect(useGlobeStore.getState().renderReady).toBe(false);
  });

  it("★ leaveStage가 비우지 않는다 — 비우면 랜딩으로 되돌아올 때 가림막이 다시 기다린다", () => {
    useGlobeStore.getState().markRenderReady();

    useGlobeStore.getState().leaveStage();

    expect(useGlobeStore.getState().renderReady).toBe(true);
  });

  it("★ 두 번째 호출은 구독자를 깨우지 않는다 — 엔진의 rAF 루프 안에서 불리는 값이다", () => {
    useGlobeStore.getState().markRenderReady();

    let woke = 0;
    const unsubscribe = useGlobeStore.subscribe(() => {
      woke += 1;
    });
    useGlobeStore.getState().markRenderReady();
    useGlobeStore.getState().markRenderReady();
    unsubscribe();

    /*
     * `set({ renderReady: true })`로 두면 매번 새 상태 객체가 만들어져 값이 그대로인데도
     * 알림이 나간다. 엔진이 프레임마다 부르면 초당 60번 전부가 깨어난다.
     */
    expect(woke).toBe(0);
  });
});

/*
 * 오늘 토픽이 있는 나라 (2026-09-15 오너 요청). 엔진은 건수를 모르므로 뉴스 화면이 실어 준다.
 */
describe("topicCountries — 화면이 실어 주는 오늘의 나라", () => {
  it("기본값은 비어 있다 — 아무 화면도 말해 주지 않았으면 칠하지 않는다", () => {
    expect(useGlobeStore.getState().topicCountries).toEqual([]);
  });

  it("실어 준 값을 그대로 갖는다", () => {
    useGlobeStore.getState().setTopicCountries(["kr", "us"]);
    expect(useGlobeStore.getState().topicCountries).toEqual(["kr", "us"]);
  });

  /**
   * ★ 뉴스 화면에서만 쓰는 값이다. 남으면 랜딩과 종목 화면의 지구본에도 청록 나라가 칠해진다 —
   * 그 화면들은 오늘의 토픽을 조회하지 않으므로 아무도 이 값을 지워 주지 않는다.
   */
  it("★ leaveStage가 함께 되돌린다 — 남으면 다른 화면의 지구본에 그대로 칠해진다", () => {
    useGlobeStore.getState().setTopicCountries(["kr", "us"]);
    useGlobeStore.getState().leaveStage();
    expect(useGlobeStore.getState().topicCountries).toEqual([]);
  });
});

describe("globeAside — 나라 칸에서만 왼쪽으로 비킨다 (010 FR-004 · 2026-09-11 요청 ㉕)", () => {
  it("기본값은 비키지 않은 것이다 — 22개 화면의 지구본은 화면 가운데에 있다", () => {
    expect(useGlobeStore.getState().globeAside).toBe(false);
  });

  it("켜고 끈다", () => {
    useGlobeStore.getState().setGlobeAside(true);
    expect(useGlobeStore.getState().globeAside).toBe(true);
    useGlobeStore.getState().setGlobeAside(false);
    expect(useGlobeStore.getState().globeAside).toBe(false);
  });

  it("★ leaveStage가 함께 되돌린다 — 남으면 다음 화면의 지구본이 왼쪽에 굳는다", () => {
    useGlobeStore.getState().setGlobeAside(true);
    useGlobeStore.getState().leaveStage();
    expect(useGlobeStore.getState().globeAside).toBe(false);
  });
});
