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
import { NO_NEWS_FOR_DATE_MESSAGE } from "@/components/news/TodayHeadlineCard";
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

/**
 * 선택기가 "지금 보고 있는 날"을 적는 줄. 달력이 <b>못 켜는 날</b>(미생성·0건)에 와 있을 때
 * 유일한 표시라, 날짜가 실제로 화면에 남는지는 여기서 본다.
 *
 * <p>달력을 여는 트리거이기도 하다. 이름이 `날짜 선택, 2020-03-13` <b>한 덩어리</b>인 이유는
 * 그 컴포넌트의 주석에 있다(요소를 나누면 접근 가능한 이름에서 공백이 잘려 붙는다).
 */
const shownDate = (iso: string) => screen.getByRole("button", { name: `날짜 선택, ${iso}` });

/** 달력은 이제 떠 있는 층이다 — 날짜 칸을 보려면 먼저 열어야 한다(2026-09-17 오너 요청). */
async function openCalendar(iso: string) {
  await userEvent.click(shownDate(iso));
}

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

    expect(shownDate(TODAY)).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "오늘로" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /하루 뒤/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /하루 전/ })).toBeEnabled();
  });

  /** ★ 낡은 링크 하나가 네 조회를 400으로 죽이지 않는다(FR-017 — 잘못된 형식이면 오늘). */
  it("★ 잘못된 날짜는 오늘로 떨어진다 — 서버에 넘기지 않는다", async () => {
    renderPage("date=2026-02-30");
    await screen.findByText("오늘의 헤드라인 기사");

    expect(datePaths()).toEqual([]);
    expect(shownDate(TODAY)).toBeInTheDocument();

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
    expect(shownDate("2020-03-13")).toBeInTheDocument();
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
   * ★ 수용 시나리오 3. 미생성 날짜도 200으로 답이 <b>온다</b>(`prepared=false`).
   *
   * <p><b>2026-09-17에 안내가 서는 자리가 바뀌었다</b>(오너 요청). 선택기 아래 알약이던 것을
   * 걷고 헤드라인 카드가 직접 말한다. 그래서 <b>그 카드의 직전 날짜 헤드라인은 지워진다</b> —
   * 고른 날짜의 뉴스인 것처럼 보이면 안 되기 때문이다. 나머지 카드(업종·키워드·겹침)는 스펙의
   * "직전 날짜 유지"(FR-013) 그대로 남는다.
   */
  it("★ 헤드라인 카드가 없다고 말하고, 옛 제목은 그 카드에서 사라진다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    await userEvent.click(screen.getByRole("button", { name: /하루 전/ }));

    // 실제로 그 날짜를 물었다 — 묻지 않고 막았다면 이 단언이 잡는다.
    await waitFor(() => expect(routes.called).toContain("/api/news/globe?date=2020-03-12"));
    expect(await screen.findByText(NO_NEWS_FOR_DATE_MESSAGE)).toBeInTheDocument();
    // 옛 제목을 그대로 두면 3월 12일의 뉴스로 읽힌다.
    expect(screen.queryByText("코로나 확산에 반도체 공급 우려")).toBeNull();
    // 걷어낸 문구가 되살아나면 잡는다.
    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();
    // 선택기는 고른 날짜를 말한다.
    expect(shownDate("2020-03-12")).toBeInTheDocument();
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

  /**
   * ★★ 주소로 곧바로 들어오면 지킬 직전 날짜가 없어 네 조회가 모두 빈다. 그러면 지표 열이
   * 서지 않아 <b>없다는 말을 할 자리도 사라진다</b> — 열을 세우는 조건에 `notPrepared`가 함께
   * 들어가 있는 이유이고, 그것을 빼면 이 단언이 잡는다.
   */
  it("★★ 주소로 바로 들어와도 안내가 선다", async () => {
    renderPage("date=2020-03-12");

    expect(await screen.findByText(NO_NEWS_FOR_DATE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /미국/ })).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_DAY_TEXT)).toBeNull();
  });

  /** ★ SC-005의 뒷절 — 0건인 날은 1차의 빈 상태 문구를 쓴다. 미생성과 같은 말이 되면 안 된다. */
  it("★ 준비됐는데 0건인 날에는 이 문구가 뜨지 않는다", async () => {
    renderPage("date=2020-03-14");

    expect(await screen.findByText(EMPTY_DAY_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));
    expect(await screen.findByText(EMPTY_COUNTRY_TEXT)).toBeInTheDocument();
    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();
  });

  /** ★ 걷어낸 문구가 화면 어디에도 되살아나지 않는다(2026-09-17 오너 요청). */
  it("★ 선택기 아래의 미생성 알약이 사라졌다", async () => {
    renderPage("date=2020-03-12");
    await screen.findByText(NO_NEWS_FOR_DATE_MESSAGE);

    expect(screen.queryByText(NOT_PREPARED_MESSAGE)).toBeNull();
  });

  /**
   * ★★ **한 열이 같은 날짜에 대해 두 가지 말을 하지 않는다** (2026-09-17 오너 요청).
   *
   * <p>업종과 겹침은 날짜를 받는 조회이고 훅이 직전 날짜 값을 그대로 내놓으므로
   * (`useKeepPrepared`), 그리면 헤드라인이 "없다"고 말하는 옆에서 <b>그 날짜의 집계인 척하는
   * 막대</b>가 선다. 키워드는 반대다: 날짜를 받지 않는 조회라 감추면 맞는 값을 숨기게 된다.
   */
  it("★★ 미생성 날짜에서는 날짜를 받는 집계 카드가 함께 물러난다", async () => {
    renderPage("date=2020-03-13");
    // 3월 13일에는 업종 카드가 선다 — 사라지는 것을 보려면 먼저 있어야 한다.
    expect(await screen.findByText("관심도 높은 업종")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /하루 전/ }));

    expect(await screen.findByText(NO_NEWS_FOR_DATE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText("관심도 높은 업종")).toBeNull();
  });

  /**
   * ★★ **화살표는 달력이 못 가는 곳으로 가라고 있는 것이다** (2026-09-17).
   *
   * <p>달력은 뉴스가 있는 날만 켜므로 미생성·0건인 날에는 닿지 못한다. 그 둘을 갈라 보이는 것이
   * SC-005의 요구이므로, 화살표까지 막으면 <b>그 안내를 볼 수 있는 길이 주소밖에 남지 않는다.</b>
   * 누군가 "켜지지 않은 날로 가는 화살표는 막자"고 고치면 이 테스트가 깨진다.
   */
  it("★★ 화살표는 뉴스가 없는 날로도 간다 — 막으면 미생성 안내에 닿을 수 없다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");
    // 3월 12일은 커버리지에 없고(미생성), 3월 14일은 있지만 0건이다.
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));

    expect(screen.getByRole("button", { name: "하루 전" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "하루 뒤" })).toBeEnabled();
  });
});

/**
 * 달력 (2026-09-17 오너 요청 · FR-010·FR-014 · S31).
 *
 * <p>2026-09-17까지 이 자리는 <b>`<input type="date">` + 열람 가능 구간 칩 목록</b>이었다. 브라우저
 * 달력이 날마다 색을 칠할 수 없어서 FR-010의 "눈으로 구분"을 달력 밖의 목록이 대신 지고 있었고,
 * 이제 달력이 직접 칠하므로 그 목록을 걷어냈다.
 *
 * <p><b>켜진 날의 뜻은 하나다 — 그날 뉴스가 있다.</b> 미생성과 0건을 둘 다 끄는 것이 오너 결정이고,
 * 그 둘을 갈라 보이는 일은 화살표와 주소로 도달한 뒤의 안내가 맡는다(위 describe).
 */
describe("날짜 선택기 — 달력 (2026-09-17)", () => {
  /** 달력의 날짜 칸. 이름이 `2020년 3월 13일`이라 달을 넘겨도 같은 방식으로 찾는다. */
  const dayCell = (name: string | RegExp) => screen.getByRole("button", { name });

  /**
   * ★★ **평소에는 한 줄이다** (2026-09-17 오너 요청). 달력이 흐름 안에 펼쳐져 있으면 세로로
   * 300px 가까이 차지하는데, 날짜를 바꾸는 것은 가끔 하는 일이라 그 자리를 상시로 갖지 않는다.
   */
  it("★★ 달력은 평소에 떠 있지 않다 — 열어야 날짜 칸이 생긴다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    expect(screen.queryByRole("button", { name: "2020년 3월 13일" })).toBeNull();
    expect(shownDate("2020-03-13")).toHaveAttribute("aria-expanded", "false");

    await openCalendar("2020-03-13");

    expect(shownDate("2020-03-13")).toHaveAttribute("aria-expanded", "true");
    expect(dayCell("2020년 3월 13일")).toBeInTheDocument();
  });

  it("★ 뉴스가 있는 날만 켜진다 — 미생성도 0건도 누를 수 없다", async () => {
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    await openCalendar("2020-03-13");

    // 커버리지의 셋 중 토픽이 있는 날은 3월 13일뿐이다(14일은 0건, 12일은 아예 없다).
    await waitFor(() => expect(dayCell("2020년 3월 13일")).toBeEnabled());
    expect(dayCell("2020년 3월 14일")).toBeDisabled();
    expect(dayCell("2020년 3월 12일")).toBeDisabled();
  });

  it("날을 누르면 그 날짜로 가고 달력은 닫힌다", async () => {
    renderPage("date=2020-03-14");
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    await openCalendar("2020-03-14");

    await userEvent.click(dayCell("2020년 3월 13일"));

    expect(nav.replaced).toEqual(["/news?date=2020-03-13"]);
    expect(await screen.findByText("코로나 확산에 반도체 공급 우려")).toBeInTheDocument();
    // 떠 있는 채로 두면 바뀐 화면을 보려고 한 번 더 치워야 한다.
    expect(screen.queryByRole("button", { name: "2020년 3월 13일" })).toBeNull();
  });

  it("바깥을 누르면 닫힌다", async () => {
    renderPage("date=2020-03-13");
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    await openCalendar("2020-03-13");

    await userEvent.click(document.body);

    expect(screen.queryByRole("button", { name: "2020년 3월 13일" })).toBeNull();
  });

  /**
   * ★★ **창이 2020·2022·2026에 흩어져 있다.** 달 화살표로만 오가면 2020년에서 2022년까지 24번을
   * 눌러야 하므로, 캡션이 연·월로 건너뛰는 문이 된다 — 걷어낸 구간 칩이 하던 일을 여기가 받는다.
   */
  it("★★ 캡션을 누르면 연도 → 월 → 날로 이어진다", async () => {
    renderPage("date=2020-03-13");
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    await openCalendar("2020-03-13");

    await userEvent.click(screen.getByRole("button", { name: "2020년 3월" }));
    expect(screen.getByText("연도 선택")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "2020년" }));
    await userEvent.click(screen.getByRole("button", { name: "3월" }));

    // 다시 날짜 화면이고, 고른 달이 펼쳐져 있다.
    expect(screen.getByRole("button", { name: "2020년 3월" })).toBeInTheDocument();
    expect(dayCell("2020년 3월 13일")).toBeEnabled();
  });

  it("★ 연·월 화면도 뉴스가 있는 것만 켠다", async () => {
    renderPage("date=2020-03-13");
    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    await openCalendar("2020-03-13");

    await userEvent.click(screen.getByRole("button", { name: "2020년 3월" }));

    // 커버리지에 토픽이 있는 해는 2020과 올해뿐이다. 그 사이 해는 비어 있다.
    expect(screen.getByRole("button", { name: "2020년" })).toBeEnabled();
    // 비활성인 이유를 이름에 붙인다 — 색만으로 알리지 않는다(`AGENTS.md §6`).
    expect(screen.getByRole("button", { name: "2021년, 뉴스 없음" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "2020년" }));

    expect(screen.getByRole("button", { name: "3월" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "4월, 뉴스 없음" })).toBeDisabled();
  });

  /**
   * ★ 모른다고 못 가게 두면 서버가 아는 것을 화면이 가린다. 커버리지가 실패하면 달력은
   * <b>아무 날도 막지 않고</b>, 실패 사실은 그 아래 한 줄에서만 알린다(001 FR-029).
   */
  it("★ 커버리지 조회가 실패해도 선택기는 살고 달력은 막지 않는다 (001 FR-029)", async () => {
    routes.map.delete("/api/news/coverage");
    renderPage("date=2020-03-13");
    await screen.findByText("코로나 확산에 반도체 공급 우려");

    await waitFor(() => expect(routes.called).toContain("/api/news/coverage"));
    expect(screen.getByRole("button", { name: /하루 전/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "오늘로" })).toBeEnabled();

    await openCalendar("2020-03-13");
    expect(dayCell("2020년 3월 14일")).toBeEnabled();
  });
});
