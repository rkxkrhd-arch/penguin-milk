import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 랜딩 화면 (010 US1·US2 · FR-008·009·011).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`). "로그인 다이얼로그가 안 보인다" 같은
 * 렌더 결과를 보면 가드를 지워도 통과한다 — 호출된 경로 목록을 직접 본다.
 *
 * ⚠️ **랜딩의 조건은 뉴스 화면보다 좁다.** 뉴스 화면은 로그인 사용자에게 지갑을 정당하게
 * 부르지만(009), 랜딩은 **누가 보고 있든** 보호 API를 부르지 않는다(FR-008). 랜딩에는 개인
 * 정보를 보이는 자리가 없고, 랭킹 미리보기를 쓰지 않기로 한 결정이 그 조항이다.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

// 캔버스 엔진은 jsdom에서 돌 이유가 없다.
vi.mock("@/lib/globe/engine", () => ({ initGlobeEngine: () => {}, getEngine: () => null }));

/**
 * 지형은 105KB fetch다 — jsdom에서 받을 수 없고 받을 이유도 없다.
 * **중심 좌표만 있으면 `spotlight`가 무엇을 하는지 볼 수 있다.**
 */
vi.mock("@/lib/globe/geo", () => ({
  loadGlobeGeo: async () => ({
    land: [],
    countries: [
      { code: "kr", feature: null, centroid: [127, 37] },
      { code: "us", feature: null, centroid: [-98, 39] },
      { code: "cn", feature: null, centroid: [104, 35] },
      { code: "jp", feature: null, centroid: [138, 36] },
      { code: "de", feature: null, centroid: [10, 51] },
    ],
  }),
}));

import LandingPage from "@/app/page";
import { buttonClass } from "@/components/ui/Button";
import { useGlobeStore } from "@/lib/globe/store";
import { COUNTRY_SECTION, DEMO_BADGE, HERO } from "../copy";
import { LANDING_PAGES } from "../landingPages";

const GLOBE = {
  date: "2026-09-08",
  countries: [
    { code: "kr", name: "대한민국", viewOnly: false, topicCount: 3 },
    { code: "us", name: "미국", viewOnly: false, topicCount: 8 },
    { code: "cn", name: "중국", viewOnly: true, topicCount: 2 },
    { code: "jp", name: "일본", viewOnly: true, topicCount: 1 },
    { code: "de", name: "독일", viewOnly: true, topicCount: 2 },
  ],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <LandingPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/news/globe", GLOBE);
  routes.map.set("/api/news/headlines?limit=4", { date: "2026-09-08", items: [] });
  useGlobeStore.getState().leaveStage();
});

describe("랜딩 — 보호 API를 부르지 않는다 (010 FR-008 · SC-002)", () => {
  it("★ 지갑과 랭킹을 부르지 않는다 — 아무것도 누르지 않은 방문자에게 로그인 창이 뜨면 안 된다", async () => {
    renderPage();

    // 공개 조회가 끝나는 것을 기다린 뒤에 본다 — 기다리지 않으면 아직 안 부른 것과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));

    expect(routes.called.some((p) => p.startsWith("/api/wallet"))).toBe(false);
    expect(routes.called.some((p) => p.startsWith("/api/ranking"))).toBe(false);
  });

  it("공개 조회는 둘뿐이다 — 지구본 건수와 오늘의 헤드라인", async () => {
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));
    await waitFor(() => expect(routes.called).toContain("/api/news/headlines?limit=4"));

    // 다른 경로가 늘어나면 이 화면의 조회 범위를 다시 판단해야 한다.
    const unique = [...new Set(routes.called)];
    expect(unique.sort()).toEqual(["/api/news/globe", "/api/news/headlines?limit=4"]);
  });
});

describe("랜딩 — 나가는 길 (010 FR-011)", () => {
  it("주 CTA가 뉴스 화면을 가리킨다", async () => {
    renderPage();

    const links = await screen.findAllByRole("link", { name: /뉴스 지구본 열기/ });
    for (const link of links) expect(link).toHaveAttribute("href", "/news");
  });

  it("★ 로그인 링크의 도착지는 앱 안이다 — 로그인 뒤 소개 화면으로 되돌아오지 않는다", async () => {
    renderPage();

    // `useLoginHref()`를 쓰면 지금 경로(`/`)가 실려 로그인을 마친 사람이 여기로 돌아온다.
    // 앱에 들어오려고 누른 버튼이므로 도착지를 `/news`로 못박았다(010 FR-011·013).
    const links = await screen.findAllByRole("link", { name: /구글로 시작하기/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/oauth2/authorization/google?returnTo=" + encodeURIComponent("/news"),
      );
    }
  });
});

describe("랜딩 — 지구본을 비춘다 (010 FR-003·004)", () => {
  it("★ 국가 절이 화면에 들어오면 그 나라를 비춘다", async () => {
    renderPage();

    await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBe("kr"));
    expect(useGlobeStore.getState().focusLonLat).toEqual([127, 37]);
  });

  it("★ 비추기가 `selectedCountry`를 건드리지 않는다 — 지구본이 밀리거나 커지면 안 된다", async () => {
    renderPage();

    await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBe("kr"));
    // 이 값이 차면 엔진이 브리핑 패널 자리를 만든다(005 FR-033·035). 랜딩에는 패널이 없다.
    expect(useGlobeStore.getState().selectedCountry).toBeNull();
  });

  it("히어로가 화면에 있는 동안 지구본이 무대로 올라간다", async () => {
    renderPage();

    await waitFor(() => expect(useGlobeStore.getState().placement).toBe("stage"));
  });
});

describe("랜딩 — 첫 화면 (010 FR-002b·016)", () => {
  it("★ 헤더를 두지 않는다 — 들어가는 길은 히어로 CTA와 마지막 칸 CTA 둘이다", async () => {
    const { container } = renderPage();

    await screen.findByText(HERO.title);

    /*
     * ⚠️ **`role="banner"`로 찾지 않는다.** 카드 헤더도 `<header>`이고(`InsightCardHeader`·
     * 판단·랭킹 카드), jsdom의 역할 계산은 `<section>` 안의 `<header>`가 banner가 아니라는
     * 범위 규칙을 적용하지 않아 그것들까지 걸린다. 상단 바는 랜딩 뿌리의 **직계 자식**이었으므로
     * 그 자리만 본다.
     */
    const root = container.firstElementChild;
    const directHeaders = [...(root?.children ?? [])].filter((el) => el.tagName === "HEADER");
    expect(directHeaders).toHaveLength(0);
  });

  it("★ 히어로에 오늘 집계 카드를 두지 않는다 — 이 칸의 1급은 지구본이다", async () => {
    const { container } = renderPage();

    await screen.findByText(HERO.title);
    // 그 카드는 `aside`였다. 좌우로 카드가 둘이면 지구본이 그 사이로만 보인다.
    expect(container.querySelector("#landing-hero aside")).toBeNull();
  });

  it("★ 안내와 셰브론이 한 상자에 묶여 튄다 — 따로 걸면 둘이 어긋나게 움직인다", async () => {
    renderPage();

    const hint = await screen.findByText(HERO.scrollHint);
    expect(hint.className).toContain("animate-bounce-hint");
    // 셰브론이 그 상자 안에 있어야 함께 튄다. 글자 아래에 붙는다.
    expect(hint.querySelector("svg")).not.toBeNull();
  });

  it("★ 안내가 첫 화면 맨 아래에 있다 — 카드 바로 아래면 카드가 길어진 것처럼 읽힌다", async () => {
    renderPage();

    const hint = await screen.findByText(HERO.scrollHint);
    // 흐름에서 빼야 카드의 세로 중앙 정렬이 이 상자 높이만큼 밀리지 않는다.
    expect(hint.parentElement?.className).toContain("absolute");
    expect(hint.parentElement?.className).toContain("bottom-4");
  });

  it("★ 첫 화면에 부제 문장을 두지 않는다 — 사실 한 줄이 그 자리를 갖는다", async () => {
    renderPage();

    await screen.findByText(HERO.title);
    // 확정 상수(`spec/plan.md §14`)로 만든 **사실 한 줄**이다.
    expect(screen.getByText(HERO.facts)).toBeInTheDocument();
    /*
     * 길이로 재지 않는다 — 짧은 문장이 긴 나열보다 읽는 부담이 클 수 있다. 문장인지 아닌지가
     * 판정 기준이므로 **종결어미**를 본다.
     */
    expect(HERO.facts).not.toMatch(/(습니다|합니다|다)\.?$/);
    expect(HERO.facts).toContain("·");
  });

  it("★ 첫 화면에 시드 금액을 두지 않는다 (2026-09-09 오너 결정)", async () => {
    const { container } = renderPage();

    await screen.findByText(HERO.title);
    /*
     * 천만 원은 **서비스 안에 들어온 뒤에 알면 되는 값**이고, 첫 화면에서 그것이 하던 일은
     * 범위를 말하는 두 숫자 사이에 세 번째 숫자를 끼워 셋 다 흐릿하게 만드는 것뿐이었다.
     * 금액이 다시 들어오면 이 단언이 먼저 걸린다.
     */
    expect(HERO.facts).not.toMatch(/[₩원]/);
    expect(container.querySelector("#landing-hero")?.textContent).not.toContain("10,000,000");
  });
});

/**
 * 첫 칸의 지구본은 아래에 잠긴다 (010 FR-003a).
 *
 * ⚠️ **표면을 뺀 히어로가 이 상태에 기대고 있다.** 잠기지 않으면 지구본이 배경 없는 글자
 * 뒤에 그대로 오고, 지형의 음영 위에서 대비가 무너진다(`LandingHero`의 대비 문단). 그래서
 * 이 절은 연출이 아니라 **가독성을 지키는 단언**이다.
 */
describe("랜딩 — 첫 칸에서 지구본이 잠긴다 (010 FR-003a)", () => {
  it("★ 히어로가 화면에 있는 동안 가라앉는다 — 첫 화면의 주어는 소개 문구다", async () => {
    renderPage();

    await waitFor(() => expect(useGlobeStore.getState().globeSunken).toBe(true));
  });

  it("랜딩을 떠나면 지구본이 올라온다 — 화면 단위로 본 결과다", async () => {
    const { unmount } = renderPage();

    await waitFor(() => expect(useGlobeStore.getState().globeSunken).toBe(true));

    unmount();
    /*
     * ⚠️ **이 단언은 `HeroGlobeSink`의 정리를 지켜 주지 않는다.** 떠날 때 `leaveStage()`도
     * 같은 값을 비우므로(`LandingGlobeStage`), 겹 하나가 빠져도 여기는 초록으로 남는다 —
     * 실제로 정리를 지워 보고 확인했다. 그 몫은 `HeroGlobeSink.test.tsx`가 따로 본다.
     * 여기서 보는 것은 **화면을 통째로 세웠을 때의 결과**다.
     */
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });

  it("★ 히어로에 표면을 두지 않는다 — 지구본이 글자 뒤에 오지 않으므로 판이 필요 없다", async () => {
    const { container } = renderPage();

    const title = await screen.findByText(HERO.title);
    const group = title.parentElement;

    // 묶음은 남고 배경만 없다. 카드로 되돌리면 이 단언이 걸린다.
    expect(group?.className).not.toContain("glass");
    expect(container.querySelectorAll("#landing-hero .glass")).toHaveLength(0);
    expect(group?.className).toContain("flex-col");
    expect(group?.className).toContain("max-w-[42rem]");
  });

  it("★ 잠긴 지구본 위에 앉는 글자는 1급 색이다 — `ink-dim`은 음영 위에서 2.69:1이다", async () => {
    renderPage();

    const hint = await screen.findByText(HERO.scrollHint);
    // 아래에 남는 30%가 정확히 이 자리다(`GLOBE_PEEK`).
    expect(hint.className).toContain("text-ink");
    expect(hint.className).not.toContain("text-ink-dim");
  });
});

describe("랜딩 — CTA의 치수는 버튼이 갖는다 (010 FR-018)", () => {
  it("★ 두 CTA가 `xl` 한 단계를 그대로 쓴다 — 글자 크기만 덮어쓰면 여백이 따라오지 않는다", async () => {
    renderPage();

    const primary = await screen.findAllByRole("link", { name: /뉴스 지구본 열기/ });
    for (const link of primary) {
      expect(link.className).toBe(buttonClass({ size: "xl", shape: "pill" }));
    }

    const secondary = await screen.findAllByRole("link", { name: /구글로 시작하기/ });
    for (const link of secondary) {
      // 색까지 변형이 정한 그대로다 — 덧붙인 클래스가 있으면 이 단언이 걸린다(`LandingCta`).
      expect(link.className).toBe(buttonClass({ variant: "outline", size: "xl", shape: "pill" }));
    }
  });

  it("★ 누를 수 있다는 것을 화면이 말한다 — hover와 press가 붙는다", async () => {
    renderPage();

    const [primary] = await screen.findAllByRole("link", { name: /뉴스 지구본 열기/ });
    // 2026-09-09까지 `transition-colors`만 있고 정작 바뀌는 색이 없었다.
    expect(primary.className).toContain("hover:brightness-95");
    expect(primary.className).toContain("active:scale-[0.98]");
    expect(primary.className).toContain("motion-reduce:active:scale-100");
  });
});

describe("랜딩 — 한 칸씩 넘어간다 (010 FR-017)", () => {
  it("★ 인디케이터가 가리키는 칸이 실제로 있다 — 목록과 화면이 어긋나면 링크가 허공을 가리킨다", async () => {
    const { container } = renderPage();

    await screen.findByText(/오늘의 뉴스가 어느 종목까지/);

    for (const page of LANDING_PAGES) {
      expect(container.querySelector(`#${page.id}`)).not.toBeNull();
    }
  });

  it("★ 칸마다 스냅 지점이 붙는다 — 없으면 자유 스크롤이 되어 fullpage가 아니다", async () => {
    const { container } = renderPage();

    await screen.findByText(/오늘의 뉴스가 어느 종목까지/);

    for (const page of LANDING_PAGES) {
      expect(container.querySelector(`#${page.id}`)?.className).toContain("snap-start");
    }
  });

  it("★ 랜딩을 떠나면 문서의 스냅 표시를 지운다 — 남으면 앱 화면 전체가 칸 단위로 튄다", async () => {
    const { unmount } = renderPage();

    await screen.findByText(/오늘의 뉴스가 어느 종목까지/);
    expect(document.documentElement.hasAttribute("data-landing-snap")).toBe(true);

    unmount();
    expect(document.documentElement.hasAttribute("data-landing-snap")).toBe(false);
  });
});

describe("랜딩 — 나라 칸의 왼쪽 문구 (010 FR-002c)", () => {
  it("★ 문구가 하나다 — 칸마다 사본을 두면 칸이 넘어갈 때 함께 움직인다", async () => {
    renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);
    // 2026-09-08까지 다섯 번 그려지고 있었다. 사본이 늘면 이 단언이 먼저 걸린다.
    expect(screen.getAllByText(COUNTRY_SECTION.title)).toHaveLength(1);
    expect(screen.getAllByLabelText(COUNTRY_SECTION.progressLabel)).toHaveLength(1);
  });

  it("★ 붙는 범위가 나라 다섯 칸이다 — 여섯째 칸이 끝나면 저절로 떠난다", async () => {
    const { container } = renderPage();

    const head = (await screen.findByText(COUNTRY_SECTION.lead)).parentElement;
    expect(head?.className).toContain("lg:sticky");

    /*
     * `sticky`가 붙어 있는 범위는 컨테이닝 블록이 정한다. 그 상자가 나라 다섯 칸을 **전부**
     * 품고 흐름 칸은 품지 않아야, 6번에서 7번으로 넘어갈 때 문구가 저절로 떠난다.
     * 사라지는 시점을 자바스크립트로 계산하지 않는 근거가 이 구조다.
     */
    const scope = head?.parentElement;
    expect(scope?.querySelector("#landing-country-kr")).not.toBeNull();
    expect(scope?.querySelector("#landing-country-de")).not.toBeNull();
    expect(scope?.querySelector("#landing-flow")).toBeNull();
    // 흐름 칸은 문서에 있다 — 범위 밖에 있다는 것이 요점이다.
    expect(container.querySelector("#landing-flow")).not.toBeNull();
  });

  it("★ 이름·건수·링크가 한 박스에 세로로 묶인다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    /*
     * 셋이 **같은 상자**에 있어야 한 덩어리로 읽힌다. 그 상자가 표면(`glass`)을 가지므로
     * 지구본 위에서도 글자가 일정한 배경을 얻는다(FR-014) — 그전에는 표면이 없어 지형의
     * 밝은 쪽과 어두운 쪽을 따로 계산해야 했다.
     */
    const box = container.querySelector("#landing-country-kr-title")?.parentElement;
    expect(box?.className).toContain("glass");
    expect(box?.className).toContain("flex-col");
    expect(box?.textContent).toContain(COUNTRY_SECTION.cardCountLabel);
    expect(box?.textContent).toContain(COUNTRY_SECTION.cardLink);

    // 폭을 묶는다 — 열 전체를 쓰면 박스가 지구본을 가로로 덮는다.
    expect(box?.className).toContain("max-w-[26rem]");
  });

  it("★ 나라 칸이 지구본 중앙 오른쪽에 선다 — 두 열을 반씩 나눈 것이 그 근거다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    const grid = container.querySelector("#landing-country-kr")?.parentElement?.parentElement;
    // 상자가 뷰포트 가운데 정렬이므로 오른쪽 열의 시작이 곧 지구본의 중앙이다.
    expect(grid?.className).toContain("lg:grid-cols-2");
  });

  it("★ 모든 칸이 오른쪽에 인디케이터 자리를 비운다 — 비우지 않으면 글자가 가려진다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    // 나라 칸의 오른쪽 열
    const countryColumn = container.querySelector("#landing-country-kr")?.parentElement;
    expect(countryColumn?.className).toContain("lg:pr-40");

    // 흐름·판단·랭킹 칸 — `StickySection`이 같은 폭을 비운다
    for (const id of ["landing-flow", "landing-judgement", "landing-ranking"]) {
      const inner = container.querySelector(`#${id}`)?.firstElementChild;
      expect(inner?.className).toContain("lg:pr-40");
    }
  });

  it("★ 왼쪽 문구 아래에 스크롤 안내를 두지 않는다", async () => {
    renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);
    // 히어로의 안내와 같은 말을 두 번 하지 않는다. 되살리면 이 단언이 걸린다.
    expect(screen.queryByText(/스크롤을 내리면/)).toBeNull();
  });

  it("진행 표시는 지금 칸 하나만 `aria-current`다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.progressLabel);
    const current = [...list.querySelectorAll("li")].filter((li) =>
      li.hasAttribute("aria-current"),
    );
    expect(current).toHaveLength(1);
  });
});

describe("랜딩 — 예시임을 숨기지 않는다 (010 FR-009)", () => {
  it("★ 모의 투자 장면과 랭킹 장면에 `예시` 표시가 있다", async () => {
    renderPage();

    // 주문 확인 · 하루 뒤 · 랭킹 셋이다. 하나라도 사라지면 지어낸 숫자가 실제로 읽힌다.
    const badges = await screen.findAllByText(DEMO_BADGE);
    expect(badges.length).toBeGreaterThanOrEqual(3);
  });
});
