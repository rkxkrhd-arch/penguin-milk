import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SCORECARD } from "./fixtures";

/**
 * 해설은 채점 화면에서만 (009 S82 · FR-049-A · SC-018).
 *
 * 진행 중 화면(주차)에서 해설이 나오지 않는 것은 `WeekScreen.test`가 굳힌다. 여기는 반대쪽 —
 * **채점 화면 100%에 해설이 있다.**
 */

vi.mock("next/navigation", () => ({
  useParams: () => ({ runId: "run-1" }),
  usePathname: () => "/replay/runs/run-1",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
    retryable = false;
  },
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => undefined,
  },
}));

import ReplayScorecardPage from "@/app/replay/runs/[runId]/page";
import { Commentary } from "../Commentary";

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/auth/me", { authenticated: true, nicknameConfirmed: true, user: { id: 1, nickname: "펭" } });
  routes.map.set("/api/replay/runs/run-1/scorecard", SCORECARD);
});

describe("Commentary", () => {
  it("해설 본문과 '정답이 아니다'는 안내를 함께 그린다", () => {
    render(<Commentary commentary={SCORECARD.commentary} />);

    expect(screen.getByRole("heading", { name: "해설" })).toBeInTheDocument();
    expect(screen.getByText(SCORECARD.commentary)).toBeInTheDocument();
    expect(screen.getByText(/정답이 아니며/)).toBeInTheDocument();
  });

  it("★ 채점 화면은 해설을 그리고 순위를 그리지 않는다 (SC-018 · FR-048)", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ReplayScorecardPage />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(SCORECARD.commentary)).toBeInTheDocument();
    expect(routes.called).toContain("/api/replay/runs/run-1/scorecard");
    // 성적표·판단 이력도 같은 화면에 있다
    expect(screen.getByRole("heading", { name: "회차 성적표" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "주차별 판단 이력" })).toBeInTheDocument();
    // 순위·등수는 어디에도 없다
    expect(document.body.textContent).not.toMatch(/등수|순위|랭킹/);
  });
});
