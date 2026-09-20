import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
// 상수(`ASIDE_INSET_PX`·`GLOBE_FILL`)는 원본을 그대로 쓴다 — 나라 칸의 목록 위치 클래스와 대조하는 데 쓴다.
vi.mock("@/lib/globe/engine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/globe/engine")>()),
  initGlobeEngine: () => {},
  getEngine: () => null,
}));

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
import { COUNTRY_ORDER } from "@/api/news";
import { buttonClass } from "@/components/ui/Button";
import { countryLabel } from "@/lib/country";
import { ASIDE_INSET_PX, GLOBE_FILL } from "@/lib/globe/engine";
import { useGlobeStore } from "@/lib/globe/store";
import {
  COUNTRY_SECTION,
  DEMO_BADGE,
  ENTRY_SECTION,
  FLOW_SECTION,
  HERO,
  RANKING_SECTION,
} from "../copy";
import { AUTO_ADVANCE_MS } from "../CountryTour";
import { LANDING_FRAME } from "../frame";
import { LANDING_PAGES } from "../landingPages";

/**
 * 히어로가 그려진 것을 기다리는 자리 — 서비스 이름이 곧 이 화면의 `<h1>`이다.
 *
 * 종전에는 `PENGUIN\nMILK` 한 값이라 줄바꿈을 공백으로 바꿔야 찾을 수 있었다. 2026-09-09
 * 요청 ⑯으로 인사와 이름이 값 둘로 갈리면서 **이름 자체에 공백이 들어왔으므로** 그 손질이
 * 필요 없다.
 */
const WORDMARK = HERO.wordmark;

const GLOBE = {
  date: "2026-09-08",
  countries: [
    { code: "kr", name: "대한민국", viewOnly: false, topicCount: 3 },
    { code: "us", name: "미국", viewOnly: false, topicCount: 8 },
    { code: "cn", name: "중국", viewOnly: true, topicCount: 2 },
    { code: "jp", name: "일본", viewOnly: true, topicCount: 1 },
    { code: "de", name: "독일", viewOnly: true, topicCount: 2 },
  ],
  /*
   * 업종 분포를 싣는다 — 흐름 칸이 이것을 막대로 그리던 시절이 있었다(`IndustryBars`,
   * 2026-09-10에 걷어 냈다). 값이 있어야 "그리지 않는다"를 단언할 수 있다 — 비워 두면 그
   * 막대를 되돌려도 `length > 0` 가드에서 빠져 단언이 통과한다.
   */
  industries: [
    { industry: "semiconductor", count: 5, countries: ["kr", "us"] },
    { industry: "auto", count: 2, countries: ["de"] },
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

/**
 * 가짜 시계 위에서 랜딩을 그리고 나라 목록을 돌려준다 (2026-09-11 요청 ㉖의 자동 전환 테스트).
 *
 * ⚠️ **`findBy*`를 쓰지 않는다** — 그 폴링은 시계가 멈춰 있으면 영영 끝나지 않는다. 마운트
 * 이펙트와 목 응답의 마이크로태스크를 `act`로 한 번 흘린 뒤 동기 질의로 잡는다.
 */
async function renderWithFakeTimers() {
  renderPage();
  await act(async () => {});
  return screen.getByLabelText(COUNTRY_SECTION.pickerLabel);
}

/** 가짜 시계를 밀고 그 사이에 걸린 갱신을 흘린다. */
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

/**
 * 지금 눌린 나라의 버튼.
 *
 * ⚠️ **`textContent`로 이름을 읽지 않는다** — 국기가 `aria-hidden`이어도 그 문자열에는 남아
 * 있어 `🇰🇷대한민국`이 된다. 매처가 접근 가능한 이름을 읽게 요소를 그대로 돌려준다.
 */
function pressedButton(list: HTMLElement): HTMLElement | undefined {
  return within(list)
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-pressed") === "true");
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/news/globe", GLOBE);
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

  it("★ 공개 조회는 지구본 건수와 인증 상태 둘뿐이다", async () => {
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));

    /*
     * **이 단언은 조회 범위의 덫이다** — 경로가 하나라도 늘면 여기서 멈추고 이 화면이 무엇을
     * 불러도 되는지를 다시 판단하게 된다. 지금 둘인 경위는 이렇다.
     *
     * 1. 2026-09-10까지는 흐름 칸의 헤드라인 카드가 `/api/news/headlines?limit=4`를 더 불러
     *    둘이었고, 그 카드를 걷어 내면서 지구본 건수 하나만 남았다.
     * 2. 2026-09-14에 `SignedInRedirect`가 `/api/auth/me`를 더한다. **보호 API가 아니다** —
     *    비로그인도 200이라 401이 튀지 않고(`lib/session`), 그래서 FR-008이 막는 "아무것도
     *    누르지 않은 방문자에게 로그인 창이 뜨는" 일도 생기지 않는다. **왕복이 늘지도 않는다**:
     *    전역에 붙은 `TutorialOverlay`가 이미 같은 쿼리 키로 부르고 있어서, 실제 화면에서는
     *    이 호출이 처음부터 있었다. 이 테스트가 랜딩만 따로 그려서 안 보였을 뿐이다.
     */
    const unique = [...new Set(routes.called)].sort();
    expect(unique).toEqual(["/api/auth/me", "/api/news/globe"]);
  });
});

describe("랜딩 — 흐름 칸은 이름과 세 단계만 말한다 (2026-09-10 오너 요청)", () => {
  it("★ 제목이 서비스 이름이고 헤드라인 카드와 업종 막대를 두지 않는다", async () => {
    const { container } = renderPage();

    // 업종 막대는 지구본 응답에서 그렸으므로 그 응답이 온 뒤에 봐야 "안 그렸다"가 성립한다.
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));
    await screen.findByText(COUNTRY_SECTION.lead);

    const flow = container.querySelector("#landing-flow");
    expect(flow).not.toBeNull();
    const scope = within(flow as HTMLElement);

    expect(scope.getByRole("heading", { level: 2 }).textContent).toBe(FLOW_SECTION.title);
    expect(flow?.textContent).toContain(FLOW_SECTION.lead);

    /*
     * 걷어낸 둘. 되돌리면 걸린다 — 업종 막대는 `ul`이었고(위 `GLOBE.industries`가 있으므로
     * 되돌리면 그려진다), 헤드라인 카드는 이 칸에서 `header`를 가진 유일한 것이었다.
     */
    expect(flow?.querySelector("ul")).toBeNull();
    expect(flow?.querySelector("header")).toBeNull();
    expect(flow?.textContent).not.toContain("오늘의 헤드라인");
    expect(flow?.textContent).not.toContain("오늘 뉴스가 몰린 업종");

    // 남는 것은 순서가 있는 세 단계다.
    expect(scope.getByRole("list").tagName).toBe("OL");
    expect(scope.getAllByRole("listitem")).toHaveLength(FLOW_SECTION.steps.length);
  });

  it("★ 설명은 오너가 정한 자리에서 두 줄이다 — 폭이 아니라 값이 줄을 바꾼다", async () => {
    const { container } = renderPage();

    const flow = container.querySelector("#landing-flow");
    const lead = within(flow as HTMLElement).getByText(
      (_, el) => el?.tagName === "P" && el.textContent === FLOW_SECTION.lead,
    );
    // `\n`을 그대로 두고 `whitespace-pre-line`이 줄을 바꾼다. 둘 중 하나가 빠지면 한 줄이 된다.
    expect(FLOW_SECTION.lead).toContain("\n");
    expect(lead.className).toContain("whitespace-pre-line");
  });

  it("★ 세 단계가 열의 오른쪽 끝에 붙는다 — 폭마다 실측한 여백을 두지 않는다 (2026-09-11)", async () => {
    const { container } = renderPage();

    /*
     * 2026-09-10에는 위 칸의 나라 박스 **중심**에 맞추려고 폭마다 실측한 여백(`xl:ml-36`·
     * `wide:ml-56`)을 두었다. 2026-09-11 요청 ㉕로 그 박스가 없어져 기준이 사라졌고, 끝에 붙이는
     * 규칙(`ml-auto`)은 폭·글자 크기·나라 이름이 바뀌어도 다시 재지 않는다. 실측값이 되살아나면
     * 이 단언이 걸린다.
     */
    const ol = container.querySelector("#landing-flow ol");
    expect(ol?.className).toContain("lg:ml-auto");
    expect(ol?.className).not.toMatch(/ml-36|ml-56|max-xl:|max-wide:/);
  });
});

describe("랜딩 — 나가는 길 (010 FR-011)", () => {
  it("주 CTA가 뉴스 화면을 가리킨다", async () => {
    renderPage();

    const links = await screen.findAllByRole("link", { name: HERO.primaryCta });
    for (const link of links) expect(link).toHaveAttribute("href", "/news");
  });

  it("★ 로그인 링크의 도착지는 앱 안이다 — 로그인 뒤 소개 화면으로 되돌아오지 않는다", async () => {
    renderPage();

    // `useLoginHref()`를 쓰면 지금 경로(`/`)가 실려 로그인을 마친 사람이 여기로 돌아온다.
    // 앱에 들어오려고 누른 버튼이므로 도착지를 `/news`로 못박았다(010 FR-011·013).
    const links = await screen.findAllByRole("link", { name: /Google로 시작하기/ });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/oauth2/authorization/google?returnTo=" + encodeURIComponent("/news"),
      );
    }
  });
});

describe("랜딩 — 들어가는 길은 마지막 칸이 갖는다 (010 FR-011a)", () => {
  it("★ 랭킹 칸에 CTA를 두지 않는다 — 표를 읽는 칸과 누르는 칸을 나눈다", async () => {
    const { container } = renderPage();

    /*
     * ⚠️ **`RANKING_SECTION.lead` 전체로 찾지 않는다.** 2026-09-10부터 그 값에 `\n`이 들어
     * 있는데(줄바꿈이 정해진 자리), 기본 정규화는 DOM 쪽 공백만 한 칸으로 접고 이 문자열
     * 매처는 그대로 두어 서로 어긋난다 — 찾는 문자열의 앞부분(줄바꿈 앞)만으로 기다린다.
     */
    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    const ranking = container.querySelector("#landing-ranking");
    expect(ranking).not.toBeNull();
    // 되돌리면(랭킹 칸에 `LandingCta`를 다시 두면) 이 단언이 걸린다.
    expect(ranking?.querySelectorAll('a[href="/news"]')).toHaveLength(0);
    expect(ranking?.textContent).not.toContain(HERO.primaryCta);
  });

  it("★ 마지막 칸이 권하는 문구와 버튼 둘을 갖는다", async () => {
    const { container } = renderPage();

    const entry = container.querySelector("#landing-entry");
    expect(entry).not.toBeNull();
    expect(entry?.textContent).toContain(ENTRY_SECTION.title);
    expect(entry?.textContent).toContain(ENTRY_SECTION.lead);

    expect(entry?.querySelectorAll('a[href="/news"]')).toHaveLength(1);
    expect(entry?.querySelectorAll('a[href^="/oauth2/authorization/google"]')).toHaveLength(1);
  });

  it("★ 제목이 문장의 토막이라 읽히는 이름은 설명까지다 — 훑는 사람이 토막만 듣지 않는다", async () => {
    const { container } = renderPage();

    await screen.findByText(ENTRY_SECTION.title);

    /*
     * ⚠️ **보이는 글자와 읽히는 이름이 다른 유일한 자리다**(요청 ㉛ · `SectionHead`의
     * `titleLabel`). 제목이 `~에서`로 끝나 설명으로 이어지므로, 눈으로는 한 문장이지만 제목만
     * 훑으면 토막까지만 들린다. 두 값을 합쳐 한 문자열로 만드는 되돌림(크기·색이 함께 무너진다)과
     * `aria-label`을 지우는 되돌림을 둘 다 이 단언이 잡는다.
     */
    const full = `${ENTRY_SECTION.title} ${ENTRY_SECTION.lead}`;
    const title = container.querySelector("#landing-entry-title");
    expect(title).not.toBeNull();
    expect(title).toHaveAccessibleName(full);
    // 보이는 글자는 제목만이다 — 설명이 제목 안으로 들어오면 걸린다.
    expect(title?.textContent).toBe(ENTRY_SECTION.title);

    /*
     * 칸의 이름은 `aria-labelledby`로 그 제목을 가리키므로(`LandingSection`) 같은 문장이
     * 된다 — 속성 하나가 제목과 칸을 함께 고친다.
     */
    expect(container.querySelector("#landing-entry")).toHaveAccessibleName(full);
  });

  it("★ 칸 목록의 마지막이 그 칸이다 — 인디케이터의 끝과 화면의 끝이 같아야 한다", () => {
    expect(LANDING_PAGES.at(-1)?.id).toBe("landing-entry");
  });

  it("★ 덩어리를 42rem으로 다시 묶는다 — 880px을 다 쓰면 글줄이 길어진다", async () => {
    const { container } = renderPage();

    /*
     * ⚠️ **`> div`의 첫 번째가 아니다.** 2026-09-10부터 첫 자식은 지구본 스크림이다
     * (`landing-globe-scrim`) — 콘텐츠 상자는 그 바로 다음 형제다.
     */
    const frame = container.querySelector("#landing-entry > .landing-globe-scrim + div");
    const block = frame?.firstElementChild;
    expect(block?.className).toContain("max-w-[42rem]");
    expect(block?.className).toContain("mx-auto");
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

    await screen.findByText(WORDMARK);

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

  it("★ 밤하늘을 이 화면이 그리지 않는다 — 그리면 지구본이 검정에 덮인다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    /*
     * ⚠️ **`main`이 `z-20`이라 이 트리 안의 무엇이든 배경 슬롯(`z-0`)보다 위에 그려진다.**
     * 그래서 밤은 `ShellFrame`이 지구본 슬롯 바로 앞에 두고, 이 화면은 그 위에 글자만 얹는다
     * (순서 단언은 `ShellFrame.test.tsx`에 있다). 여기로 되돌아오면 지구본이 다시 덮인다.
     */
    expect(container.querySelector("[data-app-background]")).toBeNull();
  });

  it("★ 밤 위의 글자는 밤의 사다리를 쓴다 — `ink`는 이 하늘 위에서 1.1:1이다", async () => {
    renderPage();

    /*
     * ⚠️ **되돌리기 쉬운 자리라 단언한다.** 다른 22개 화면이 전부 `text-ink`이므로 이 칸만
     * 다른 것이 실수처럼 보인다 — 되돌리면 첫 화면의 글자가 통째로 보이지 않는다.
     */
    const title = await screen.findByText(WORDMARK);
    expect(title.className).toContain("text-night-ink");
    expect(title.className).not.toContain("text-ink");
  });

  it("★ 히어로에 오늘 집계 카드를 두지 않는다 — 이 칸의 1급은 지구본이다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);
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

  it("★ 첫 화면은 이름만 말한다 — 브랜드 줄·제목·사실 한 줄을 두지 않는다 (2026-09-09 오너 요청)", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    /*
     * 이 자리는 설명을 줄이는 방향으로 두 번 고쳐진 뒤(부제 → 사실 한 줄, 시드 금액 제거)
     * 세 번째 요청으로 **없애는 쪽**이 되었다. 그래서 "무엇이 있다"가 아니라 **"무엇도 없다"**를
     * 단언한다 — 설명을 한 줄 되돌려 놓으면 이 단언이 걸린다.
     */
    const hero = container.querySelector("#landing-hero");
    expect(hero).not.toBeNull();

    // 걷어낸 셋. 되돌아오면 걸린다.
    /*
     * `펭귄밀크`는 **링크를 뺀 글자**에서 본다 — 1차 CTA가 요청 ㉘부터 `펭귄밀크 둘러보기`라 그
     * 낱말을 품는다. 걷어낸 브랜드 줄은 `<p>`였으므로, 링크 밖에서 그 낱말이 나오면 되돌아온 것이다.
     */
    const heroSansLinks = hero?.cloneNode(true) as HTMLElement;
    heroSansLinks.querySelectorAll("a").forEach((a) => a.remove());
    expect(heroSansLinks.textContent).not.toContain("펭귄밀크");
    expect(hero?.textContent).not.toContain("5개국");
    expect(hero?.textContent).not.toMatch(/오늘의 뉴스가/);

    /*
     * **덩어리는 둘뿐이다** — 인사와 이름 한 묶음, 그리고 CTA. 글자를 세는 것보다 이쪽이
     * 정확하다: 걷어낸 셋은 전부 이 덩어리의 형제 `<p>`였으므로, 설명을 한 줄 되돌리면
     * 자식이 셋이 된다.
     */
    const block = container.querySelector("#landing-hero .max-w-\\[42rem\\]");
    expect(block?.children).toHaveLength(2);

    // 남는 글자는 인사·이름·CTA 둘·안내뿐이다.
    for (const kept of [HERO.greeting, HERO.wordmark, HERO.primaryCta, HERO.scrollHint]) {
      expect(hero?.textContent).toContain(kept);
    }
  });

  it("★ 제목은 이름 하나다 — 인사를 `<h1>` 안에 두지 않는다", async () => {
    renderPage();

    /*
     * ⚠️ **인사를 제목 안에 넣으면 이 단언이 걸린다.** 이름이 `welcome PENGUIN MILK`가 되어
     * 보조 기술로 제목을 훑는 사람이 인사부터 듣는다. 이 화면의 제목은 서비스 이름이다.
     *
     * ⚠️ **낱말을 상자 둘로 나눠 쌓아도 걸린다.** 상자 경계에 공백을 넣어 주는지가 이름 계산
     * 구현마다 달라 `PENGUINMILK`로 붙을 수 있다(2026-09-09 실측: jsdom은 넣지 않는다).
     */
    const heading = await screen.findByRole("heading", { name: HERO.wordmark });
    expect(heading.tagName).toBe("H1");
    expect(heading.textContent).toBe(HERO.wordmark);
    expect(heading.textContent).not.toContain(HERO.greeting);

    // 인사는 제목 밖의 형제다.
    const greeting = screen.getByText(HERO.greeting);
    expect(greeting.tagName).toBe("P");
    expect(heading.contains(greeting)).toBe(false);
  });

  it("★ 이름이 서비스에서 가장 큰 글자다 — 그 상한은 상자 폭이 정한다 (FR-018)", async () => {
    renderPage();

    /*
     * ★ **폭은 폰트에서 실측했다**(2026-09-09 `Pretendard-Bold.ttf`의 `hmtx`). `PENGUIN MILK`
     * 열두 글자의 자폭 합이 **6.92em**이고 `tracking-tight`를 넣으면 6.62em이다 —
     * `text-8xl`(96px)의 실폭이 664px이고 `wide`의 상자가 832px이다.
     *
     * ⚠️ **다음 단계는 폭과 높이 둘 다에서 막힌다.** `text-9xl`(128px)은 886px로 `xl`부터
     * 내용이 쓰는 폭 880px(FR-015a)을 넘고, 덩어리 높이도 248px가 되어 잠긴 지구본의 여유를
     * 먹는다. **이 단언이 그 상한을 지킨다.**
     */
    const heading = await screen.findByRole("heading", { name: HERO.wordmark });
    expect(heading.className).toContain("wide:text-8xl");
    expect(heading.className).not.toContain("text-9xl");
    // 인사보다 커야 위계가 크기에 실린다(색은 둘 다 1급이다).
    expect(screen.getByText(HERO.greeting).className).toContain("text-2xl");
  });

  it("★ 첫 화면에 시드 금액을 두지 않는다 (2026-09-09 오너 결정)", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);
    /*
     * 천만 원은 **서비스 안에 들어온 뒤에 알면 되는 값**이고, 첫 화면에서 그것이 하던 일은
     * 범위를 말하는 두 숫자 사이에 세 번째 숫자를 끼워 셋 다 흐릿하게 만드는 것뿐이었다.
     * 금액이 다시 들어오면 이 단언이 먼저 걸린다.
     */
    const hero = container.querySelector("#landing-hero");
    expect(hero?.textContent).not.toContain("10,000,000");
    expect(hero?.textContent).not.toMatch(/[₩원]/);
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

    await screen.findByText(WORDMARK);

    /*
     * **덩어리를 폭으로 찾는다.** 2026-09-09 요청 ⑯으로 인사와 이름이 안쪽 상자에 한 번 더
     * 묶였으므로 제목의 부모는 이제 그 안쪽 상자다 — `parentElement`를 타고 올라가면 무엇을
     * 잡았는지 읽는 사람이 알 수 없다.
     */
    const group = container.querySelector("#landing-hero .max-w-\\[42rem\\]");
    expect(group).not.toBeNull();

    // 묶음은 남고 배경만 없다. 카드로 되돌리면 이 단언이 걸린다.
    expect(group?.className).not.toContain("glass");
    expect(container.querySelectorAll("#landing-hero .glass")).toHaveLength(0);
    expect(group?.className).toContain("flex-col");
  });

  it("★ 잠긴 지구본 위에 앉는 글자는 1급 색이다 — `ink-dim`은 음영 위에서 2.69:1이다", async () => {
    renderPage();

    const hint = await screen.findByText(HERO.scrollHint);
    // 아래에 남는 30%가 정확히 이 자리다(`GLOBE_PEEK`).
    expect(hint.className).toContain("text-ink");
    expect(hint.className).not.toContain("text-ink-dim");
  });
});

describe("랜딩 — CTA 둘의 순서와 부리색 (2026-09-09 오너 요청 ⑱)", () => {
  it("★ 로그인이 앞, 지구본이 뒤다 — DOM 순서가 곧 탭 순서다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    /*
     * 보이는 자리만 바꾸는 방법(`order-*`)을 쓰지 않았다. 그러면 **눈에 보이는 순서와 탭
     * 순서가 갈린다** — 키보드로 넘기는 사람이 화면의 뒤쪽 버튼에 먼저 닿는다.
     */
    for (const id of ["#landing-hero", "#landing-entry"]) {
      const links = [...container.querySelectorAll<HTMLAnchorElement>(`${id} a`)].filter(
        (a) => a.href.includes("oauth2") || a.getAttribute("href") === "/news",
      );
      expect(links).toHaveLength(2);
      expect(links[0].href).toContain("oauth2");
      expect(links[1].getAttribute("href")).toBe("/news");
    }
  });

  it("★ 1급을 가리키는 일이 채움 하나에 걸린다 — 자리는 이제 반대를 가리킨다", async () => {
    renderPage();

    /*
     * 종전에는 자리(앞)와 채움이 같은 방향을 가리켰다. 순서를 바꾼 뒤로는 자리가 보조를
     * 가리키므로 **채움이 유일한 신호다.** 채움을 잃으면 이 화면은 무엇을 눌러야 하는지
     * 말하지 않는다.
     */
    const primary = await screen.findAllByRole("link", { name: HERO.primaryCta });
    for (const link of primary) {
      expect(link.className).toContain("bg-beak");
      expect(link.className).toContain("font-semibold");
    }
  });

  it("★ 부리색 버튼은 채움이 경계를 만든다 — 테두리가 없다 (2026-09-11 요청 ㉛)", () => {
    /*
     * 요청 ㉛ 전까지 이 버튼은 테두리(`border-beak-edge`)로 경계를 만들었다. 그것이 필요했던
     * 이유는 **마지막 칸이 `void`(대낮)였기 때문**이고, 밝은 면 대 `void`는 1.87:1이라 경계가
     * 사라진다. 2026-09-10 요청 ㉓으로 두 자리가 다 밤이 되면서 **면 대 밤이 9.80:1**이 되어
     * 걷어낸 테두리(3.96:1)보다 오히려 높다.
     *
     * ⚠️ **그러므로 이 단언은 "테두리가 없다"가 아니라 "밤 위에서만 이렇게 둔다"를 지킨다.**
     * 이 버튼을 밝은 표면에 세우려면 테두리를 되살려야 한다 — 아래 색 단언이 그 조건을
     * 함께 붙잡는다(`Button`의 `beak` 주석에 계산이 있다).
     */
    const cls = buttonClass({ variant: "beak", size: "xl", shape: "pill" });
    expect(cls).toContain("bg-beak");
    expect(cls.split(/\s+/).some((c) => c.startsWith("border"))).toBe(false);

    /*
     * 글자는 `on-accent`(= `void`)다 (-224). 흰 글자는 이 채움 위에서 2.03:1이고, 다크 전환 뒤의
     * `ink`(#e8ecff)도 2.0:1이다. 면 대비로 경계를 만들려고 채움을 어둡게 하면 휘도가 갇혀
     * **탄 주황만 남는다** — 부리색이 아니다(2026-09-16까지는 그 주황이 업종색 `asset-auto`
     * #c2410c와 1.08:1이라 "업종 막대와 같은 색이 된다"가 이유 하나 더였다).
     * **이 세 단언이 그 되돌림을 막는다.**
     */
    const classes = cls.split(/\s+/);
    expect(classes).toContain("text-on-accent");
    expect(classes).not.toContain("text-ink");
    expect(classes).not.toContain("text-white");
  });

  it("★ 구글 버튼은 면과 윤곽선을 함께 갖는다 — 면만으로는 밝은 표면에서 사라진다 (요청 ㉜)", () => {
    /*
     * `beak`와 반대로 이쪽은 **테두리를 걷을 수 없다.** 흰 면 대 밤은 19.87:1이지만 흰 면 대
     * `void`는 **1.08:1**이라, 테두리를 걷는 순간 밝은 표면에서 버튼의 윤곽이 사라진다.
     * `ink-faint` 테두리가 `void` 위 4.63:1 · 밤 위 3.96:1로 두 방향 모두 1.4.11의 3:1을 넘는다.
     */
    const cls = buttonClass({ variant: "google", size: "xl", shape: "pill" });
    expect(cls).toContain("bg-white");
    expect(cls).toContain("inset-ring-ink-faint");

    /*
     * ⚠️ **`border`로 바꾸면 옆의 `beak`와 높이가 2px 갈린다.** 테두리는 높이가 `auto`일 때
     * 바깥으로 자라는데 `beak`는 요청 ㉛ 이후 테두리가 없다(54px 대 52px). 그림자로 그리는
     * `inset-ring`은 자리를 차지하지 않는다.
     */
    expect(cls.split(/\s+/).some((c) => c.startsWith("border"))).toBe(false);

    // 글자는 `on-accent`다 — 흰 면 위 19.87:1. 다크(-224)의 `ink`는 밝은 색이라 흰 면 위에서 사라진다(1.2:1).
    // 부분 일치가 아니라 토큰 단위로 본다 — `text-ink-dim`이 들어와도 `text-ink`를 잡아야 한다.
    const tokens = cls.split(/\s+/);
    expect(tokens).toContain("text-on-accent");
    expect(tokens).not.toContain("text-ink");
    expect(tokens).toContain("font-semibold");

    /*
     * ⚠️ **밝기 필터를 쓰지 않는다.** `brightness-95`는 자식까지 물들여 G 마크의 상표색을
     * 함께 어둡게 만든다 — hover는 면을 갈아 끼우는 방식이어야 한다.
     */
    expect(cls).not.toContain("brightness");
    // hover 면은 `ink`(다크에서 가장 밝은 토큰). `void-2`는 다크에서 어두워 hover 순간 버튼이 뒤집힌다.
    // `hover:bg-ink-dim`으로 바뀌면 부분 일치는 통과하므로 토큰 단위로 본다.
    expect(tokens).toContain("hover:bg-ink");
    expect(tokens).not.toContain("hover:bg-void-2");
  });

  it("★ G 마크가 글자가 아니라 그림이다 — 상표는 흉내 낼 수 없다 (요청 ㉜)", async () => {
    const { container } = renderPage();

    await screen.findAllByRole("link", { name: /Google로 시작하기/ });

    for (const id of ["#landing-hero", "#landing-entry"]) {
      const link = container.querySelector<HTMLElement>(`${id} a[href*="oauth2"]`);
      const mark = link?.querySelector("svg");
      expect(mark).not.toBeNull();
      // 마크는 읽히지 않는다 — 이름은 옆의 글자가 갖는다(`AGENTS.md §6`).
      expect(mark).toHaveAttribute("aria-hidden");
      // 네 색이 모두 살아 있어야 구글 로그인으로 읽힌다. `currentColor`로 바꾸면 한 색이 된다.
      const fills = [...(mark?.querySelectorAll("path") ?? [])].map((el) => el.getAttribute("fill"));
      expect(fills).toEqual(expect.arrayContaining(["#EA4335", "#4285F4", "#FBBC05", "#34A853"]));
    }
  });
});

describe("랜딩 — CTA의 치수는 버튼이 갖는다 (010 FR-018)", () => {
  it("★ 두 CTA가 `xl` 한 단계를 그대로 쓴다 — 글자 크기만 덮어쓰면 여백이 따라오지 않는다", async () => {
    const { container } = renderPage();

    const primary = await screen.findAllByRole("link", { name: HERO.primaryCta });
    for (const link of primary) {
      // 1차는 채움이라 두 표면에서 같다. 2026-09-09 요청 ⑱로 부리색 변형이 되었다.
      expect(link.className).toBe(buttonClass({ variant: "beak", size: "xl", shape: "pill" }));
    }

    await screen.findAllByRole("link", { name: /Google로 시작하기/ });

    /*
     * ⚠️ **보조는 두 칸이 같은 변형을 쓴다**(2026-09-10 요청 ㉓ — 그전에는 칸마다 달랐다).
     * 2026-09-11 요청 ㉜으로 그 변형이 `outline-night`에서 `google`로 바뀌었다 — 테두리와
     * 2급 글자만으로 선 버튼이 꺼져 있는 것처럼 읽혔다.
     *
     * 색까지 변형이 정한 그대로다 — 덧붙인 클래스가 있으면 이 단언이 걸린다(`LandingCta`).
     */
    const inHero = container.querySelector<HTMLElement>('#landing-hero a[href*="oauth2"]');
    expect(inHero?.className).toBe(buttonClass({ variant: "google", size: "xl", shape: "pill" }));

    const inEntry = container.querySelector<HTMLElement>('#landing-entry a[href*="oauth2"]');
    expect(inEntry?.className).toBe(buttonClass({ variant: "google", size: "xl", shape: "pill" }));
  });

  it("★ 누를 수 있다는 것을 화면이 말한다 — hover와 press가 붙는다", async () => {
    renderPage();

    const [primary] = await screen.findAllByRole("link", { name: HERO.primaryCta });
    // 2026-09-09까지 `transition-colors`만 있고 정작 바뀌는 색이 없었다.
    expect(primary.className).toContain("hover:brightness-95");
    expect(primary.className).toContain("active:scale-[0.98]");
    expect(primary.className).toContain("motion-reduce:active:scale-100");
  });
});

describe("랜딩 — 한 칸씩 넘어간다 (010 FR-017)", () => {
  it("★ 인디케이터가 가리키는 칸이 실제로 있다 — 목록과 화면이 어긋나면 링크가 허공을 가리킨다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    for (const page of LANDING_PAGES) {
      expect(container.querySelector(`#${page.id}`)).not.toBeNull();
    }
  });

  it("★ 칸마다 스냅 지점이 붙는다 — 없으면 자유 스크롤이 되어 fullpage가 아니다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    for (const page of LANDING_PAGES) {
      expect(container.querySelector(`#${page.id}`)?.className).toContain("snap-start");
    }
  });

  it("★ 랜딩을 떠나면 문서의 스냅 표시를 지운다 — 남으면 앱 화면 전체가 칸 단위로 튄다", async () => {
    const { unmount } = renderPage();

    await screen.findByText(WORDMARK);
    expect(document.documentElement.hasAttribute("data-landing-snap")).toBe(true);

    unmount();
    expect(document.documentElement.hasAttribute("data-landing-snap")).toBe(false);
  });
});

describe("랜딩 — 나라를 고르는 칸 (010 FR-002c·004)", () => {
  it("★ 나라 칸이 하나다 — 다섯이면 인디케이터의 점 절반이 같은 종류가 된다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    /*
     * 2026-09-09까지 나라가 다섯 칸을 차지했다(`landing-country-kr` … `-de`). 되돌리면
     * **하늘의 곡선도 함께 어긋나므로**(`globals.css`의 `app-sky` — 백분율이 칸 수 기준이던 시절의 판단이다) 여기서 잡는다.
     */
    expect(LANDING_PAGES.filter((page) => page.id.startsWith("landing-country"))).toHaveLength(1);
    expect(container.querySelectorAll("section[id^='landing-country']")).toHaveLength(1);

    // 문구는 그 한 칸에 한 벌이다.
    expect(screen.getAllByText(COUNTRY_SECTION.title)).toHaveLength(1);
    expect(screen.getAllByLabelText(COUNTRY_SECTION.pickerLabel)).toHaveLength(1);
  });

  it("★ 나라를 고르는 것이 진짜 버튼 다섯이다 — `div`면 Tab으로 닿지 않는다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(COUNTRY_ORDER.length);

    // 이름은 국가명이다 — 국기는 `aria-hidden`이라 이름을 만들지 않는다.
    for (const code of COUNTRY_ORDER) {
      expect(within(list).getByRole("button", { name: countryLabel(code) })).toBeInTheDocument();
    }
  });

  it("★ 고른 나라를 `aria-pressed`로도 알린다 — 강조가 색과 굵기에만 실리면 안 된다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    const pressed = within(list)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");

    // 처음에는 첫 나라다 — 아무것도 고르지 않은 상태를 두면 어느 나라도 크지 않다.
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName(countryLabel(COUNTRY_ORDER[0]));
  });

  it("★ 3초마다 다음 나라로 넘어가고 마지막에서 첫 나라로 돌아온다 (2026-09-11 요청 ㉖)", async () => {
    vi.useFakeTimers();
    try {
      const list = await renderWithFakeTimers();

      // 한 바퀴를 돈다 — 마지막 나라 다음이 첫 나라인지가 이 반복의 요점이다.
      for (const code of [...COUNTRY_ORDER.slice(1), COUNTRY_ORDER[0]]) {
        await advance(AUTO_ADVANCE_MS);
        expect(pressedButton(list)).toHaveAccessibleName(countryLabel(code));
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("★ 나라를 누르면 멈춘다 — 고른 나라를 3초 뒤에 빼앗지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const list = await renderWithFakeTimers();

      fireEvent.click(within(list).getByRole("button", { name: countryLabel("de") }));
      expect(pressedButton(list)).toHaveAccessibleName(countryLabel("de"));

      // 세 바퀴를 돌려도 그대로다. 멈추지 않으면 여기서 다른 나라가 잡힌다.
      await advance(AUTO_ADVANCE_MS * COUNTRY_ORDER.length * 3);
      expect(pressedButton(list)).toHaveAccessibleName(countryLabel("de"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("★ 포커스가 목록 안에 있는 동안 멈추고 나가면 다시 돈다", async () => {
    vi.useFakeTimers();
    try {
      const list = await renderWithFakeTimers();
      const first = within(list).getByRole("button", { name: countryLabel(COUNTRY_ORDER[0]) });

      // Tab으로 훑는 사이에 고른 나라가 바뀌면 지금 어느 줄에 있는지가 흐려진다.
      await act(async () => first.focus());
      await advance(AUTO_ADVANCE_MS * 2);
      expect(pressedButton(list)).toHaveAccessibleName(countryLabel(COUNTRY_ORDER[0]));

      // 누른 것이 아니므로 나가면 되돌아온다.
      await act(async () => first.blur());
      await advance(AUTO_ADVANCE_MS);
      expect(pressedButton(list)).toHaveAccessibleName(countryLabel(COUNTRY_ORDER[1]));
    } finally {
      vi.useRealTimers();
    }
  });

  it("★ 동작 줄이기에서는 돌지 않는다 — 첫 나라가 선택된 채로 선다 (010 FR-007)", async () => {
    const matchMedia = vi
      .spyOn(window, "matchMedia")
      .mockImplementation(
        (query: string) =>
          ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
      );
    vi.useFakeTimers();
    try {
      const list = await renderWithFakeTimers();

      await advance(AUTO_ADVANCE_MS * 3);
      expect(pressedButton(list)).toHaveAccessibleName(countryLabel(COUNTRY_ORDER[0]));
    } finally {
      vi.useRealTimers();
      matchMedia.mockRestore();
    }
  });

  it("★ 줄 높이가 고정이다 — 고른 줄만 커지면 3초마다 목록이 출렁인다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    // 가장 큰 줄(`text-3xl`)의 높이로 모든 줄을 맞춘다. jsdom은 레이아웃이 없으므로 클래스로 본다.
    for (const button of within(list).getAllByRole("button")) {
      expect(button.className).toContain("min-h-12");
    }
  });

  it("★ 나라를 누르면 지구본이 그 나라로 돌고 눌린 나라와 건수가 바뀐다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    const pressed = () =>
      within(list)
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true");

    // 처음 상태를 확인한 뒤에 누른다 — 누르지 않아도 통과하는 단언이 되지 않게.
    await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBe("kr"));
    expect(pressed()[0]).toHaveAccessibleName("대한민국");

    fireEvent.click(within(list).getByRole("button", { name: "미국" }));

    // 회전은 `focusLonLat`이 바뀌는 것으로 걸린다(`lib/globe/engine.ts`의 구독).
    await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBe("us"));
    expect(useGlobeStore.getState().focusLonLat).toEqual([-98, 39]);

    // 칸의 제목(`오늘의 토픽`)은 그대로고 눌린 버튼이 바뀐다(2026-09-11 요청 ㉕ — 오른쪽 박스는 없다).
    expect(pressed()).toHaveLength(1);
    expect(within(list).getByRole("button", { name: "미국" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // 건수도 그 나라의 것으로 바뀐다 — 8건은 목 응답의 미국 값이다.
    await waitFor(() => expect(screen.getByText("8")).toBeInTheDocument());
  });

  it("★ 비추기는 이 칸을 벗어나면 풀린다 — 남기면 다음 칸에서 지구본이 굳는다", async () => {
    /*
     * ⚠️ **`unmount()`로 확인할 수 없다.** 랜딩을 떠날 때는 `useGlobeStage`의 정리가
     * `leaveStage()`를 부르고 그것이 `spotlightCountry`까지 지우므로, **이 칸의 정리를 지워도
     * 통과한다**(2026-09-09에 일부러 부숴 보고 알았다 · `AGENTS.md §9`). 그래서 떠나는 것이
     * 아니라 **칸을 벗어나는 것**을 재현한다 — 관찰자에게 "이제 안 보인다"를 알린다.
     *
     * 스텁을 이 테스트 안에서만 덮는다. `vitest.setup.ts`의 것은 언제나 "보인다"를 돌려주므로
     * 나가는 쪽을 재현할 수 없다.
     */
    const watchers: { cb: IntersectionObserverCallback; targets: Element[] }[] = [];
    const original = globalThis.IntersectionObserver;

    class Recording {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds: readonly number[] = [];
      private readonly entry: { cb: IntersectionObserverCallback; targets: Element[] };

      constructor(cb: IntersectionObserverCallback) {
        this.entry = { cb, targets: [] };
        watchers.push(this.entry);
      }

      observe(target: Element): void {
        this.entry.targets.push(target);
        // 실제 관찰자도 `observe()` 직후 현재 상태로 한 번 부른다(설정 파일의 스텁과 같다).
        this.entry.cb(
          [{ target, isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }

      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }

    globalThis.IntersectionObserver = Recording as unknown as typeof IntersectionObserver;

    try {
      const { container } = renderPage();
      await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBe("kr"));

      // 나라 칸만 화면에서 내보낸다 — 다른 칸의 관찰자는 그대로 둔다.
      const section = container.querySelector("#landing-country")!;
      act(() => {
        for (const w of watchers) {
          if (!w.targets.includes(section)) continue;
          w.cb(
            [{ target: section, isIntersecting: false, intersectionRatio: 0 } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          );
        }
      });

      await waitFor(() => expect(useGlobeStore.getState().spotlightCountry).toBeNull());
      // 지구본의 비킴도 함께 풀린다 — 남기면 다음 칸에서 지구본이 왼쪽에 굳는다(요청 ㉕).
      expect(useGlobeStore.getState().globeAside).toBe(false);
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });

  it("★ 오른쪽 박스가 없다 — 나라 칸의 내용은 지구본 옆 목록 하나다 (2026-09-11 요청 ㉕)", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    // 표면도 링크도 없다. 제목은 나라 이름이 아니라 `오늘의 토픽`이다.
    expect(container.querySelectorAll("#landing-country .glass")).toHaveLength(0);
    expect(container.querySelectorAll("#landing-country a")).toHaveLength(0);
    expect(container.querySelector("#landing-country-title")?.textContent).toBe(COUNTRY_SECTION.title);

    /*
     * 목록은 `lg`부터 칸 기준 `absolute`로 지구본 바로 오른쪽에 선다. 왼쪽 끝의 식은 엔진이 지구본을
     * 놓는 식과 같아야 한다 — 오른쪽에 비우는 폭(`ASIDE_INSET_PX`)과 반지름 비율(`GLOBE_FILL / 2`)이
     * 클래스 문자열에 그 수 그대로 들어 있는지 본다. 한쪽만 바꾸면 목록이 지구본 위에 앉거나 멀어진다.
     */
    const picker = container.querySelector("#landing-country > div > div");
    expect(picker?.className).toContain("lg:absolute");
    expect(picker?.className).toContain("lg:top-1/2");
    expect(picker?.className).toContain(`${ASIDE_INSET_PX}px`);
    expect(picker?.className).toContain(`${GLOBE_FILL / 2}*min(`);
  });

  it("★ 눌린 나라는 크고 그 오른쪽에 건수가 선다 — 다른 나라에는 건수가 없다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    const buttons = within(list).getAllByRole("button");
    const pressed = buttons.filter((b) => b.getAttribute("aria-pressed") === "true");
    const others = buttons.filter((b) => b.getAttribute("aria-pressed") !== "true");

    // 크기는 글자 사다리로 바꾼다 — `transform: scale`은 배치를 바꾸지 않아 위아래 줄을 덮는다.
    expect(pressed[0].className).toContain("text-3xl");
    for (const b of others) expect(b.className).toContain("text-base");

    // 건수는 눌린 줄에만 있고 그 줄 안에 있다. 보조 기술에는 `오늘 토픽`이 앞에 붙는다.
    const counts = list.querySelectorAll(".num");
    expect(counts).toHaveLength(1);
    expect(pressed[0].parentElement?.contains(counts[0])).toBe(true);
    expect(within(list).getByText(COUNTRY_SECTION.cardCountLabel)).toHaveClass("sr-only");

    // 밤 위에 표면 없이 서므로 밤의 사다리다.
    expect(pressed[0].className).toContain("text-night-ink");
    expect(counts[0].className).toContain("text-night-ink");
  });

  it("★ 칸에 있는 동안 지구본이 왼쪽으로 비킨다 — 다른 칸에서는 가운데다", async () => {
    renderPage();

    // 설정 파일의 관찰자 스텁은 언제나 "보인다"를 돌려주므로 마운트하면 비킴이 켜진다.
    await waitFor(() => expect(useGlobeStore.getState().globeAside).toBe(true));
    // 풀리는 쪽은 "비추기는 이 칸을 벗어나면 풀린다" 테스트가 함께 본다.
  });

  it("★ 여섯 칸이 같은 상자를 쓴다 — 칸마다 폭과 중심이 갈리면 넘길 때 내용이 흔들린다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    /*
     * 히어로와 나라 칸, 그리고 `StickySection`을 쓰는 세 칸은 상자를 조립하는 코드가 서로
     * 다르므로, **셋이 같은 상수를 부르는지**를 본다. 하나라도 자기 폭을 따로 적으면 걸린다.
     */
    /*
     * ⚠️ **`> div`로 첫 자식을 잡지 않는다.** 2026-09-09부터 히어로의 첫 자식은 오로라 층이다
     * (`HeroAurora`) — 배경 층이 하나 늘 때마다 이 단언이 엉뚱한 상자를 보게 된다.
     * 상자는 **글자를 담은 것**이므로 그것으로 찾는다.
     */
    const hero = container.querySelector("#landing-hero-title")?.closest("section > div");
    expect(hero?.className).toBe(LANDING_FRAME);

    // 나라 다섯 칸은 상자 하나를 함께 쓴다 — 그 상자는 두 열 그리드의 부모다.
    const countryFrame = container.querySelector("#landing-country > div");
    expect(countryFrame?.className).toBe(LANDING_FRAME);

    /*
     * 네 칸(흐름·판단·랭킹·마지막)은 `relative`가 하나 더 붙는다(2026-09-10 지구본 스크림) —
     * 스크림이 `absolute`라 콘텐츠 상자도 "포지션드"여야 그 앞에 선다(`StickySection`·
     * `EntryScene` 주석). 폭·여백은 그대로 `LANDING_FRAME`이므로 완전히 같은 문자열 대신
     * 포함 여부로 본다. 마지막 칸도 예외가 아니다(FR-011a) — 히어로처럼 상자 안에서 덩어리를
     * 다시 묶는다.
     */
    for (const id of ["landing-flow", "landing-judgement", "landing-ranking", "landing-entry"]) {
      const frame = container.querySelector(`#${id}`)?.lastElementChild;
      expect(frame?.className, id).toContain(LANDING_FRAME);
      expect(frame?.className, id).toBe(`relative ${LANDING_FRAME}`);
    }
  });

  it("★ 상자는 좌우가 같다 — 한쪽만 비우면 중심이 화면 중심에서 밀린다", () => {
    /*
     * 오른쪽만 `pr-40`으로 비우던 2026-09-09까지는 상자의 중심이 화면 중심에서 80px 왼쪽에
     * 있었고, 1920에서 흐름·판단·랭킹 칸의 내용이 **272에서 시작해 폭이 1223**이었다.
     * 지구본은 화면 중심에 있으므로 그만큼 어긋나 보인다.
     *
     * **상자는 어느 폭에서도 좌우가 같아야 한다.** 인디케이터 자리를 비우는 일은 칸이 자기
     * 안에서 하고(`xl` 미만), 남는 폭이 있는 `xl`부터는 상자가 양쪽에서 함께 뺀다.
     */
    expect(LANDING_FRAME).toContain("mx-auto");
    expect(LANDING_FRAME).toContain("xl:px-40");
    expect(LANDING_FRAME).not.toContain("pr-");
    expect(LANDING_FRAME).not.toContain("pl-");
  });

  it("★ `xl` 미만에서는 칸이 자기 안에서 인디케이터 자리를 비운다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    /*
     * 상자가 좌우 대칭이므로 이 몫은 칸 안에 있어야 한다. 없으면 1024~1279에서 랭킹 표가
     * 인디케이터 아래로 흘러 들어간다. 나라 칸은 2026-09-11 요청 ㉕로 오른쪽 열이 없어졌다 —
     * 목록은 지구본 옆에 `absolute`로 서고 그 자리는 인디케이터 앞에서 끝난다(나라 칸 describe).
     */
    for (const id of ["landing-flow", "landing-judgement", "landing-ranking"]) {
      const grid = container.querySelector(`#${id}`)?.lastElementChild?.firstElementChild;
      expect(grid?.className).toContain("lg:pr-32");
      expect(grid?.className).toContain("xl:pr-0");
    }
  });

  it("★ 그리드 열이 좁아질 수 있다 — `min-width:auto`가 남아 있으면 390에서 가로 스크롤이 생긴다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    /*
     * 랭킹 표가 `min-w-[26rem]`(416px)이라, 그리드 항목의 기본 `min-width: auto`를 풀지 않으면
     * 한 열로 쌓이는 폭에서 열이 466px로 벌어져 **문서에 92px짜리 가로 스크롤이 생긴다**
     * (010 FR-015 위반, 2026-09-09에 390에서 실측). 표를 감싼 `overflow-x-auto`는 부모가
     * 좁아질 수 있어야 제 일을 한다.
     */
    for (const id of ["landing-flow", "landing-judgement", "landing-ranking"]) {
      const grid = container.querySelector(`#${id}`)?.lastElementChild?.firstElementChild;
      for (const column of [...(grid?.children ?? [])]) {
        expect(column.className).toContain("min-w-0");
      }
    }
  });

  it("★ 왼쪽 문구 아래에 스크롤 안내를 두지 않는다", async () => {
    renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);
    // 히어로의 안내와 같은 말을 두 번 하지 않는다. 되살리면 이 단언이 걸린다.
    expect(screen.queryByText(/스크롤을 내리면/)).toBeNull();
  });

  it("고른 나라는 언제나 하나다 — 둘이 눌린 것으로 읽히면 건수가 둘이 된다", async () => {
    renderPage();

    const list = await screen.findByLabelText(COUNTRY_SECTION.pickerLabel);
    fireEvent.click(within(list).getByRole("button", { name: "독일" }));

    const pressed = within(list)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName("독일");
  });
});

describe("랜딩 — 예시임을 숨기지 않는다 (010 FR-009)", () => {
  it("★ 판단 칸의 두 카드에 `예시` 표시가 있다", async () => {
    renderPage();

    /*
     * 주문 확인과 하루 뒤 둘이다. 하나라도 사라지면 지어낸 숫자가 실제 값으로 읽힌다.
     *
     * ⚠️ **랭킹 카드의 배지는 2026-09-11 오너 요청 ㉗으로 뗐다** — 그 칸의 닉네임과 수익률도
     * 지어낸 값이므로 `FR-009`가 요구하던 자리인데, 오너가 뗄 것을 지시했다. 판단 칸의 둘은
     * 그대로이므로 랜딩에서 "예시"라는 말이 사라진 것은 아니다. 아래 랭킹 테스트가 그 칸에
     * 배지가 **없다는 것**을 따로 단언한다 — 되살아나면 둘 중 하나가 걸린다.
     */
    const badges = await screen.findAllByText(DEMO_BADGE);
    expect(badges).toHaveLength(2);
  });
});

describe("랜딩 — 랭킹 표 (2026-09-11 오너 요청 ㉗)", () => {
  it("★ 표의 행은 밝아지기만 하고 움직이지 않는다 — 옮기면 스크롤 막대가 생겼다 사라진다", async () => {
    const { container } = renderPage();

    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    /*
     * 세 줄은 여전히 차례로 나타난다(`data-reveal` + `--reveal-delay`). 옮기지 않는 것은
     * `landing.css`의 `tr` 규칙이 한다 — jsdom에는 레이아웃이 없어 막대를 잴 수 없으므로
     * **그 규칙이 파일에 있는지**를 본다(`LandingLoader.test`가 가림막의 시간을 대조하는 방식).
     *
     * 실측(1440×900): 규칙이 없으면 행이 16px 내려가 세로 막대가 서고, 그 막대가 폭을 15px
     * 먹어 가로 막대까지 생기며 카드 높이가 321 → 336 → 321로 뛴다.
     */
    const rows = container.querySelectorAll("#landing-ranking tbody tr[data-reveal]");
    expect(rows).toHaveLength(3);

    const css = readFileSync(resolve(process.cwd(), "src/app/landing.css"), "utf8");
    expect(css).toMatch(/\[data-reveal-ready\] tr\[data-reveal="pending"\] \{\s*transform: none;/);
  });

  it("★ 넘침 상자는 그대로 둔다 — 좁은 폭에서 표만 스크롤해야 문서가 넘치지 않는다", async () => {
    const { container } = renderPage();

    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    // 위 규칙은 상자를 없애는 것이 아니라 **행을 옮기지 않는 것**으로 푼다(FR-015).
    const box = container.querySelector("#landing-ranking .overflow-x-auto");
    expect(box).not.toBeNull();
    expect(box?.querySelector("table")?.className).toContain("min-w-[26rem]");
  });

  it("★ 첫 열과 끝 열이 안쪽으로 들여쓴다 — 내 줄의 배경 가장자리에 값이 붙지 않는다", async () => {
    const { container } = renderPage();

    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    // 배경이 표의 좌우 끝까지 차는 줄이 있으므로(`bg-neon-blue/10`) 값이 그 가장자리에 붙는다.
    const table = container.querySelector("#landing-ranking table") as HTMLElement;
    const me = table.querySelector("tbody tr.bg-neon-blue\\/10") as HTMLElement;
    expect(me).not.toBeNull();
    expect(me.children[0].className).toContain("pl-3");
    expect(me.children[3].className).toContain("pr-3");

    // 헤더도 같이 들여쓴다 — 한쪽만 주면 열이 어긋난다.
    const heads = table.querySelectorAll("thead th");
    expect(heads[0].className).toContain("pl-3");
    expect(heads[3].className).toContain("pr-3");
  });

  it("★ 랭킹 카드에 `예시` 배지가 없다 (오너 요청 ㉗)", async () => {
    const { container } = renderPage();

    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    const ranking = container.querySelector("#landing-ranking") as HTMLElement;
    expect(within(ranking).queryByText(DEMO_BADGE)).toBeNull();
    // 제목은 그대로다 — 배지만 뗐다.
    expect(ranking.textContent).toContain(RANKING_SECTION.tableHeading);
  });
});

describe("랜딩 — 지구본 무대의 범위 (010 FR-003 · 2026-09-11 요청 ㉙)", () => {
  it("★ 여섯 칸 전부가 무대 안에 있다 — 검정 하늘 위의 16% 지구본은 사라진 것으로 읽힌다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    /*
     * ⚠️ **칸 하나를 상자 밖으로 옮기면 그 칸에서만 조용히 흐려진다**(흐림 5px·16%). 그것이
     * 실제로 두 번 사고를 냈다: 2026-09-09에는 셋째 칸부터 물러나 **지구본과 내용 사이에 낀
     * 흰 막**으로 읽혔고(밝은 하늘), 요청 ㉙에서는 마지막 칸의 지구본이 **배경보다 뒤에 있는
     * 것처럼** 읽혔다(검정 하늘 + 40% 스크림). 그래서 목록 전부가 안에 있는지를 목록 기준으로
     * 본다 — 칸을 더할 때도 이 단언이 그 칸을 함께 요구한다.
     */
    const stage = container.querySelector("[data-globe-stage]");
    expect(stage).not.toBeNull();
    for (const page of LANDING_PAGES) {
      expect(stage!.querySelector(`#${page.id}`), page.id).not.toBeNull();
    }

    /*
     * ⚠️ **상자 안에 있는 것만으로는 무대가 켜지지 않는다.** 요청 ㉙로 관찰자를 걷고 조건
     * 없는 선언으로 바꿨으므로(`LandingGlobeStage`), 선언을 지우면 위의 단언은 그대로 통과하고
     * 화면만 흐려진다. 스토어의 값을 함께 본다.
     */
    await waitFor(() => expect(useGlobeStore.getState().placement).toBe("stage"));
  });

  it("★ 밤 위의 칸 제목은 밤의 사다리다 — 여섯 칸 전부다", async () => {
    const { container } = renderPage();

    await screen.findByText(WORDMARK);

    /*
     * 여섯 칸의 하늘이 문서 끝까지 검정 100%이므로(`app-sky`, 2026-09-10 요청 ㉓) 표면 없는
     * 제목·리드는 어느 칸에서나 `night-ink`여야 한다 — `ink`는 거기서 1.1:1이다. 되돌리기 쉬운
     * 자리라 단언한다(첫 화면의 같은 단언과 이유가 같다). 요청 ㉓ 전에는 마지막 칸만 `ink`
     * 였다 — 그 예외가 이제 없다.
     */
    for (const id of ["landing-flow", "landing-judgement", "landing-ranking", "landing-entry"]) {
      const title = container.querySelector(`#${id}-title`);
      expect(title, id).not.toBeNull();
      expect(title!.className).toContain("text-night-ink");
      /*
       * ⚠️ **`not.toContain("text-ink")`로 걸지 않는다** — `text-night-ink` 자체가 그 문자열을
       * 부분 문자열로 담고 있어 항상 걸린다. 클래스 목록을 공백으로 나눠 **정확히 `text-ink`인
       * 항목**이 없는지를 본다.
       */
      expect(title!.className.split(/\s+/)).not.toContain("text-ink");
    }
  });
  /*
   * 마지막 칸의 버튼이 `outline-night`을 쓰는지는 "랜딩 — CTA 둘의 순서와 부리색" describe의
   * "★ 두 CTA가 xl 한 단계를 그대로 쓴다" 테스트가 이미 `buttonClass()`로 정확히 단언한다 —
   * 여기서 다시 대충 짚으면 같은 것을 두 벌로 확인하게 된다.
   */
});

describe("랜딩 — 지구본과 콘텐츠 사이의 스크림 (2026-09-10 오너 요청)", () => {
  /*
   * 지구본이 3~5번 칸에서도 무대에 계속 떠 있으면서(위 "지구본 무대의 범위") 그 위의 밤 사다리
   * 글자와 대비가 무너졌다. `StickySection`이 지구본과 콘텐츠 사이에 `landing-globe-scrim`을
   * 두어 지구본만 옅게 가린다 — 나라 칸(2번)은 이 칸들과 달리 스스로 상자를 조립하므로
   * (`CountryTour`) 이 스크림을 갖지 않고, 지구본이 그대로 선명하다.
   *
   * **마지막 칸(6번)도 같은 스크림을 갖는다**(2026-09-10 두 번째 요청 — "배경과 overlay
   * 형식을 3~5번 칸과 일관되게"). 그 칸의 지구본은 무대 밖(16%)이라 이미 흐리지만, `StickySection`
   * 을 쓰지 않아 그 컴포넌트의 스크림을 물려받지 못하므로 `EntryScene`이 직접 얹는다.
   */
  it("★ 3~6번 칸에 스크림이 있다 — 1·2번 칸은 지구본이 그대로 보여야 한다", async () => {
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    for (const id of ["landing-flow", "landing-judgement", "landing-ranking", "landing-entry"]) {
      const scrim = container.querySelector(`#${id} > .landing-globe-scrim`);
      expect(scrim, id).not.toBeNull();
      // 장식이다 — 보조 기술에는 없는 것으로 다룬다.
      expect(scrim).toHaveAttribute("aria-hidden");
    }

    for (const id of ["landing-hero", "landing-country"]) {
      expect(container.querySelector(`#${id} .landing-globe-scrim`), id).toBeNull();
    }
  });

  it("★ 스크림이 DOM에서 콘텐츠보다 먼저 온다 — 나중 형제가 위에 그려진다", async () => {
    /*
     * ⚠️ **`position` 없이는 이 순서만으로 부족하다.** 스크림은 `absolute`이고 콘텐츠 상자가
     * `position` 없는 보통 흐름이면, 같은 쌓임 문맥에서 포지션드 요소가 보통 흐름 뒤에 그려져
     * DOM 순서와 무관하게 스크림이 위로 올라온다. 그래서 콘텐츠 상자도 `relative`여야 한다
     * (`StickySection`·`EntryScene` 주석) — 이 값이 없으면 텍스트가 스크림에 덮인다.
     */
    const { container } = renderPage();

    await screen.findByText(COUNTRY_SECTION.lead);

    for (const id of ["landing-flow", "landing-judgement", "landing-ranking", "landing-entry"]) {
      const section = container.querySelector(`#${id}`);
      const [scrim, frame] = [...(section?.children ?? [])];
      expect(scrim?.className, id).toContain("landing-globe-scrim");
      expect(scrim?.className, id).toContain("absolute");
      expect(frame?.className, id).toContain("relative");
      expect(frame?.className, id).toContain(LANDING_FRAME);
    }
  });
});

describe("랜딩 — 랭킹 칸 제목·설명은 정해진 자리에서 줄이 바뀐다 (2026-09-10 오너 요청)", () => {
  it("★ 제목과 설명 둘 다 두 줄이다 — 값의 `\\n`을 `whitespace-pre-line`이 그대로 그린다", async () => {
    /*
     * 이 칸의 제목이 랜딩에서 처음으로 줄바꿈을 쓰는 제목이다(그전까지는 `lead`만 그랬다) —
     * `SectionHead`의 `<h2>`에도 `whitespace-pre-line`을 붙였는지를 이 테스트가 잡는다.
     */
    const { container } = renderPage();

    await screen.findByText(/랭킹으로 투자 실력을 확인해보세요/);

    const title = container.querySelector("#landing-ranking-title");
    expect(title?.textContent).toBe(RANKING_SECTION.title);
    expect(title?.className).toContain("whitespace-pre-line");
    expect(RANKING_SECTION.title).toContain("\n");

    const lead = within(container.querySelector("#landing-ranking") as HTMLElement).getByText(
      (_, el) => el?.tagName === "P" && el.textContent === RANKING_SECTION.lead,
    );
    expect(lead.className).toContain("whitespace-pre-line");
    expect(RANKING_SECTION.lead).toContain("\n");
  });
});
