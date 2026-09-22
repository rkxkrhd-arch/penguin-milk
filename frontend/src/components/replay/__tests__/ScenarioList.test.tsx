import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRESETS, SESSION } from "./fixtures";

/**
 * 시나리오 선택 (009 S42 · FR-019·FR-020·FR-027).
 *
 * ⚠️ **카드 목록이다 — 히트맵·타임라인이 없다**(FR-019가 명시적으로 금지). 태스크 S35·S42의
 * "타임라인 + 히트맵"은 스펙에 밀린다(헌법 I). 누군가 되살리면 여기서 잡힌다.
 */

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/replay",
  useRouter: () => ({ replace: () => {}, push: (href: string) => nav.pushed.push(href) }),
}));

const routes = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  posts: [] as { path: string; body: unknown }[],
  onPost: null as null | ((path: string, body: unknown) => unknown),
}));

// `vi.mock`은 파일 맨 위로 끌어올려지므로 그 안에서 쓰는 클래스도 함께 끌어올린다.
const { MockApiError } = vi.hoisted(() => ({
  MockApiError: class MockApiError extends Error {
    constructor(
      public status: number,
      public details?: Record<string, unknown>,
      public retryable = false,
    ) {
      super(`HTTP ${status}`);
    }
  },
}));

vi.mock("@/api/client", () => ({
  ApiError: MockApiError,
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async (path: string, body: unknown) => {
      routes.posts.push({ path, body });
      return routes.onPost?.(path, body);
    },
  },
}));

import { ScenarioList } from "../ScenarioList";

function renderList() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ScenarioList />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.posts.length = 0;
  routes.onPost = null;
  nav.pushed.length = 0;
  routes.map.set("/api/auth/me", { authenticated: true, nicknameConfirmed: true, user: { id: 1, nickname: "펭" } });
  routes.map.set("/api/replay/presets", { items: PRESETS });
  // 진행 중 세션 없음 — 204는 `api.get`이 `undefined`를 돌려준다
  routes.map.set("/api/replay/sessions/current", undefined);
  routes.map.set("/api/replay/runs", { items: [] });
});

describe("ScenarioList — 카드 목록 (FR-019)", () => {
  it("카드 셋에 사건 이름·기간·주 수·한 줄 요약이 있고 히트맵이 없다", async () => {
    const { container } = renderList();

    const first = (await screen.findByRole("heading", { name: "코로나 급락" })).closest("li")!;
    expect(within(first).getByRole("heading", { name: "코로나 급락" })).toBeInTheDocument();
    expect(within(first).getByText(/2020\.02\.03 ~ 2020\.04\.24/)).toBeInTheDocument();
    expect(within(first).getByText(/12주/)).toBeInTheDocument();
    expect(within(first).getByText(PRESETS[0].blurb)).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(3);

    expect(container.querySelector("canvas, svg[data-heatmap], [data-timeline]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/히트맵|타임라인/);
    // 해설은 여기 없다(FR-049-A) — 응답에도 화면에도
    expect(document.body.textContent).not.toContain("해설");
  });

  it("세션이 없으면 시작을 누르는 즉시 POST /sessions 를 보내고 주차 화면으로 간다", async () => {
    routes.onPost = () => SESSION;
    renderList();

    await userEvent.click(await screen.findByRole("button", { name: "코로나 급락 시작" }));

    await waitFor(() => expect(routes.posts).toEqual([{ path: "/api/replay/sessions", body: { presetId: 1 } }]));
    await waitFor(() => expect(nav.pushed).toEqual(["/replay/1"]));
  });
});

describe("ScenarioList — 사진 카드 (FR-019 · S42)", () => {
  it("카드마다 그 사건의 사진이 깔리고 1x·2x를 함께 준다", async () => {
    const { container } = renderList();
    await screen.findByRole("heading", { name: "코로나 급락" });

    const images = [...container.querySelectorAll("img")];
    expect(images.map((img) => img.getAttribute("src"))).toEqual([
      "/replay/covid-1x.webp",
      "/replay/ukraine-1x.webp",
      "/replay/svb-1x.webp",
    ]);
    expect(images[0].getAttribute("srcset")).toContain("/replay/covid-2x.webp 2x");
  });

  it("★ 사진에는 이름을 붙이지 않는다 — 같은 말을 제목이 이미 읽는다", async () => {
    const { container } = renderList();
    await screen.findByRole("heading", { name: "코로나 급락" });

    for (const img of container.querySelectorAll("img")) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img).toHaveAttribute("aria-hidden");
    }
  });

  it("★ 제목의 `· 첫 4주`는 헤딩에서 뗀다 — 바로 아랫줄이 같은 말을 한다", async () => {
    routes.map.set("/api/replay/presets", {
      items: [
        {
          ...PRESETS[0],
          title: "코로나 침체 · 첫 4주",
          startOn: "2020-02-17",
          endOn: "2020-03-15",
          weeks: 4,
        },
      ],
    });
    renderList();

    expect(await screen.findByRole("heading", { name: "코로나 침체" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /첫 4주/ })).toBeNull();
    // 기간 줄은 그대로 남는다 — 뗀 것은 제목의 중복뿐이다.
    expect(screen.getByText(/2020\.02\.17 ~ 2020\.03\.15/)).toBeInTheDocument();
    // 버튼 이름도 같은 이름을 쓴다 — 보이는 말과 읽히는 말이 갈리지 않는다(`AGENTS.md` §6).
    expect(screen.getByRole("button", { name: "코로나 침체 시작" })).toBeInTheDocument();
  });

  it("★ 가리기 전에는 이름과 기간만 보이고, 설명과 `시작`이 드러나는 자리에 있다", async () => {
    renderList();
    const first = (await screen.findByRole("heading", { name: "코로나 급락" })).closest("article")!;

    // 드러나는 블록은 설명과 `시작`을 함께 감싼다 — 호버하면 이 둘이 올라오며 나타난다.
    const revealed = within(first).getByText(PRESETS[0].blurb).closest("div.grid")!;
    expect(revealed).toContainElement(
      within(first).getByRole("button", { name: "코로나 급락 시작" }),
    );

    // 이름과 기간은 그 밖이라 가리지 않아도 보인다.
    expect(revealed).not.toContainElement(
      within(first).getByRole("heading", { name: "코로나 급락" }),
    );
    expect(revealed).not.toContainElement(
      within(first).getByText(/2020\.02\.03 ~ 2020\.04\.24/),
    );

    // 호버로만 되는 정보는 없는 정보다(`frontend/AGENTS.md` §6) — 마우스·키보드·터치 셋이다.
    expect(revealed.className).toContain("group-hover:grid-rows-[1fr]");
    expect(revealed.className).toContain("group-focus-within:grid-rows-[1fr]");
    expect(revealed.className).toContain("pointer-coarse:grid-rows-[1fr]");
  });
});

describe("ScenarioList — 진행 중인 회차가 있을 때 (FR-027)", () => {
  it("★ 시작을 누르면 먼저 종료할지 묻고, 답하기 전에는 아무 요청도 보내지 않는다", async () => {
    routes.map.set("/api/replay/sessions/current", SESSION);
    renderList();

    expect(await screen.findByText("진행 중인 회차")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "이어서 진행" })).toHaveAttribute("href", "/replay/1");

    await userEvent.click(screen.getByRole("button", { name: "은행 연쇄 파산 시작" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent("진행 중인 회차를 종료하고 시작할까요?");
    expect(routes.posts).toHaveLength(0);
  });

  it("`종료하고 시작`은 finish(quit) 뒤에 sessions 를 보낸다 — 순서가 바뀌면 서버가 409로 막는다", async () => {
    routes.map.set("/api/replay/sessions/current", SESSION);
    routes.onPost = (path) =>
      path.endsWith("/finish") ? { ...SESSION, status: "ended" } : { ...SESSION, id: 2, presetId: 3 };
    renderList();

    await userEvent.click(await screen.findByRole("button", { name: "은행 연쇄 파산 시작" }));
    await userEvent.click(await screen.findByRole("button", { name: "종료하고 시작" }));

    await waitFor(() =>
      expect(routes.posts).toEqual([
        { path: "/api/replay/sessions/1/finish", body: { reason: "quit" } },
        { path: "/api/replay/sessions", body: { presetId: 3 } },
      ]),
    );
    await waitFor(() => expect(nav.pushed).toEqual(["/replay/2"]));
  });

  it("화면은 세션이 없다고 알았는데 서버가 409로 답하면 그 세션을 종료할지 묻는다", async () => {
    routes.onPost = (path) => {
      if (path === "/api/replay/sessions") throw new MockApiError(409, { sessionId: 7 });
      return undefined;
    };
    renderList();

    await userEvent.click(await screen.findByRole("button", { name: "코로나 급락 시작" }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent("진행 중인 회차를 종료하고 시작할까요?");
    // 409 뒤 자동으로 다시 시작하지 않는다 — 답하기 전에는 시작하지 않는다
    expect(routes.posts.map((p) => p.path)).toEqual(["/api/replay/sessions"]);
  });
});
