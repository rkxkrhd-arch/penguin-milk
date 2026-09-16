import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 과거 날짜의 뉴스 열람 (009 US2 · S30 · FR-009·FR-011·FR-013·FR-014·FR-017 · SC-005).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`). 날짜가 요청에 실렸는지는 화면을 봐서는 알 수
 * 없다 — 호출된 경로 목록을 직접 본다. 그리고 <b>부르면 나올 응답을 날짜마다 일부러 넣어 둔다</b>:
 * 404로 실패한 조회는 조용히 빈 화면이 되어 "날짜가 안 실렸다"와 구분되지 않는다.
 *
 * <p><b>주소를 흉내내는 방식</b>: `useSearchParams`가 작은 외부 스토어를 구독하고 `router.replace`가
 * 그 스토어를 바꾼다. 그래야 `◀`를 누르면 실제 화면처럼 주소가 바뀌고 그 주소를 읽어 다시 그린다 —
 * 날짜의 소유자가 URL 하나라는 결정(S7)을 테스트도 그대로 밟는다.
 */

const nav = vi.hoisted(() => {
  let search = "";
  const listeners = new Set<() => void>();
  return {
    read: () => search,
    set(href: string) {
      const at = href.indexOf("?");
      search = at === -1 ? "" : href.slice(at + 1);
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    replaced: [] as string[],
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/news",
    useRouter: () => ({
      replace: (href: string) => {
        nav.replaced.push(href);
        nav.set(href);
      },
      push: () => {},
    }),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.read)),
  };
});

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

// 캔버스 엔진은 jsdom에서 돌 이유가 없다 — 이 테스트가 보는 것은 네트워크 호출과 문구다.
vi.mock("@/lib/globe/engine", () => ({ initGlobeEngine: () => {}, getEngine: () => null }));

import NewsPage from "@/app/news/page";
import { NOT_PREPARED_MESSAGE } from "@/components/news/DayNotReadyNotice";
import { useGlobeStore } from "@/lib/globe/store";
import { todayIsoKst } from "@/lib/newsDate";

const TODAY = todayIsoKst();
const EMPTY_DAY_TEXT = "국가를 선택해 그곳의 업종 뉴스를 확인하세요";
const EMPTY_COUNTRY_TEXT = "이 국가·업종에는 오늘 확인된 뉴스가 없습니다";

const PREPARED = { prepared: true, topicCount: 4 };
const NOT_PREPARED = { prepared: false, topicCount: null };
const ZERO = { prepared: true, topicCount: 0 };

function countries(usCount: number) {
  return [
    { code: "kr", name: "대한민국", viewOnly: false, topicCount: 0 },
    { code: "us", name: "미국", viewOnly: false, topicCount: usCount },
    { code: "cn", name: "중국", viewOnly: true, topicCount: 0 },
    { code: "jp", name: "일본", viewOnly: true, topicCount: 0 },
    { code: "de", name: "독일", viewOnly: true, topicCount: 0 },
  ];
}

/** 계약 `TopicCard`. 헤드라인은 여기에 국가·기사 수를 더한다. */
function card(id: number, title: string) {
  return {
    id,
    industry: "semiconductor",
    direction: "up",
    impact: "direct",
    title,
    fallback: false,
    summaryFirstLine: null,
    changePct: 1.2,
    sparkline: [1, 2, 3],
    keywords: [],
  };
}

/**
 * 어느 날짜의 네 응답을 한 번에 넣는다. `date`가 `null`이면 오늘 — 요청에 `date`가 없는 경로다.
 * 준비되지 않은 날은 200에 `prepared=false`고 내용이 빈다(계약 `AsOfDate` — 404가 아니다).
 */
function setDay(
  date: string | null,
  status: { prepared: boolean; topicCount: number | null },
  headline?: string,
) {
  const suffix = date === null ? "" : `date=${date}`;
  const q = (base: string) => (suffix === "" ? "" : `${base === "" ? "?" : "&"}${suffix}`);
  const day = date ?? TODAY;
  const has = status.prepared && (status.topicCount ?? 0) > 0;

  routes.map.set(`/api/news/globe${q("")}`, {
    date: day,
    dayStatus: status,
    countries: countries(has ? 1 : 0),
    industries: has ? [{ industry: "semiconductor", count: 1, countries: ["us"] }] : [],
  });
  routes.map.set(`/api/news/headlines?limit=3${q("&")}`, {
    date: day,
    dayStatus: status,
    items: has && headline
      ? [{ ...card(1, headline), country: { code: "us", name: "미국", viewOnly: false }, articleCount: 9 }]
      : [],
  });
  routes.map.set(`/api/news/overlaps${q("")}`, { date: day, dayStatus: status, items: [] });
  routes.map.set(`/api/news/topics?country=us${q("&")}`, {
    date: day,
    dayStatus: status,
    items: has && headline ? [card(1, headline)] : [],
  });
}

const COVERAGE = {
  days: [
    { date: "2020-03-13", topicCount: 4 },
    { date: "2020-03-14", topicCount: 0 },
    { date: TODAY, topicCount: 2 },
  ],
  ranges: [
    { from: "2020-02-03", to: "2020-04-26", days: 84 },
    { from: "2022-02-07", to: "2022-05-01", days: 84 },
  ],
};

function renderPage(search = "") {
  nav.set(search === "" ? "/news" : `/news?${search}`);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NewsPage />
    </QueryClientProvider>,
  );
}

const datePaths = () => routes.called.filter((p) => p.includes("date="));

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  nav.replaced.length = 0;
  useGlobeStore.getState().select(null, null);

  routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  routes.map.set("/api/wallet", { totalAssetKrw: 10_240_000, positions: [] });
  routes.map.set("/api/keywords/trending?limit=5", []);
  routes.map.set("/api/news/coverage", COVERAGE);

  setDay(null, PREPARED, "오늘의 헤드라인 기사");
  setDay("2020-03-13", PREPARED, "코로나 확산에 반도체 공급 우려");
  setDay("2020-03-12", NOT_PREPARED);
  setDay("2020-03-14", ZERO);
  setDay("2020-02-03", PREPARED, "창의 첫날 기사");
});

describe("날짜 선택기 — 기본은 오늘이다 (FR-009)", () => {
  it("★ 아무것도 조작하지 않으면 네 요청 어디에도 date가 실리지 않는다", async () => {
    renderPage();
    await screen.findByText("오늘의 헤드라인 기사");
    await waitFor(() => expect(routes.called).toContain("/api/news/overlaps"));

    expect(routes.called).toContain("/api/news/globe");
    expect(routes.called).toContain("/api/news/headlines?limit=3");
    expect(datePaths()).toEqual([]);

    // 나라를 골라도 같다 — 패널의 토픽 조회에도 날짜가 없다.
    await userEvent.click(screen.getByRole("button", { name: /미국/ }));
    await waitFor(() => expect(routes.called).toContain("/api/news/topics?country=us"));
    expect(datePaths()).toEqual([]);
  });

  it("선택기는 오늘을 가리키고 `오늘로`와 `▶`는 눌리지 않는다", async () => {
    renderPage();
    await screen.findByText("오늘의 헤드라인 기사");

    expect(screen.getByLabelText("날짜")).toHaveValue(TODAY);
    expect(screen.getByRole("button", { name: "오늘로" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /하루 뒤/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /하루 전/ })).toBeEnabled();
  });

  /** ★ 낡은 링크 하나가 네 조회를 400으로 죽이지 않는다(FR-017 — 잘못된 형식이면 오늘). */
  it("★ 잘못된 날짜는 오늘로 떨어진다 — 서버에 넘기지 않는다", async () => {
    renderPage("date=2026-02-30");
    await screen.findByText("오늘의 헤드라인 기사");

    expect(datePaths()).toEqual([]);
    expect(screen.getByLabelText("날짜")).toHaveValue(TODAY);
  });
});

describe("날짜 선택기 — 과거 날짜 (FR-011·FR-017)", () => {
  it("★ 주소의 날짜가 네 요청에 그대로 실린다 — 지구본·헤드라인·겹침·패널이 같은 날을 본다", async () => {
    renderPage("date=2020-03-13");
    expect(await screen.findByText("코로나 확산에 반도체 공급 우려")).toBeInTheDocument();

    expect(routes.called).toContain("/api/news/globe?date=2020-03-13");
    expect(routes.called).toContain("/api/news/headlines?limit=3&date=2020-03-13");
    expect(routes.called).toContain("/api/news/overlaps?date=2020-03-13");
    // 오늘 것은 하나도 부르지 않는다 — 부르면 두 날짜가 한 화면에 섞인다.
    expect(routes.called).not.toContain("/api/news/globe");

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));
    await waitFor(() =>
      expect(routes.called).toContain("/api/news/topics?country=us&date=2020-03-13"),
    );
    expect(screen.getByLabelText("날짜")).toHaveValue("2020-03-13");
  });

  it("◀는 하루 전으로, 주소는 `newsHref`가 만든 꼴로 바뀐다 (FR-010)", async () => {
    renderPage("date=2020-03-14");
    await waitFor(() => expect(routes.called).toContain("/api/news/globe?date=2020-03-14"));

    await userEvent.click(screen.getByRole("button", { name: /하루 전/ }));

    expect(nav.replaced).toEqual(["/news?date=2020-03-13"]);
    await waitFor(() => expect(routes.called).toContain("/api/news/globe?date=2020-03-13"));
    expect(await screen.findByText("코로나 확산에 반도체 공급 우려")).toBeInTheDocument();
  });

  it("★ `오늘로`는 주소에서 date를 뗀다 — 오늘 날짜를 적지 않는다 (FR-012·FR-009)", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    await userEvent.click(screen.getByRole("button", { name: "오늘로" }));

    expect(nav.replaced).toEqual(["/news"]);
    expect(await screen.findByText("오늘의 헤드라인 기사")).toBeInTheDocument();
    expect(routes.called).toContain("/api/news/globe");
  });
});

describe("날짜 선택기 — 준비되지 않은 날 (FR-013 · SC-005)", () => {
  /**
   * ★ 수용 시나리오 3. 미생성 날짜도 200으로 답이 <b>온다</b>(`prepared=false`). 답이 왔다고 직전
   * 날짜의 카드를 지우면 화면이 통째로 비고 안내 한 줄만 남는다 — 스펙이 막는 화면이 그것이다.
   */
  it("★ 안내가 서고 직전에 보던 날짜의 내용은 그대로 남는다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    await userEvent.click(screen.getByRole("button", { name: /하루 전/ }));

    // 실제로 그 날짜를 물었다 — 묻지 않고 막았다면 이 단언이 잡는다.
    await waitFor(() => expect(routes.called).toContain("/api/news/globe?date=2020-03-12"));
    expect(await screen.findByText(NOT_PREPARED_MESSAGE)).toBeInTheDocument();
    // 직전 날짜의 헤드라인이 살아 있다.
    expect(screen.getByText("코로나 확산에 반도체 공급 우려")).toBeInTheDocument();
    // 선택기는 고른 날짜를 말한다 — 내용은 직전 것이지만 어느 날을 골랐는지는 숨기지 않는다.
    expect(screen.getByLabelText("날짜")).toHaveValue("2020-03-12");
    // "볼 것이 없는 날" 안내와 함께 서지 않는다 — 준비되지 않은 날은 빈 날이 아니다.
    expect(screen.queryByText(EMPTY_DAY_TEXT)).toBeNull();
  });

  it("★ 열어 둔 패널도 직전 날짜의 카드를 지키고 빈 상태 문구를 띄우지 않는다", async () => {
    renderPage("date=2020-03-13");
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));
    const panel = await screen.findByRole("complementary", { name: /미국/ });
    await within(panel).findByText("코로나 확산에 반도체 공급 우려");

    await userEvent.click(screen.getByRole("button", { name: /하루 전/ }));

    await waitFor(() =>
      expect(routes.called).toContain("/api/news/topics?country=us&date=2020-03-12"),
    );
    expect(await within(panel).findByText(NOT_PREPARED_MESSAGE)).toBeInTheDocument();
    expect(within(panel).getByText("코로나 확산에 반도체 공급 우려")).toBeInTheDocument();
    expect(within(panel).queryByText(EMPTY_COUNTRY_TEXT)).toBeNull();
  });

  /** 주소로 곧바로 들어오면 지킬 직전 날짜가 없다 — 그래도 안내는 서고 나라 목록은 남는다(SC-005 100%). */
  it("주소로 바로 들어와도 안내가 선다", async () => {
    renderPage("date=2020-03-12");

    expect(await screen.findByText(NOT_PREPARED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /미국/ })).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_DAY_TEXT)).toBeNull();
  });

  /** ★ SC-005의 뒷절 — 0건인 날에 이 문구가 뜬 사례는 0건이어야 한다. 0건은 1차의 빈 상태 문구다. */
  it("★ 준비됐는데 0건인 날에는 이 문구가 뜨지 않는다", async () => {
    renderPage("date=2020-03-14");

    expect(await screen.findByText(EMPTY_DAY_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));
    expect(await screen.findByText(EMPTY_COUNTRY_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();
  });

  it("준비되지 않은 날로 가는 화살표는 이름에 그 사실을 붙인다 — 색만으로 알리지 않는다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    // 3월 12일은 커버리지에 없고 3월 14일은 있다.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "하루 전 · 준비되지 않은 날" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "하루 뒤" })).toBeInTheDocument();
  });
});

describe("날짜 선택기 — 언제부터 볼 수 있는가 (FR-014 · S31)", () => {
  it("★ 열람 가능 구간을 목록으로 세운다 — 창 셋이라 하나가 아니다", async () => {
    renderPage();

    const list = await screen.findByRole("list", { name: "볼 수 있는 기간" });
    const rows = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["2020.02.03 ~ 2020.04.26 (84일)", "2022.02.07 ~ 2022.05.01 (84일)"]);
  });

  it("구간을 누르면 그 창의 첫날로 간다 — 달력을 더듬지 않는다", async () => {
    renderPage();
    const chip = await screen.findByRole("button", { name: /2020\.02\.03 ~ 2020\.04\.26/ });

    await userEvent.click(chip);

    expect(nav.replaced).toEqual(["/news?date=2020-02-03"]);
    expect(await screen.findByText("창의 첫날 기사")).toBeInTheDocument();
    // 지금 보는 날짜가 든 구간이 켜진다.
    expect(screen.getByRole("button", { name: /2020\.02\.03 ~ 2020\.04\.26/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("커버리지 조회가 실패해도 선택기는 산다 (001 FR-029)", async () => {
    routes.map.delete("/api/news/coverage");
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    expect(screen.getByRole("button", { name: /하루 전/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "오늘로" })).toBeEnabled();
  });
});
