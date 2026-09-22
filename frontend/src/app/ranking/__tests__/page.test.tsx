import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * S8 랭킹 화면 — 검색어 확정(디바운스)과 화면 전환.
 *
 * <p><b>여기서만 확인할 수 있는 것이 있다.</b> "치는 동안에는 제안만, 검색은 엔터에 한 번"이라는
 * 규칙은 입력칸에도 데이터 훅에도 없고 <b>화면이 둘을 잇는 방식</b>에 있다. 그래서 여기서는
 * <b>어느 경로가 몇 번 불렸는지</b>를 센다(AGENTS.md §9) — 화면만 보면 규칙을 지워도 통과한다.
 */

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  usePathname: () => "/ranking",
  useSearchParams: () => new URLSearchParams(),
}));

/**
 * 인증 상태는 <b>바꿔 끼운다.</b> 이 화면은 로그인 여부로 <b>무엇을 그리는지</b>가 갈리므로
 * (FR-005 개정 — 순위표는 열려 있고 참여만 로그인이다) 한 상태로 굳혀 두면 그 갈림을 못 잰다.
 */
const session = vi.hoisted(() => ({
  signedIn: {
    authenticated: true,
    nicknameConfirmed: true,
    isLoading: false,
    user: { id: 1, nickname: "나" } as { id: number; nickname: string } | null,
  },
  state: null as unknown,
}));
session.state = session.signedIn;

vi.mock("@/lib/session", () => ({ useAuth: () => session.state }));

/** 비로그인. 서버 응답도 함께 달라진다(`me` 없음 · 관계 없음) — 아래 `api.get` 목이 그린다. */
const SIGNED_OUT = {
  authenticated: false,
  nicknameConfirmed: false,
  isLoading: false,
  user: null,
} as const;

const routes = vi.hoisted(() => ({ called: [] as string[] }));
vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: class ApiError extends Error {
    retryable = false;
  },
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (path.startsWith("/api/ranking/search")) {
        return { q: "펭귄", total: 1, items: [row({ userId: 7, nickname: "펭귄대장" })] };
      }
      if (path.startsWith("/api/ranking/suggest")) {
        return { q: "펭귄", items: [{ id: 7, nickname: "펭귄대장" }] };
      }
      if (path.startsWith("/api/ranking")) {
        // 비로그인 응답은 서버가 이렇게 만든다(계약 `Ranking`): 내 행이 없고 관계가 없다.
        const signedOut = session.state === SIGNED_OUT;
        const other = row({ rank: 2, userId: 9, nickname: "라이벌후보" });
        const mine = row({ isMe: true, nickname: "나" });
        return {
          tab: "all",
          updatedAt: "2026-09-04T05:30:00Z",
          fx: null,
          total: 2,
          rivalCount: 0,
          me: signedOut ? null : mine,
          items: signedOut ? [row({ nickname: "나" }), other] : [mine, other],
          nextCursor: null,
        };
      }
      throw new Error(`no route ${path}`);   // 환율은 없어도 된다 — 라벨이 스스로 처리한다
    },
    post: async () => ({ rivalCount: 1 }),
    delete: async () => undefined,
  },
}));

import RankingPage from "../page";
import { GOOGLE_LOGIN_LABEL } from "@/components/shell/GoogleLoginButton";
import { RANKING_SIGN_IN_NOTE } from "@/features/ranking/RankingSignInNote";

function row(over: Record<string, unknown> = {}) {
  return {
    rank: 1,
    userId: 1,
    nickname: "나",
    totalAssetKrw: 10_000_000,
    returnPct: 0,
    checkRatePct: null,
    isRival: false,
    isMe: false,
    ...over,
  };
}

/** 검색창은 combobox다 — 제안 목록을 갖기 때문이다(ARIA 1.2). */
const box = () => screen.getByRole("combobox", { name: "유저 검색" });
const searchCalls = () => routes.called.filter((path) => path.startsWith("/api/ranking/search"));
const suggestCalls = () => routes.called.filter((path) => path.startsWith("/api/ranking/suggest"));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RankingPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.called = [];
  session.state = session.signedIn;
});

/**
 * 가짜 타이머를 쓰지 않는다 — TanStack Query가 같은 타이머 위에서 돌아 `waitFor`가 멎는다.
 * 대신 <b>지연 없이</b> 타이핑해서(`delay: null`) 300ms가 흐르기 전에 세고, 그다음 실제로
 * 기다린다. 디바운스를 지우면 첫 단언에서 요청이 이미 여러 건 잡힌다.
 */
const typist = () => userEvent.setup({ delay: null });

describe("랭킹 화면의 유저 검색", () => {
  it("타이핑만으로는 검색 API가 나가지 않는다 — 나가는 것은 제안뿐이다", async () => {
    const user = typist();
    renderPage();
    await waitFor(() => expect(box()).toBeInTheDocument());

    await user.type(box(), "펭귄대장");
    await waitFor(() => expect(suggestCalls()).toHaveLength(1));   // 디바운스 뒤 제안 한 번

    // 검색은 확정 전이라 한 번도 나가지 않았다. 엔터 없이 검색이 나가면 여기서 걸린다.
    expect(searchCalls()).toEqual([]);
    expect(screen.queryByLabelText("유저 검색 결과")).toBeNull();
  });

  it("엔터를 누르면 검색 API가 한 번 나간다", async () => {
    const user = typist();
    renderPage();
    await waitFor(() => expect(box()).toBeInTheDocument());

    await user.type(box(), "펭귄대장{Enter}");

    await waitFor(() => expect(searchCalls()).toHaveLength(1));
    expect(searchCalls()[0]).toBe(`/api/ranking/search?q=${encodeURIComponent("펭귄대장")}`);
    expect(await screen.findByLabelText("유저 검색 결과")).toBeInTheDocument();
  });

  it("제안을 고르면 그 이름으로 검색이 확정된다", async () => {
    const user = typist();
    renderPage();
    await waitFor(() => expect(box()).toBeInTheDocument());

    await user.type(box(), "펭귄");
    await user.click(await screen.findByRole("option", { name: "펭귄대장" }));

    await waitFor(() => expect(searchCalls()).toHaveLength(1));
    expect(searchCalls()[0]).toBe(`/api/ranking/search?q=${encodeURIComponent("펭귄대장")}`);
  });

  it("2자 미만은 검색도 제안도 아니다 — 순위표가 그대로 있다", async () => {
    const user = typist();
    renderPage();
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());

    await user.type(box(), "펭{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 400));   // 디바운스가 지나고도

    expect(searchCalls()).toEqual([]);
    expect(suggestCalls()).toEqual([]);
    // 결과 영역으로 갈아 끼우지 않는다 — 한 글자 상태는 "아직 시작하지 않은 검색"이다.
    expect(screen.queryByLabelText("유저 검색 결과")).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("검색 결과가 순위표 자리를 차지하고, `검색 지우기`가 되돌린다", async () => {
    const user = typist();
    renderPage();
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());

    await user.type(box(), "펭귄{Enter}");
    await waitFor(() => expect(screen.getByLabelText("유저 검색 결과")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "검색 지우기" }));

    expect(screen.queryByLabelText("유저 검색 결과")).toBeNull();
    expect(box()).toHaveValue("");
  });
});

/**
 * 비로그인 방문자 (FR-005 개정 2026-09-08).
 *
 * <p><b>여기서 재는 것은 "무엇이 나가지 않는가"다.</b> 화면만 보면 라이벌 버튼이 없는 것과
 * 버튼이 있는데 401이 나는 것을 구분할 수 없다 — 어느 경로가 불렸는지를 함께 센다(AGENTS.md §9).
 */
describe("비로그인 방문자의 랭킹", () => {
  beforeEach(() => {
    session.state = SIGNED_OUT;
  });

  it("가드가 없다 — 순위표를 읽고 그린다", async () => {
    renderPage();

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(routes.called).toContain("/api/ranking?tab=all");
    expect(await screen.findByRole("link", { name: "라이벌후보" })).toBeInTheDocument();
  });

  it("내 행이 없으니 로그인하면 무엇이 달라지는지 말해 준다", async () => {
    renderPage();

    expect(await screen.findByText(RANKING_SIGN_IN_NOTE)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: GOOGLE_LOGIN_LABEL })).toBeInTheDocument();
    expect(screen.queryByTestId("ranking-row-me")).toBeNull();
  });

  it("누를 수 없는 것은 그리지 않는다 — 라이벌 탭·검색창·`+ 라이벌`이 함께 없다", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());

    // `전체` 알약 하나만 남은 탭 목록은 고장 난 탭으로 읽힌다 — 줄째 없다.
    expect(screen.queryByRole("tablist", { name: "랭킹 범위" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "유저 검색" })).toBeNull();
    expect(screen.queryByRole("button", { name: "+ 라이벌" })).toBeNull();
  });

  it("검색·자동완성 경로는 부르지 않는다 — 그 둘은 그대로 로그인 전용이다", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 400));   // 디바운스가 지나고도

    expect(searchCalls()).toEqual([]);
    expect(suggestCalls()).toEqual([]);
  });
});

/** 로그인 사용자에게는 그 셋이 <b>있다</b> — 위 describe가 무엇을 재는지 여기서 확인된다. */
describe("로그인 사용자의 랭킹", () => {
  it("라이벌 탭·검색창·`+ 라이벌`이 함께 있다", async () => {
    renderPage();

    expect(await screen.findByRole("tablist", { name: "랭킹 범위" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "유저 검색" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "+ 라이벌" })).toBeInTheDocument();
    expect(screen.queryByText(RANKING_SIGN_IN_NOTE)).toBeNull();
  });
});
