import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 뉴스 페이지는 로그인을 요구하지 않는다 (T064 · 005 FR-018 · SC-008 · AU-06).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`). "로그인 버튼이 안 보인다" 같은
 * 렌더 결과를 보면 가드를 지워도 통과한다. 호출된 경로 목록을 직접 본다.
 *
 * ⚠️ **가드의 조건이 좁아졌다(009).** 예전에는 "뉴스 페이지는 `/api/wallet`을 부르지 않는다"가
 * 무조건이었다. 009가 우측에 지갑 카드를 세우면서 **로그인 사용자는 정당하게 부른다.**
 * 지켜야 할 것은 여전히 하나다 — **아무것도 누르지 않은 비로그인 방문자에게 401을 유발하지
 * 않는다.** 가드를 지운 것이 아니라 조건을 명시한 것이다.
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

// 캔버스 엔진은 jsdom에서 돌 이유가 없다 — 이 테스트가 보는 것은 네트워크 호출이다.
vi.mock("@/lib/globe/engine", () => ({ initGlobeEngine: () => {}, getEngine: () => null }));

import NewsPage from "@/app/page";

const GLOBE = {
  date: "2026-08-31",
  countries: [
    { code: "kr", name: "대한민국", viewOnly: false, topicCount: 0 },
    { code: "us", name: "미국", viewOnly: false, topicCount: 1 },
    { code: "cn", name: "중국", viewOnly: true, topicCount: 0 },
    { code: "jp", name: "일본", viewOnly: true, topicCount: 0 },
    { code: "de", name: "독일", viewOnly: true, topicCount: 0 },
  ],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NewsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/news/globe", GLOBE);
  // 비로그인 방문자가 기본 상태다. `/api/auth/me`는 비로그인에게도 200을 준다(001 FR-028 ①).
  routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  // 부르면 나올 응답을 일부러 넣어 둔다 — 404로 실패해서 통과하는 가짜 초록불을 막는다.
  routes.map.set("/api/wallet", { totalAssetKrw: 10_240_000, positions: [] });
});

describe("뉴스 페이지 — 로그인 없이 본다", () => {
  it("★ 비로그인 방문자에게는 보호 API를 부르지 않는다 — auth:required가 뜰 일이 없다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));
    // 인증 확인이 끝난 뒤에 본다. 곧바로 단언하면 "아직 안 부른 것"과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));

    // 001 FR-007은 "필요할 때" 로그인 다이얼로그를 띄우라고 한다. 비로그인 방문자에게는
    // 필요한 순간이 없다 — 하나라도 부르면 아무것도 누르지 않은 사용자에게 뜬다.
    expect(routes.called).not.toContain("/api/wallet");
    expect(routes.called).not.toContain("/api/users/me");
    expect(routes.called.some((p) => p.startsWith("/api/users"))).toBe(false);
  });

  it("5개국이 모두 보인다 — 토픽 0건 국가도 사라지지 않는다 (FR-003)", async () => {
    renderPage();

    for (const name of ["대한민국", "미국", "중국", "일본", "독일"]) {
      expect(await screen.findByText(name)).toBeInTheDocument();
    }
  });

  /**
   * 005 FR-005는 cn·jp·de에 `열람 전용` 배지를 요구했지만 **009가 그 조항을 걷어냈다**
   * (2026-09-03 오너 결정). 배지가 다시 살아나면 이 테스트가 잡는다 — 지웠다는 사실 자체를
   * 단언하지 않으면, 지운 이유를 모르는 사람이 슬쩍 되살려도 아무도 모른다.
   */
  it("열람 전용 배지를 그리지 않는다 (005 FR-005)", async () => {
    renderPage();
    await screen.findByText("독일");

    expect(screen.queryByText("열람 전용")).toBeNull();
  });

  it("조회가 실패해도 로그인을 요구하지 않는다", async () => {
    routes.map.delete("/api/news/globe");
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));

    expect(routes.called.some((p) => p.startsWith("/api/users") || p === "/api/wallet")).toBe(false);
  });
});

/**
 * 나라를 고르면 지구본과 패널만 남는다 (005 FR-031).
 *
 * ⚠️ **흐리게 하는 것이 아니라 자리까지 비우는 것이 결정이다**(2026-09-03). 그래서 단언도
 * "안 보인다"가 아니라 **"DOM에 없다"**로 한다. jsdom에는 Tailwind CSS가 없으므로 클래스만
 * 바꾸는 방식은 테스트로 확인할 수 없고, 확인되지 않는 규칙은 반년이면 깨진다.
 *
 * ⚠️ **국가 목록은 남아야 한다.** 지구본에 키보드 조작이 없어서 그 목록이 나라를 바꾸는 유일한
 * 키보드 경로다(005 FR-007 · 005 FR-007).
 */
describe("뉴스 페이지 — 나라를 고른 뒤 (005 FR-031)", () => {
  const GLOBE_WITH_CARDS = {
    ...GLOBE,
    industries: [{ industry: "semiconductor", count: 4, countries: ["us", "kr"] }],
  };

  beforeEach(() => {
    routes.map.set("/api/news/globe", GLOBE_WITH_CARDS);
  });

  it("고르기 전에는 요약 줄·좌측 카드·우측 카드가 모두 있다", async () => {
    renderPage();

    expect(await screen.findByText("업종별 토픽")).toBeInTheDocument();
    expect(await screen.findByText("모의 투자 시작하기")).toBeInTheDocument();
    expect(screen.getByText(/오늘 토픽/)).toBeInTheDocument();
  });

  it("★ 나라를 고르면 요약 줄·좌측 카드·우측 카드가 자리까지 사라진다", async () => {
    renderPage();
    await screen.findByText("업종별 토픽");

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));

    // 흐려지는 것이 아니라 없어야 한다 — 남아 있으면 확대된 지구본과 겹친다.
    expect(screen.queryByText("업종별 토픽")).toBeNull();
    expect(screen.queryByText("모의 투자 시작하기")).toBeNull();
    expect(screen.queryByText(/오늘 토픽/)).toBeNull();
  });

  it("★ 국가 목록은 남는다 — 키보드로 나라를 바꾸는 유일한 길이다 (005 FR-007)", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));

    // 없애면 마우스 사용자는 지구본을 눌러 나라를 바꿀 수 있는데 키보드 사용자는 패널을
    // 닫아야만 바꿀 수 있는 비대칭이 생긴다.
    const germany = screen.getByRole("button", { name: /독일/ });
    await userEvent.click(germany);
    expect(screen.getByRole("button", { name: /독일/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("패널을 닫으면 되돌아온다", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));
    expect(screen.queryByText("업종별 토픽")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));

    expect(await screen.findByText("업종별 토픽")).toBeInTheDocument();
    expect(screen.getByText(/오늘 토픽/)).toBeInTheDocument();
  });
});

/**
 * 위 가드의 반대편이다. 조건을 좁힌 가드는 **너무 좁혀도** 위험하다 —
 * "아무에게도 안 부른다"로 굳으면 009가 만든 기능이 조용히 사라져도 초록불이 켜진다.
 */
describe("뉴스 페이지 — 로그인 사용자 (001 FR-011)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", {
      totalAssetKrw: 10_240_000,
      cashKrw: 7_900_000,
      stockKrw: 2_340_000,
      pnlKrw: 240_000,
      pnlPct: 2.4,
      priceEffectKrw: 228_000,
      fxEffectKrw: 12_000,
      cashRatioPct: 77,
      fx: null,
      asOf: "2026-09-01T05:30:00Z",
      positions: [],
    });
  });

  it("★ 우측 열에 지갑이 선다 — 화면을 옮기지 않고 총 평가자산을 본다 (SC-001)", async () => {
    renderPage();

    const link = await screen.findByRole("link", { name: /총 평가자산/ });
    expect(link).toHaveTextContent("₩10,240,000");
    expect(routes.called).toContain("/api/wallet");
  });
});
