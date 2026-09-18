import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReplayWeek, ReplayWeekPrice, ReplayWeekTopic } from "@/api/replay";
import { EMPTY_FIN_METRIC, EMPTY_FIN_PRICE, SESSION, WEEK } from "./fixtures";

/**
 * 주차 화면 (009 S65 · FR-029·FR-030·FR-042 · SC-012·SC-018).
 *
 * ⚠️ **렌더 결과가 아니라 실제로 일어난 일을 단언한다**(`AGENTS.md §9`). 주차를 바꾸는 요청은
 * `POST /advance` 하나여야 하고, 그 몸통에 화면이 보고 있던 주차가 실려야 한다. 호출 목록을 직접 본다.
 */

const nav = vi.hoisted(() => ({ replaced: [] as string[], pushed: [] as string[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/replay/1",
  useRouter: () => ({
    replace: (href: string) => nav.replaced.push(href),
    push: (href: string) => nav.pushed.push(href),
  }),
}));

const routes = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  gets: [] as string[],
  posts: [] as { path: string; body: unknown }[],
  onPost: null as null | ((path: string, body: unknown) => unknown),
}));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
    retryable = false;
    details?: Record<string, unknown>;
  },
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.gets.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async (path: string, body: unknown) => {
      routes.posts.push({ path, body });
      return routes.onPost?.(path, body);
    },
  },
}));

import { WeekScreen } from "../WeekScreen";

const WEEK_PATH = "/api/replay/sessions/1/week";

/*
 * **주차 응답에는 해설 필드가 없다**(FR-049-A · S82). 계약이 바뀌어 `commentary`가 `ReplayWeek`에
 * 들어오면 이 줄이 컴파일에서 깨진다 — 런타임 단언(아래)보다 먼저 잡는 장치다.
 */
type NoCommentaryInWeek = "commentary" extends keyof ReplayWeek ? never : true;
const weekHasNoCommentary: NoCommentaryInWeek = true;

/** 서버가 실수로 해설을 실어 보내도 화면이 그리지 않아야 한다(SC-018 진행 중 노출 0건). */
const LEAKED_COMMENTARY = "이 해설은 진행 중에 보이면 안 된다";

function renderScreen(
  focus: { industry?: Parameters<typeof WeekScreen>[0]["focusIndustry"]; companyId?: number } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <WeekScreen
        sessionId={1}
        focusIndustry={focus.industry ?? null}
        focusCompanyId={focus.companyId ?? null}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.gets.length = 0;
  routes.posts.length = 0;
  routes.onPost = null;
  nav.replaced.length = 0;
  nav.pushed.length = 0;
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄왕" },
  });
  routes.map.set("/api/replay/sessions/current", SESSION);
  routes.map.set(WEEK_PATH, { ...WEEK, commentary: LEAKED_COMMENTARY });
  // 주문 창과 결과 창이 `#dialog-root`로 포털한다(`shell/DialogShell`). 없으면 아무것도 안 그려진다.
  document.body.innerHTML = '<div id="dialog-root"></div>';
});

describe("WeekScreen — 네 가지와 기준 시점 (FR-033·FR-040)", () => {
  it("네 구획과 as-of 배지·진행 표시를 그린다", async () => {
    renderScreen();

    expect(await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /② 이 주에 발생한 토픽/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /③ 최신 공시 재무/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /④ 내 포트폴리오 변화/ })).toBeInTheDocument();

    // 배지 값은 응답 그대로다 — 화면이 조합하지 않는다(S62)
    expect(screen.getByText(/3주차 · 2020-03-13 기준/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("3주차 / 12주");
    expect(screen.getByRole("img", { name: "진행 3주차 / 12주" })).toBeInTheDocument();

    // 토픽·주가·재무·포트폴리오의 내용이 실제로 있다
    expect(screen.getByText("WHO, 코로나19 팬데믹 선언")).toBeInTheDocument();
    expect(screen.getByText("-3.83%")).toBeInTheDocument();
    expect(screen.getByText("₩9,800,000")).toBeInTheDocument();
  });

  /**
   * ★ 1차가 2026-09-07에 뒤집은 규칙을 주차 화면도 따른다(`spec/screens/s5-stock-detail.md`).
   *
   * 칸을 지우던 시절에는 재무 수집 전 업종에서 **일곱 개가 전부 사라져 제목만 남은 빈 상자**가
   * 됐다. 헌법 II가 지키려는 것은 기준 없는 숫자를 보여주지 않는 것이지 지표의 존재와 설명까지
   * 감추는 것이 아니다(S15P21E103-276).
   */
  it("★ 업종 평균이 없으면 숫자만 감추고 자리와 설명은 남긴다 (헌법 II)", async () => {
    renderScreen();
    await screen.findByRole("heading", { name: /③ 최신 공시 재무/ });

    // 일곱 자리가 전부 남는다
    for (const label of ["PER", "PBR", "매출", "영익", "영익률", "부채", "현금흐름"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // `debtRatio`의 업종 평균이 null이다 — 값(0.412)이 있어도 숫자는 내린다
    expect(screen.getByText("업종 비교 불가")).toBeInTheDocument();
    expect(screen.queryByText("41%")).toBeNull();
  });

  /**
   * ★ ③은 **한 종목만** 펼친다(S15P21E103-276). 그전에는 그 주차 종목을 전부 쌓아 1주차만
   * 22장이었고, ①·②에 있는 업종 필터·`더 보기`(FR-033-B)가 여기에는 없었다.
   */
  /**
   * ★ 공시 자료가 **하나도 없는** 종목은 ① 목록 맨 아래로 간다(S15P21E103-280).
   *
   * 금융지주는 OpenDART가 재무제표를 2023년부터만 줘서 과거 구간에서 늘 빈다. 목록 중간에 섞여
   * 있으면 누를 때마다 빈 카드가 나온다. 감추지는 않는다 — 거래는 되는 종목이다.
   */
  it("★ 공시 자료가 없는 종목은 ① 목록 맨 아래로 간다 (S15P21E103-280)", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      // 가운데에 끼워 넣는다 — 처음부터 아래에 있으면 정렬을 검증하지 못한다
      prices: [WEEK.prices[0], EMPTY_FIN_PRICE, ...WEEK.prices.slice(1)],
      metrics: [...WEEK.metrics, EMPTY_FIN_METRIC],
    });
    renderScreen();
    const list = (await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ })).parentElement!;

    const order = within(list)
      .getAllByRole("button", { name: /고르기$/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(order).toEqual(["Apple 고르기", "NVIDIA 고르기", "KB금융 고르기"]);
  });

  it("★ 자료가 없는 종목을 누르면 ③이 `공시 자료 없음`을 적고 일곱 자리는 남긴다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      prices: [...WEEK.prices, EMPTY_FIN_PRICE],
      metrics: [...WEEK.metrics, EMPTY_FIN_METRIC],
    });
    renderScreen();
    const card = (await screen.findByRole("heading", { name: /③ 최신 공시 재무/ })).parentElement!;
    expect(within(card).queryByText("공시 자료 없음")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "KB금융 고르기" }));

    expect(within(card).getByText("KB금융")).toBeInTheDocument();
    // 업종 비교의 문제가 아니라 그 종목의 자료가 없는 것이다 — 다른 이유를 말하지 않는다
    expect(within(card).getByText("공시 자료 없음")).toBeInTheDocument();
    for (const label of ["PER", "PBR", "매출", "영익", "영익률", "부채", "현금흐름"]) {
      expect(within(card).getByText(label)).toBeInTheDocument();
    }
  });

  it("보유 비중이 가장 커도 자료가 없는 종목은 처음에 펼치지 않는다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      prices: [...WEEK.prices, { ...EMPTY_FIN_PRICE, held: true }],
      metrics: [...WEEK.metrics, EMPTY_FIN_METRIC],
      portfolio: {
        ...WEEK.portfolio,
        positions: [
          { ...WEEK.portfolio.positions[0], company: EMPTY_FIN_PRICE.company, weightPct: 99 },
          ...WEEK.portfolio.positions,
        ],
      },
    });
    renderScreen();
    const card = (await screen.findByRole("heading", { name: /③ 최신 공시 재무/ })).parentElement!;

    expect(within(card).queryByText("KB금융")).toBeNull();
    expect(within(card).queryByText("공시 자료 없음")).toBeNull();
  });

  /**
   * ★ **선택이 하나다**(2026-09-19 오너 요청). ①에서 고른 종목이 ③ 참고 지표와 ⑤ 거래창을
   * 함께 움직인다. 그전에는 ③을 고르는 조작과 주문 창을 여는 `매매` 버튼이 줄마다 따로 있었고,
   * 둘이 서로 다른 종목을 가리킬 수 있었다.
   */
  it("★ ①에서 종목을 누르면 ③과 ⑤가 함께 그 종목으로 바뀐다", async () => {
    renderScreen();
    await screen.findByRole("heading", { name: /③ 최신 공시 재무/ });

    // 처음에는 보유 비중 1순위(Apple)가 펼쳐진다
    const card = screen.getByRole("heading", { name: /③ 최신 공시 재무/ }).parentElement!;
    expect(within(card).getByText("Apple")).toBeInTheDocument();
    expect(within(card).queryByText("NVIDIA")).toBeNull();

    /*
     * ⑤는 종목이 바뀌면 `key`로 새로 세워진다(방향·수량을 처음부터 잡는다). 그래서 카드
     * 요소를 미리 붙잡아 두면 클릭 뒤에는 떨어져 나간 노드를 보게 된다 — 그때마다 다시 찾는다.
     */
    const orderCard = () => screen.getByRole("heading", { name: /⑤ 거래/ }).parentElement!;
    expect(within(orderCard()).getByText("Apple")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "NVIDIA 고르기" }));

    expect(within(card).getByText("NVIDIA")).toBeInTheDocument();
    expect(within(card).queryByText("Apple")).toBeNull();
    // 거래창도 같은 값을 본다 — 고른 것과 사고파는 것이 갈리면 안 된다.
    expect(within(orderCard()).getByText("NVIDIA")).toBeInTheDocument();
    expect(within(orderCard()).queryByText("Apple")).toBeNull();
  });


  /**
   * ★ 비율 지표는 서버가 **0~1 소수**로 준다. 이 화면이 1차 `MetricStrip`과 다른 함수를 쓰던
   * 동안 100을 곱하지 않아 매출 `+9%`가 `+0.09%`로 나왔고, 현금흐름 업종 평균은 양수 비율을
   * 부호 하나로 눌러 0.6이든 0.1이든 언제나 `+`였다(S15P21E103-275).
   *
   * 재무 팩트가 없어 카드가 비어 있던 동안에는 드러날 수 없던 어긋남이고, **픽스처도 그 표기에
   * 맞춰 퍼센트 값을 담고 있었다.** 그래서 값과 픽스처를 함께 고쳤다.
   */
  it("★ 비율 지표를 퍼센트로 쓰고 현금흐름 업종 평균은 분수로 쓴다 (S15P21E103-275)", async () => {
    renderScreen();
    await screen.findByRole("heading", { name: /③ 최신 공시 재무/ });

    expect(screen.getByText("+9%")).toBeInTheDocument();       // 매출 0.089 — 성장률이라 부호가 붙는다
    expect(screen.getByText("업종 +4%")).toBeInTheDocument();  // 업종 0.042
    expect(screen.getByText("업종 20%")).toBeInTheDocument();  // 영익률 0.198 — 수준 지표라 부호가 없다

    expect(screen.getByText("업종 3/5 +")).toBeInTheDocument();
    // 비율을 부호로 누르면 이 문구가 나온다. 몇 개 중 몇 개인지가 정보다(`screens.md §2-5`)
    expect(screen.queryByText("업종 +")).toBeNull();
  });

  /**
   * `replay_week_metric.as_of_on`은 그 주차의 종료일(공시일 상한)이다. `공시 2020-01-28`로
   * 쓰면 같은 주차의 카드마다 같은 날짜가 찍혀 "이 종목이 그날 공시했다"로 읽힌다.
   */
  it("카드의 날짜는 공시일이 아니라 그 주차의 기준일이다", async () => {
    renderScreen();
    await screen.findByRole("heading", { name: /③ 최신 공시 재무/ });

    expect(screen.getByText("기준 2020-01-28")).toBeInTheDocument();
    expect(screen.queryByText("공시 2020-01-28")).toBeNull();
  });

  it("★ 주차 응답에 해설이 실려 와도 화면에 나오지 않는다 (FR-049-A · SC-018)", async () => {
    expect(weekHasNoCommentary).toBe(true);
    renderScreen();
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    expect(screen.queryByText(LEAKED_COMMENTARY)).toBeNull();
    expect(document.body.textContent).not.toContain(LEAKED_COMMENTARY);
  });
});

describe("WeekScreen — 되돌릴 수 없다 (FR-029 · FR-042 · SC-012)", () => {
  it("★ 화면 어디에도 이전 주로 가는 조작이 없다", async () => {
    renderScreen();
    await screen.findByRole("button", { name: "다음 주로" });

    const controls = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")];
    const rewinding = controls.filter((el) =>
      /이전 주|이전|되돌|뒤로/.test(el.getAttribute("aria-label") ?? el.textContent ?? ""),
    );
    expect(rewinding).toHaveLength(0);
  });

  it("★ `다음 주로`는 화면이 보던 주차를 실어 POST /advance 하나만 보내고, 응답으로 다음 주가 그려진다", async () => {
    const SESSION4 = { ...SESSION, currentWeek: 4, weekEndOn: "2020-03-20" };
    const WEEK4 = { ...WEEK, session: SESSION4, asOf: { weekNo: 4, totalWeeks: 12, weekEndOn: "2020-03-20" } };
    routes.onPost = (path) => {
      if (path === "/api/replay/sessions/1/advance") {
        routes.map.set(WEEK_PATH, WEEK4);
        return SESSION4;
      }
      return undefined;
    };
    renderScreen();

    await userEvent.click(await screen.findByRole("button", { name: "다음 주로" }));

    await waitFor(() =>
      expect(routes.posts).toEqual([{ path: "/api/replay/sessions/1/advance", body: { currentWeek: 3 } }]),
    );
    expect(await screen.findByText(/4주차 · 2020-03-20 기준/)).toBeInTheDocument();
    // 주차를 바꾼 쓰기는 이 하나뿐이다 — 되돌리는 요청도, 다른 주차를 고르는 GET도 없다
    expect(routes.posts.map((p) => p.path)).toEqual(["/api/replay/sessions/1/advance"]);
    expect(routes.gets.filter((p) => p.startsWith("/api/replay/sessions/1/week"))).toEqual([WEEK_PATH, WEEK_PATH]);
  });

  it("`남은 기간 건너뛰고 결과 보기`는 finish(skip)를 보내고 채점표로 간다 (FR-032)", async () => {
    routes.onPost = () => ({ ...SESSION, status: "ended", endedAt: "2026-09-16T02:00:00Z" });
    renderScreen();

    await userEvent.click(await screen.findByRole("button", { name: "남은 기간 건너뛰고 결과 보기" }));

    await waitFor(() =>
      expect(routes.posts).toEqual([{ path: "/api/replay/sessions/1/finish", body: { reason: "skip" } }]),
    );
    await waitFor(() => expect(nav.replaced).toEqual(["/replay/runs/run-1"]));
  });

  it("`종료`는 finish(quit)를 보내고 뉴스로 돌아간다 (FR-025)", async () => {
    routes.onPost = () => ({ ...SESSION, status: "ended", endedAt: "2026-09-16T02:00:00Z" });
    renderScreen();

    await userEvent.click(await screen.findByRole("button", { name: "종료" }));

    await waitFor(() =>
      expect(routes.posts).toEqual([{ path: "/api/replay/sessions/1/finish", body: { reason: "quit" } }]),
    );
    await waitFor(() => expect(nav.replaced).toEqual(["/news"]));
  });
});

describe("WeekScreen — 매매 (FR-030·FR-037·FR-047)", () => {
  /**
   * 거래일이 없는 주차에는 조작 대신 사유가 선다(FR-030).
   *
   * <p><b>사유가 서는 자리가 ⑤ 거래창으로 옮겨졌다</b>(2026-09-19). 그전에는 ① 목록 위였는데,
   * 매매를 못 한다는 말이 서야 하는 자리는 매매하는 자리다.
   */
  it("거래일이 없는 주차에는 ⑤에 조작 대신 이유가 선다", async () => {
    routes.map.set(WEEK_PATH, { ...WEEK, tradable: false });
    renderScreen();
    const order = (await screen.findByRole("heading", { name: /⑤ 거래/ })).parentElement!;

    expect(within(order).getByText("이 주에는 거래일이 없어 매매할 수 없습니다")).toBeInTheDocument();
    expect(within(order).queryByRole("button", { name: "매수하기" })).toBeNull();
  });

  /** 주문 패널을 응답에 넣어 둔다 — ⑤가 이 값으로 그린다. */
  function setOrderPanel() {
    routes.map.set("/api/replay/sessions/1/order-panel?companyId=10", {
      asOf: WEEK.asOf,
      tradable: true,
      company: WEEK.prices[0].company,
      closeLocal: 277.97,
      fx: { rate: 1219.3, asOf: "2020-03-13T00:00:00Z", stale: false },
      cashKrw: 6_500_000,
      holdingQty: 10,
      maxBuyQty: 19,
    });
  }

  it("★ ⑤ 거래창은 세션 주문 패널만 읽고 실시간 경로는 부르지 않는다 (FR-037 · SC-011)", async () => {
    setOrderPanel();
    renderScreen();

    // 누를 것이 없다 — 처음 고른 종목의 거래창이 이미 서 있다.
    await screen.findByRole("heading", { name: /⑤ 거래/ });

    expect(await screen.findByText("₩1,219.30")).toBeInTheDocument();
    expect(routes.gets).toContain("/api/replay/sessions/1/order-panel?companyId=10");
    expect(routes.gets.some((p) => p.startsWith("/api/companies") || p.startsWith("/api/quotes") || p.startsWith("/api/fx"))).toBe(
      false,
    );
  });

  /**
   * ★★ **거래창은 떠 있는 층이 아니라 세 번째 열의 한 칸이다** (2026-09-19 오너 요청).
   *
   * <p>2026-09-17에는 반대였다. 그때 떠 있는 창으로 올린 이유는 <i>"`매매`를 누른 자리와 상자가
   * 선 자리가 멀어 눌러 놓고 찾아 내려가야 한다"</i>였는데, 상자가 <b>언제나 같은 자리에
   * 보이면</b> 누를 것이 없으므로 그 거리도 없다.
   *
   * <p>이 시험이 지키는 것은 <b>열지 않아도 이미 있다</b>는 것이다. 다이얼로그로 되돌리면
   * 처음 화면에 조작이 없으므로 여기서 깨진다.
   */
  it("★★ 거래창은 다이얼로그가 아니고 열지 않아도 이미 서 있다", async () => {
    setOrderPanel();
    renderScreen();
    const order = (await screen.findByRole("heading", { name: /⑤ 거래/ })).parentElement!;

    expect(await within(order).findByRole("button", { name: "매수하기" })).toBeEnabled();
    expect(screen.queryByRole("dialog")).toBeNull();
    // 서 있기만 한 것이라 주문이 나가지 않는다.
    expect(routes.posts.some((p) => p.path.includes("/orders"))).toBe(false);
  });

  /**
   * ★★ **확인 창 없이 그 자리에서 체결한다** (2026-09-17 오너 요청).
   *
   * <p>1차 주문이 확인 단계를 두는 이유는 체결가가 5초마다 움직이기 때문인데, 세션의 체결가는 그
   * 주차 종가 하나로 고정이라 값이 달라질 수 없는 것을 한 번 더 묻는 단계가 된다.
   *
   * <p><b>견적은 여전히 부른다</b> — 확정에 실을 멱등 키가 거기서 나온다. 두 요청이 순서대로
   * 나가는 것까지 본다: 견적을 건너뛰면 `clientOrderId` 없이 확정이 나간다.
   */
  it("★★ 매수를 누르면 확인 창 없이 견적→확정이 나가고 결과가 뜬다", async () => {
    setOrderPanel();
    routes.onPost = (path) => {
      if (path === "/api/replay/sessions/1/orders/preview") {
        return { side: "buy", qty: 1, clientOrderId: "cid-1", companyId: 10 };
      }
      if (path === "/api/replay/sessions/1/orders") {
        // `saw`까지 넣는다 — 결과 창이 확인 4항목을 그린다(`TradeResultDialog`).
        return {
          orderId: 77,
          side: "buy",
          qty: 1,
          company: WEEK.prices[0].company,
          filledAt: "2020-03-13T20:00:00Z",
          saw: { news: true, chart: false, volume: false, fin: false },
        };
      }
      return undefined;
    };
    renderScreen();
    // 토글도 `매수`라 이름이 겹치면 안 된다 — 체결 버튼은 동사가 붙어 있다(`ReplayOrderBox`).
    await userEvent.click(await screen.findByRole("button", { name: "매수하기" }));

    // 확인 다이얼로그를 거치지 않는다 — 거치면 이 두 요청 사이에 사람이 한 번 눌러야 한다.
    await waitFor(() =>
      expect(routes.posts.map((p) => p.path)).toEqual([
        "/api/replay/sessions/1/orders/preview",
        "/api/replay/sessions/1/orders",
      ]),
    );
    // 견적이 준 멱등 키를 그대로 실어 보낸다.
    expect(routes.posts[1].body).toMatchObject({ clientOrderId: "cid-1", qty: 1, side: "buy" });
    // 체결되면 결과 창이 뜬다. 거래창은 닫히지 않고 그대로 서 있다 — 닫을 것이 아니다.
    expect(await screen.findByRole("dialog", { name: /체결/ })).toBeInTheDocument();
  });

  /**
   * ★ 확인 4항목의 `재무`는 1차와 같은 기준이다 — **지표 설명(ⓘ)을 하나라도 열었는가**
   * (`stock/MetricStrip`의 `sawFin`). 카드가 보이는 것만으로 참이 되면 스펙보다 느슨해지고,
   * 종목을 골랐다는 것만으로 참이 되면 첫 진입에 자동으로 고른 종목까지 세게 된다.
   *
   * <p>이 화면에 ③이 비어 있던 동안 `fin`은 `false`로 박혀 있었다(S15P21E103-276).
   */
  it("★ 지표 설명을 열어야 주문의 `재무` 확인이 참이 된다 (FR-046)", async () => {
    setOrderPanel();
    routes.onPost = (path) => {
      if (path === "/api/replay/sessions/1/orders/preview") {
        return { side: "buy", qty: 1, clientOrderId: "cid-1", companyId: 10 };
      }
      return {
        orderId: 77,
        side: "buy",
        qty: 1,
        company: WEEK.prices[0].company,
        filledAt: "2020-03-13T20:00:00Z",
        saw: { news: true, chart: false, volume: false, fin: true },
      };
    };
    renderScreen();
    await screen.findByRole("heading", { name: /③ 최신 공시 재무/ });

    // PER 설명을 연다 — 이 한 번이 `fin`을 켠다
    await userEvent.click(screen.getByRole("button", { name: "PER 설명" }));

    await userEvent.click(await screen.findByRole("button", { name: "매수하기" }));

    await waitFor(() => expect(routes.posts).toHaveLength(2));
    expect(routes.posts[1].body).toMatchObject({ saw: { fin: true } });
  });

  /** ★ 토글과 체결 버튼의 이름이 겹치면 보조 기술로 구분할 방법이 없다(`AGENTS.md §6`). */
  it("★ 방향 토글과 체결 버튼의 이름이 겹치지 않는다", async () => {
    setOrderPanel();
    renderScreen();
    const order = (await screen.findByRole("heading", { name: /⑤ 거래/ })).parentElement!;

    expect(await within(order).findByRole("button", { name: "매수" })).toHaveAttribute("aria-pressed");
    expect(within(order).getByRole("button", { name: "매수하기" })).toBeEnabled();
  });

  it("토픽을 열면 그 주차의 열람을 남긴다 (FR-047)", async () => {
    renderScreen();

    await userEvent.click(await screen.findByRole("link", { name: /WHO, 코로나19 팬데믹 선언/ }));

    await waitFor(() =>
      expect(routes.posts).toEqual([{ path: "/api/replay/sessions/1/views", body: { topicId: 501 } }]),
    );
  });
});

/** 업종이 하나뿐인 기본 픽스처(`WEEK`)로는 필터 칩이 뜨지 않는다 — 아래는 그걸 늘린다. */
function topicOf(id: number, industry: ReplayWeekTopic["industry"]): ReplayWeekTopic {
  return {
    id,
    occurredOn: "2020-03-11",
    country: { code: "us", name: "미국", viewOnly: false },
    industry,
    direction: "down",
    impact: "direct",
    title: `토픽 ${id}`,
    fallback: false,
    articleCount: 1,
    viewed: false,
  };
}

function priceOf(id: number, industry: ReplayWeekPrice["company"]["industry"]): ReplayWeekPrice {
  return {
    company: { id, market: "US", code: `C${id}`, name: `종목${id}`, industry, currency: "USD" },
    tradeDate: "2020-03-13",
    closeLocal: 100,
    prevCloseLocal: 100,
    changePct: 0,
    held: false,
  };
}

describe("WeekScreen — 업종 필터 (S15P21E103-268 후속)", () => {
  it("② 토픽이 여러 업종에 걸치면 필터 칩이 뜨고, 고르면 그 업종만 남는다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      topics: [topicOf(1, "semiconductor"), topicOf(2, "auto"), topicOf(3, "finance")],
    });
    renderScreen();
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    expect(screen.getByText("토픽 1")).toBeInTheDocument();
    expect(screen.getByText("토픽 2")).toBeInTheDocument();
    expect(screen.getByText("토픽 3")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "자동차" }));

    expect(screen.queryByText("토픽 1")).toBeNull();
    expect(screen.getByText("토픽 2")).toBeInTheDocument();
    expect(screen.queryByText("토픽 3")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "전체" }));
    expect(screen.getByText("토픽 1")).toBeInTheDocument();
  });

  /*
   * ★ **① 카드 안에서 본다.** 고른 종목의 이름은 ③ 참고 지표와 ⑤ 거래창 머리에도 나오므로
   * (2026-09-19) 화면 전체에서 이름을 찾으면 걸러졌는지를 판정할 수 없다.
   */
  it("① 주가 목록도 같은 방식으로 업종 필터가 걸린다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      prices: [priceOf(1, "semiconductor"), priceOf(2, "oil")],
    });
    renderScreen();
    const list = (await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ })).parentElement!;

    expect(within(list).getByText("종목1")).toBeInTheDocument();
    expect(within(list).getByText("종목2")).toBeInTheDocument();

    await userEvent.click(within(list).getByRole("button", { name: "석유" }));

    expect(within(list).queryByText("종목1")).toBeNull();
    expect(within(list).getByText("종목2")).toBeInTheDocument();
  });

  /*
   * ★ **자르지 않는다**(2026-09-19 오너 요청). `더 보기`로 열 건씩 늘리던 것과, 창 높이로 처음
   * 건수를 정하던 장치를 함께 걷어냈다. 두 목록이 이제 자기 카드 안에서 스크롤하므로 몇 건을
   * 펼지 고르는 일 자체가 없다.
   *
   * <p>스크롤이 실제로 생기는지는 여기서 잴 수 없다(jsdom에 배치가 없다). 이 시험이 지키는 것은
   * **그 주 전체가 DOM에 있다**는 것이다 — 자르는 장치가 돌아오면 여기서 깨진다.
   */
  it("② 토픽이 많아도 자르지 않고 그 주 전체를 그린다", async () => {
    const topics = Array.from({ length: 30 }, (_, i) => topicOf(i + 1, "semiconductor"));
    routes.map.set(WEEK_PATH, { ...WEEK, topics });
    renderScreen();
    const card = (await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ })).parentElement!;

    expect(within(card).queryAllByText(/^토픽 \d+$/)).toHaveLength(topics.length);
    expect(within(card).queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("업종이 하나뿐이면 필터 칩을 그리지 않는다(거를 게 없다)", async () => {
    renderScreen();
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    expect(screen.queryByRole("button", { name: "전체" })).toBeNull();
  });
});

/**
 * 세션 안에서 연 토픽의 칩이 돌아오는 자리(009 FR-051·FR-052 · S15P21E103-282).
 *
 * <p>그 칩들이 예전에는 현 시점 종목 화면으로 나갔다 — ~3주차 · 2020-06-20 기준~ 배지를 보다가
 * 2026년 시세를 보게 되는 것이 고치려는 증상이다. <b>새 화면을 만들지 않았다</b>: 갈 곳은
 * 이미 이 화면 안에 있었고 주소가 그 자리를 지목한다.
 */
describe("WeekScreen — 세션 링크가 돌아오는 자리 (FR-051·FR-052)", () => {
  it("업종을 주면 ①과 ②가 그 업종으로 걸린 채 열린다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      topics: [topicOf(1, "semiconductor"), topicOf(2, "auto")],
      prices: [priceOf(1, "semiconductor"), priceOf(2, "auto")],
    });
    renderScreen({ industry: "auto" });
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    expect(screen.queryByText("토픽 1")).toBeNull();
    expect(screen.getByText("토픽 2")).toBeInTheDocument();
    // 고른 종목의 이름은 ③·⑤ 머리에도 나오므로 ① 카드 안에서 본다(2026-09-19)
    const list = screen.getByRole("heading", { name: /① 이 주의 주가 변화/ }).parentElement!;
    expect(within(list).queryByText("종목1")).toBeNull();
    expect(within(list).getByText("종목2")).toBeInTheDocument();
  });

  /** 진입값일 뿐이다 — 사용자가 칩을 누르면 그때부터 화면이 이긴다. */
  it("걸린 업종을 사용자가 풀 수 있다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      topics: [topicOf(1, "semiconductor"), topicOf(2, "auto")],
      prices: [priceOf(1, "semiconductor"), priceOf(2, "auto")],
    });
    renderScreen({ industry: "auto" });
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    const topicCard = screen.getByRole("heading", { name: /② 이 주에 발생한 토픽/ }).parentElement!;
    await userEvent.click(within(topicCard).getAllByRole("button", { name: "전체" })[0]);

    expect(screen.getByText("토픽 1")).toBeInTheDocument();
  });

  it("종목을 주면 ①의 그 줄이 골라진 채 열린다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      prices: [priceOf(1, "semiconductor"), priceOf(2, "semiconductor")],
      metrics: [{ ...WEEK.metrics[0], company: priceOf(2, "semiconductor").company }],
    });
    renderScreen({ companyId: 2 });
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    expect(screen.getByRole("button", { name: "종목2 고르기" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  /**
   * ★ <b>지목한 줄이 보이는 자리에 와야 한다.</b> 안 그러면 링크를 눌렀는데 아무 일도 일어나지
   * 않은 것처럼 보인다.
   *
   * <p><b>방식이 2026-09-19에 바뀌었다.</b> 그전에는 `더 보기`로 그 줄까지 <i>펼쳤는데</i>,
   * 목록이 카드 안에서 스크롤하게 되면서 펼칠 것이 없어졌다 — 그 주 전체가 이미 목록에 있고
   * 보이는 자리에 없을 뿐이다. 그래서 같은 목적을 <b>스크롤</b>로 이룬다.
   *
   * <p>jsdom에는 배치가 없어 "보이는가"를 잴 수 없다. 대신 <b>그 줄에 스크롤을 요청했는가</b>를
   * 본다 — 실제로 일어난 일을 단언하는 자리다(`AGENTS.md §9`).
   */
  it("지목한 종목을 보이는 자리로 스크롤한다", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    const prices = Array.from({ length: 30 }, (_, i) => priceOf(i + 1, "semiconductor"));
    routes.map.set(WEEK_PATH, { ...WEEK, prices, metrics: [] });

    renderScreen({ companyId: 28 });
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    // 그 줄이 목록에 있고(자르지 않는다), 그 줄에 스크롤을 요청했다
    expect(screen.getByRole("button", { name: "종목28 고르기" })).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalled();
    const target = scrollIntoView.mock.instances[0] as HTMLElement;
    expect(target.textContent).toContain("종목28");
  });

  it("지목한 종목이 없으면 아무 줄도 스크롤하지 않는다", async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
    routes.map.set(WEEK_PATH, { ...WEEK, prices: [priceOf(1, "semiconductor")], metrics: [] });

    renderScreen();
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ <b>없는 종목이 오면 그 사실을 말한다.</b> 계약상 일어나지 않아야 하지만 주소는 사람이
   * 고칠 수 있다. 아무 반응이 없으면 사용자는 링크가 고장 난 것으로 읽는다.
   */
  it("지목한 종목이 목록에 없으면 그 사실을 알린다", async () => {
    routes.map.set(WEEK_PATH, { ...WEEK, prices: [priceOf(1, "semiconductor")], metrics: [] });
    renderScreen({ companyId: 999 });
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    expect(screen.getByTestId("focus-company-missing")).toBeInTheDocument();
    // 목록 자체는 그대로다 — 한 종목을 못 찾았다고 그 주의 주가를 통째로 가리지 않는다
    const list = screen.getByRole("heading", { name: /① 이 주의 주가 변화/ }).parentElement!;
    expect(within(list).getByText("종목1")).toBeInTheDocument();
  });

  it("주소에 아무것도 없으면 지금 그대로다", async () => {
    routes.map.set(WEEK_PATH, {
      ...WEEK,
      topics: [topicOf(1, "semiconductor"), topicOf(2, "auto")],
      prices: [priceOf(1, "semiconductor"), priceOf(2, "auto")],
    });
    renderScreen();
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    expect(screen.getByText("토픽 1")).toBeInTheDocument();
    expect(screen.getByText("토픽 2")).toBeInTheDocument();
    expect(screen.queryByTestId("focus-company-missing")).toBeNull();
  });
});
