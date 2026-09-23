import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** 라우트가 읽는 쿼리를 테스트가 갈아 끼운다 — 링크 이동을 흉내 내는 가장 얇은 방법이다. */
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  /*
   * 진짜 `ApiError`와 같은 모양이다 — `constructor(status, body)`이고 `status`를 들고 있다.
   * 인자를 버리는 목이면 `status`가 `undefined`라 화면이 404·503을 가르지 못하고, 그런데도
   * 스켈레톤에 나가는 길이 있어서 **테스트가 엉뚱한 이유로 통과한다**(실제로 그랬다).
   */
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, body?: { message?: string }) {
      super(body?.message ?? `HTTP ${status}`);
      this.name = "ApiError";
      this.status = status;
    }
  },
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      const hit = routes.map.get(path);
      /*
       * 응답 대신 에러를 넣어 둘 수 있다 — 화면이 404와 503을 다르게 그리는데(T060),
       * 그 갈래를 재려면 `status`가 붙은 `ApiError`가 와야 한다. 경로를 비워 두는 것으로는
       * 안 된다: 그때 던지는 것은 평범한 `Error`라 화면이 조회 중 갈래에 머문다.
       */
      if (hit instanceof Error) throw hit;
      return hit;
    },
  },
}));

import { ApiError } from "@/api/client";
import type { TopicReport } from "@/api/news";
import TopicReportPage from "@/app/topics/[topicId]/page";
import { SUMMARY_PENDING_LABEL, SUMMARY_PENDING_MESSAGE } from "@/components/shell/SummaryPending";

function report(over: Partial<TopicReport> = {}): TopicReport {
  return {
    id: 7,
    date: "2026-09-09",
    country: { code: "kr", name: "대한민국", viewOnly: false },
    industry: "auto",
    direction: "mixed",
    impact: "direct",
    title: "기아 3분기 실적, 시장 기대치 상회",
    fallback: false,
    summary: "영업이익이 컨센서스를 웃돌았다.",
    keywords: [{ id: 1, term: "기아" }],
    articleGroups: [],
    companies: [],
    ...over,
  };
}

/**
 * 앱 라우터가 넘기는 `params`는 Promise고 페이지가 `use(params)`로 읽는다. 테스트에서
 * 날것의 `Promise.resolve()`를 넘기면 jsdom에서 서스펜드가 풀리지 않아 폴백만 남는다(실측 —
 * `findBy*`가 `act`로 감싸 기다려도 같았다). React가 `status: "fulfilled"` + `value`가 붙은
 * thenable은 **서스펜드 없이 동기로 읽으므로** 그 모양으로 만들어 넘긴다.
 *
 * ⚠️ 이것은 React 내부 규약(tracked thenable)에 기대는 우회다(코드리뷰 2026-09-09). 이 파일이
 * 검증하는 것은 **`fallback`에 따른 표시 분기**뿐이고, `params`의 서스펜드·해제 동작은
 * 검증하지 않는다. React가 규약을 바꾸면 제품 코드와 무관하게 이 헬퍼가 깨진다 — 그때는 이
 * 헬퍼 하나만 고친다.
 */
function settledParams(topicId: string) {
  const value = { topicId };
  return Object.assign(Promise.resolve(value), { status: "fulfilled" as const, value });
}

function renderPage() {
  // 쿼리 캐시는 테스트마다 새로 만든다 — 공유하면 앞 테스트의 응답이 샌다(AGENTS.md §9)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <TopicReportPage params={settledParams("7")} />
      </Suspense>
    </QueryClientProvider>,
  );
}

/**
 * S15P21E103-184 — 관측된 토픽(`타이거즈 · 대구 · 라이온즈`, 요약 없음)이 고장처럼 보였다.
 *
 * T059는 폴백이면 요약 자리를 통째로 비웠다. 그 결과 단어 나열 제목과 빈 자리가 함께 남아
 * 이슈를 등록한 사람도 파이프라인 결함으로 오해했다. 이제 상태를 말한다.
 */
describe("토픽 레포트 — 요약 준비 중", () => {
  beforeEach(() => {
    routes.map.clear();
    routes.called.length = 0;
    nav.params = new URLSearchParams();
  });

  it("폴백이면 배지와 한 문장을 그린다 — 제목은 키워드 나열 그대로", async () => {
    routes.map.set(
      "/api/topics/7",
      report({ title: "타이거즈 · 대구 · 라이온즈", fallback: true, summary: null }),
    );
    renderPage();

    expect(await screen.findByRole("heading", { level: 1, name: "타이거즈 · 대구 · 라이온즈" }))
      .toBeInTheDocument();
    expect(screen.getByText(SUMMARY_PENDING_LABEL)).toBeInTheDocument();
    expect(screen.getByText(SUMMARY_PENDING_MESSAGE)).toBeInTheDocument();
  });

  it("정식 제목이면 요약을 그리고 준비 중 표시는 없다", async () => {
    routes.map.set("/api/topics/7", report());
    renderPage();

    expect(await screen.findByText("영업이익이 컨센서스를 웃돌았다.")).toBeInTheDocument();
    expect(screen.queryByText(SUMMARY_PENDING_LABEL)).toBeNull();
    expect(screen.queryByText(SUMMARY_PENDING_MESSAGE)).toBeNull();
  });
});

/** 진행 중인 회차. ‹weekEndOn‹이 칩이 쓸 기준 시점이다(FR-035). */
const SESSION = {
  id: 3,
  presetId: 1,
  runId: "run-3",
  totalWeeks: 4,
  currentWeek: 3,
  weekEndOn: "2020-06-20",
  status: "active" as const,
  startedAt: "2026-09-18T00:00:00Z",
  endedAt: null,
};

const IMPACTED: TopicReport["companies"][number] = {
  company: {
    id: 42,
    market: "US" as const,
    code: "AMD",
    name: "AMD",
    industry: "semiconductor",
    currency: "USD" as const,
  },
  representative: false,
  changePct: 1.2,
};

/**
 * 세션 안에서 연 토픽의 칩 셋(009 FR-050~053 · S15P21E103-282).
 *
 * <p>증상은 셋이었지만 원인은 하나다 — ‹routes.ts‹가 현 시점 화면만 만들고 리플레이에서
 * 들어왔는지 알지 못했다. 그래서 ‹3주차 · 2020-06-20 기준‹ 배지를 보다가 업종 칩을 누르면
 * 2026년 시세가, 키워드 칩을 누르면 전 기간 검색 결과가 나왔다.
 */
describe("토픽 레포트 — 세션 안에서 연 링크 (FR-050~053)", () => {
  beforeEach(() => {
    routes.map.clear();
    routes.called.length = 0;
    nav.params = new URLSearchParams();
  });

  function inSession(sessionId = "3") {
    nav.params = new URLSearchParams({ replay: sessionId });
    routes.map.set("/api/replay/sessions/current", SESSION);
    routes.map.set("/api/topics/7", report({ companies: [IMPACTED] }));
  }

  /** 세 칩이 <b>한꺼번에</b> 세션 안으로 향한다 — 하나라도 새면 그 문으로 나간다. */
  it("세션 안에서 열면 칩 셋이 모두 세션 안을 가리킨다", async () => {
    inSession();
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByRole("link", { name: "자동차" })).toHaveAttribute(
      "href",
      "/replay/3?industry=auto",
    );
    expect(screen.getByRole("link", { name: "기아" })).toHaveAttribute(
      "href",
      "/search?q=%EA%B8%B0%EC%95%84&period=1m&asOf=2020-06-20",
    );
    expect(screen.getByRole("link", { name: /AMD/ })).toHaveAttribute(
      "href",
      "/replay/3?company=42",
    );
  });

  /** ★ 나가는 링크가 하나도 없어야 한다(SC-019). 칩이 새로 생겨도 이 검사에 걸린다. */
  it("세션 안에서 연 화면에 세션 밖으로 나가는 주소가 없다", async () => {
    inSession();
    const { container } = renderPage();
    await screen.findByRole("heading", { level: 1 });

    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");

    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => href.startsWith("/stocks"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/search") && !href.includes("asOf="))).toEqual([]);
    // 나가는 길도 이 검사에 든다. 여기 `/news`가 들어오면 세션이 그 문으로 샌다.
    expect(hrefs.filter((href) => href.startsWith("/news"))).toEqual([]);
  });

  /** 쿼리가 없으면 지금 그대로다(FR-050) — 세션 밖 뉴스 화면이 달라지지 않는다. */
  it("쿼리가 없으면 지금처럼 현 시점 화면으로 간다", async () => {
    routes.map.set("/api/topics/7", report({ companies: [IMPACTED] }));
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByRole("link", { name: "자동차" })).toHaveAttribute(
      "href",
      "/stocks?industry=auto",
    );
    expect(screen.getByRole("link", { name: "기아" })).toHaveAttribute("href", "/search?q=%EA%B8%B0%EC%95%84");
    expect(screen.getByRole("link", { name: /AMD/ })).toHaveAttribute("href", "/stocks?company=42");
    expect(routes.called).not.toContain("/api/replay/sessions/current");
  });

  /**
   * ⚠️ <b>주소는 사용자가 고칠 수 있다.</b> 남의 세션 번호를 손으로 넣어도 그 세션의 주차를
   * 가리키는 링크가 만들어지면 안 된다. 서버가 아는 "지금 내 세션"과 대조해 가른다.
   */
  it("내 세션이 아닌 번호를 넣으면 세션 밖으로 친다", async () => {
    nav.params = new URLSearchParams({ replay: "999" });
    routes.map.set("/api/replay/sessions/current", SESSION);
    routes.map.set("/api/topics/7", report({ companies: [IMPACTED] }));
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "자동차" })).toHaveAttribute(
        "href",
        "/stocks?industry=auto",
      ));
  });

  /** 끝난 회차도 마찬가지다 — 세션은 들어갔다 나오는 기능이고 나온 뒤에는 현 시점이 맞다. */
  it("끝난 회차면 세션 밖으로 친다", async () => {
    nav.params = new URLSearchParams({ replay: "3" });
    routes.map.set("/api/replay/sessions/current", { ...SESSION, status: "ended" });
    routes.map.set("/api/topics/7", report({ companies: [IMPACTED] }));
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    await waitFor(() =>
      expect(screen.getByRole("link", { name: /AMD/ })).toHaveAttribute("href", "/stocks?company=42"));
  });
});
/**
 * 나가는 길 — 이 화면에는 들어오는 문이 여럿이다(FR-017). `ui/BackLink`가 **눌렀을 때**
 * 무슨 일이 일어나는지를 이미 잠그므로, 여기서 재는 것은 <b>그 링크가 네 갈래 전부에
 * 붙어 있는가</b>와 <b>돌아갈 자리가 없을 때 어디로 떨어지는가</b> 둘이다.
 */
describe("토픽 레포트 — 나가는 길", () => {
  beforeEach(() => {
    routes.map.clear();
    routes.called.length = 0;
    nav.params = new URLSearchParams();
  });

  /**
   * ⚠️ **평범한 `Error`로는 안 된다.** 화면이 `error instanceof ApiError`로 거르므로 그냥
   * `Error`를 던지면 실패 갈래에 닿지도 못하고 조회 중에 머문다. 그 상태로도 스켈레톤에
   * `뒤로가기`가 있어서 **테스트가 엉뚱한 이유로 통과한다** — 처음 이 파일이 그랬다.
   */
  function apiError(status: number): Error {
    return new ApiError(status, { code: "NOT_FOUND" });
  }

  it("레포트가 그려진 화면에 뒤로가기가 있다", async () => {
    routes.map.set("/api/topics/7", report());
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByRole("link", { name: "뒤로가기" })).toHaveAttribute("href", "/news");
  });

  /**
   * ★ 조회 중·실패·404에도 붙는다. 나갈 길이 가장 필요한 순간이 그때다 — 레포트가 그려진
   * 뒤에만 붙이면 없는 토픽을 연 사람에게는 나갈 길이 없다.
   */
  it("★ 조회 중에도 뒤로가기가 있다", () => {
    routes.map.set("/api/topics/7", report());
    renderPage();

    // 응답을 기다리지 않는다 — 스켈레톤이 서 있는 그 순간을 본다.
    expect(screen.getByRole("link", { name: "뒤로가기" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("★ 없는 토픽(404)에도 뒤로가기가 있다", async () => {
    routes.map.set("/api/topics/7", apiError(404));
    renderPage();

    expect(await screen.findByText("이 토픽을 찾을 수 없습니다")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "뒤로가기" })).toHaveAttribute("href", "/news");
  });

  it("★ 조회 실패(503)에도 뒤로가기가 있다", async () => {
    routes.map.set("/api/topics/7", apiError(503));
    renderPage();

    // 다시 시도 카드가 선 것을 먼저 확인한다 — 조회 중 갈래에도 `뒤로`가 있어서,
    // 이걸 빼면 실패 화면에 닿지 못해도 테스트가 통과한다.
    expect(await screen.findByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "뒤로가기" })).toHaveAttribute("href", "/news");
  });

  /**
   * ★ 세션 안에서는 그 회차로 떨어진다(FR-050). `/news`로 보내면 `3주차 · 2020-06-20 기준`을
   * 보던 사람이 현 시점 화면에 서게 된다 — 칩 셋이 이미 막아 둔 것과 같은 새는 자리다.
   */
  it("★ 세션 안에서 열면 뒤로가기가 그 회차로 간다 — /news로 나가지 않는다", async () => {
    nav.params = new URLSearchParams({ replay: "3" });
    routes.map.set("/api/replay/sessions/current", SESSION);
    routes.map.set("/api/topics/7", report());
    renderPage();
    await screen.findByRole("heading", { level: 1 });

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "뒤로가기" })).toHaveAttribute("href", "/replay/3"));
  });
});
