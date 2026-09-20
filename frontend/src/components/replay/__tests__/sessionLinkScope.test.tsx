import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TopicReport } from "@/api/news";
import { SESSION, WEEK } from "./fixtures";

/**
 * SC-019 — **세션에서 연 화면에 세션 밖으로 나가는 링크가 0개다**(009 FR-051~053 ·
 * `S15P21E103-282`).
 *
 * <h2>개별 칩을 하나씩 단언하지 않는 이유</h2>
 * 칩 목록은 늘어난다. `WeekScreen.test.tsx`와 `topics/[topicId]/page.test.tsx`가 각 칩의
 * 목적지를 따로 단언하는데, 그것만으로는 **새로 생긴 칩**을 잡지 못한다. 여기서는 화면을 그려
 * 모든 `href`를 모으고 나가는 주소가 하나도 없는지 본다 — 칩이 하나 늘어도 같은 검사에 걸린다.
 *
 * <h2>무엇을 "나가는 주소"로 보는가</h2>
 * <ul>
 *   <li>`/stocks…` — 현 시점 시세·지표·차트. as-of 배지가 없는 화면이다(FR-051·FR-052)</li>
 *   <li>기준 시점 없는 `/search?q=…` — 전 기간 검색이라 2026년 기사가 맨 위에 온다(FR-053)</li>
 * </ul>
 *
 * <p>`/news`·`/replay`처럼 <b>세션에서 의도적으로 나가는 길</b>은 세지 않는다. 주차 화면의
 * `종료`가 그 길이고, 나가는 문이 없으면 사용자가 갇힌다.
 */

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/replay/1",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => nav.params,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
    retryable = false;
  },
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => undefined,
  },
}));

import TopicReportPage from "@/app/topics/[topicId]/page";
import { WeekScreen } from "../WeekScreen";

const WEEK_PATH = `/api/replay/sessions/${SESSION.id}/week`;

/** 세션에서 연 토픽. 칩 셋이 모두 들어 있어야 이 검사가 뜻을 갖는다. */
const REPORT: TopicReport = {
  id: 501,
  date: "2020-03-11",
  country: { code: "us", name: "미국", viewOnly: false },
  industry: "semiconductor",
  direction: "down",
  impact: "direct",
  title: "WHO, 코로나19 팬데믹 선언",
  fallback: false,
  summary: "세계보건기구가 팬데믹을 선언했다.",
  keywords: [
    { id: 1, term: "amd" },
    { id: 2, term: "팬데믹" },
  ],
  articleGroups: [],
  companies: [
    {
      company: WEEK.prices[0].company,
      representative: false,
      changePct: -3.83,
    },
    {
      company: WEEK.prices[1].company,
      representative: true,
      changePct: -8.46,
    },
  ],
};

/** `use(params)`가 서스펜드 없이 읽는 모양 — `topics/[topicId]/page.test.tsx`와 같은 이유다. */
function settledParams(topicId: string) {
  const value = { topicId };
  return Object.assign(Promise.resolve(value), { status: "fulfilled" as const, value });
}

function wrap(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>{node}</Suspense>
    </QueryClientProvider>,
  );
}

/** 그 화면이 내놓은 모든 목적지. */
function hrefsOf(container: HTMLElement): string[] {
  return [...container.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
}

/** 나가는 주소만 골라낸다. 이름이 곧 실패 메시지가 된다. */
function escaping(hrefs: readonly string[]): string[] {
  return hrefs.filter(
    (href) => href.startsWith("/stocks") || (href.startsWith("/search") && !href.includes("asOf=")),
  );
}

beforeEach(() => {
  routes.map.clear();
  nav.params = new URLSearchParams();
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄왕" },
  });
  routes.map.set("/api/replay/sessions/current", SESSION);
  routes.map.set(WEEK_PATH, WEEK);
  routes.map.set("/api/topics/501", REPORT);
  document.body.innerHTML = '<div id="dialog-root"></div>';
  Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
});

describe("SC-019 — 세션에서 나가는 링크가 0개다", () => {
  it("주차 화면", async () => {
    const { container } = wrap(<WeekScreen sessionId={SESSION.id} />);
    await screen.findByRole("heading", { name: /① 이 주의 주가 변화/ });

    const hrefs = hrefsOf(container);

    expect(hrefs.length).toBeGreaterThan(0);
    expect(escaping(hrefs)).toEqual([]);
  });

  /** ② 목록이 여는 토픽 상세가 세션 맥락을 받아야 그 화면의 칩도 안에 머문다. */
  it("주차 화면이 여는 토픽 주소가 세션을 싣는다", async () => {
    const { container } = wrap(<WeekScreen sessionId={SESSION.id} />);
    await screen.findByRole("heading", { name: /② 이 주에 발생한 토픽/ });

    const topicLinks = hrefsOf(container).filter((href) => href.startsWith("/topics/"));

    expect(topicLinks.length).toBeGreaterThan(0);
    for (const href of topicLinks) {
      expect(href).toContain(`replay=${SESSION.id}`);
    }
  });

  it("세션에서 연 토픽 상세", async () => {
    nav.params = new URLSearchParams({ replay: String(SESSION.id) });
    const { container } = wrap(<TopicReportPage params={settledParams("501")} />);
    await screen.findByRole("heading", { level: 1 });

    const hrefs = hrefsOf(container);

    expect(hrefs.length).toBeGreaterThan(0);
    expect(escaping(hrefs)).toEqual([]);
  });

  /**
   * ⚠️ <b>검사 자체가 살아 있는지 본다.</b> 세션 밖에서는 같은 칩이 현 시점 화면으로 가는 것이
   * 맞고(FR-050), 그때 이 검사가 실제로 무언가를 잡아야 한다. 잡지 못하면 위의 세 단언은
   * "링크가 없어서 통과"일 수도 있다.
   */
  it("세션 밖에서 연 같은 토픽은 이 검사에 걸린다", async () => {
    const { container } = wrap(<TopicReportPage params={settledParams("501")} />);
    await screen.findByRole("heading", { level: 1 });

    expect(escaping(hrefsOf(container)).length).toBeGreaterThan(0);
  });
});
