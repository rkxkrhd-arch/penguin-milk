import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 좌측 세로 내비 (001 FR-010·012·030~033). 001 `Header.test.tsx`에서 이관했다.
 *
 * ⚠️ **자산 표시에 관한 단언은 여기 없다.** 총 평가자산이 셸에서 뉴스 화면의 카드로 옮겨
 * 갔으므로(001 FR-010) 그 가드는 `components/news/__tests__/PersonalColumn.test.tsx`에 있다.
 * 대신 여기서는 **셸이 지갑을 부르지 않는다**를 지킨다 — 누군가 레일에 금액을 되살리면 깨진다.
 */

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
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
    post: async (path: string) => {
      routes.called.push(path);
      return undefined;
    },
    delete: async () => undefined,
  },
}));

import { SideNav } from "../SideNav";

const FX = { rate: 1384.2, asOf: "2026-09-01T00:30:00Z", stale: false };

/** 쿼리 캐시를 테스트마다 새로 만든다. 공유하면 앞 테스트의 응답이 다음으로 샌다. */
function renderNav() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <SideNav />
      </QueryClientProvider>,
    ),
  };
}

const nav = () => screen.getByRole("navigation", { name: "전역" });

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  pathname.current = "/";
  routes.map.set("/api/fx/usdkrw", FX);
  window.history.replaceState({}, "", "/");
});

describe("SideNav — 항목과 활성 표시 (001 FR-010)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("항목은 넷이고 각자의 자리로 간다", () => {
    renderNav();

    const links = within(nav()).getAllByRole("link");
    // 브랜드 마크와 계정 진입점을 빼고 항목만 본다.
    expect(within(nav()).getByRole("link", { name: "뉴스" })).toHaveAttribute("href", "/");
    expect(within(nav()).getByRole("link", { name: "주식" })).toHaveAttribute("href", "/stocks");
    expect(within(nav()).getByRole("link", { name: "랭킹" })).toHaveAttribute("href", "/ranking");
    expect(within(nav()).getByRole("link", { name: "검색" })).toHaveAttribute("href", "/search");
    expect(links.some((l) => l.getAttribute("href") === "/portfolio")).toBe(false);
  });

  it("현재 경로가 활성이고 그 사실이 aria-current로도 전달된다", () => {
    pathname.current = "/stocks";
    renderNav();

    const stocks = within(nav()).getByRole("link", { name: "주식" });
    expect(stocks).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "뉴스" })).not.toHaveAttribute("aria-current");
  });

  it("토픽 레포트에서도 뉴스가 활성이다 — 레포트는 뉴스 섹션이다 (005 FR-017)", () => {
    // 레포트는 주소만으로 열리므로(002 차트 핀·006 검색이 그리로 들어온다) 항목 밖 경로가 생긴다.
    // 처리하지 않으면 aria-current가 통째로 사라져 스크린리더 사용자가 섹션을 잃는다.
    pathname.current = "/topics/42";
    renderNav();

    expect(within(nav()).getByRole("link", { name: "뉴스" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav()).getByRole("link", { name: "주식" })).not.toHaveAttribute("aria-current");
  });

  it("스크리너(/stocks)는 종목 상세(/stocks/42)에서도 활성이다", () => {
    pathname.current = "/stocks/42";
    renderNav();

    expect(within(nav()).getByRole("link", { name: "주식" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("계정 자리에 닉네임 아바타가 선다 — 구글 프로필 이미지가 아니다 (001 FR-005)", async () => {
    const { container } = renderNav();

    const trigger = await screen.findByRole("button", { name: "계정 메뉴" });
    expect(trigger).toHaveTextContent("펭");
    // 헌법 VII·001 FR-005 — 표시 금지다. 계약의 UserRef에도 이미지가 없다.
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });

  it("모드 토글이 없다 (001 FR-010)", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    expect(screen.queryByRole("switch")).toBeNull();
    for (const label of [/과거/, /실시간/, /모드/]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });
});

describe("SideNav — 셸은 지갑을 부르지 않는다 (001 FR-011 · SC-009)", () => {
  it("★ 로그인 상태에서도 /api/wallet을 부르지 않는다 — 금액은 뉴스 화면 카드가 맡는다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    // 부르면 나올 응답을 일부러 넣어 둔다 — 404로 실패해서 통과하는 가짜 초록불을 막는다.
    routes.map.set("/api/wallet", { totalAssetKrw: 10_240_000 });
    renderNav();

    // 인증과 환율이 실제로 끝난 뒤에 본다. 곧바로 단언하면 "아직 안 부른 것"과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));
    await waitFor(() => expect(routes.called).toContain("/api/fx/usdkrw"));

    // 이 단언이 지키는 것: 주식·랭킹·검색 화면에서 auth/me → wallet 워터폴이 사라진 상태.
    // 레일에 총자산을 되살리면 여기서 깨진다.
    expect(routes.called).not.toContain("/api/wallet");
  });

  /**
   * 환율 지연 배지는 레일에서 내렸다 (2026-09-04 오너 결정).
   *
   * <p>고지 자체는 001 FR-019대로 남아 있다 — 다만 <b>환산된 숫자 옆</b>에서만 한다
   * (지갑 카드·환율 라벨·거래 확인·거래 결과). 레일에서는 어느 숫자에 붙는 경고인지
   * 알 수 없는 채 전 화면에 상시로 서 있었다.
   */
  it("★ 환율이 stale이어도 레일은 배지를 그리지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    routes.map.set("/api/fx/usdkrw", { ...FX, stale: true });
    renderNav();

    // stale 응답이 실제로 도착한 뒤에 본다 — 곧바로 단언하면 "아직 안 온 것"과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/fx/usdkrw"));
    await screen.findByRole("link", { name: "로그인" });

    expect(within(nav()).queryByText(/환율/)).toBeNull();
  });

  it("그래도 환율은 계속 부른다 — `shell:ready`가 기다리는 신호다 (001 SC-009 ①)", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    renderNav();

    // 배지가 사라졌다고 `useFx()`까지 지우면 셸 준비 신호가 인증만 보고 일찍 떨어진다.
    await waitFor(() => expect(routes.called).toContain("/api/fx/usdkrw"));
  });
});

describe("SideNav — 비로그인 (001 FR-012)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  });

  it("계정 자리에 로그인이 뜨고 returnTo에 현재 경로가 담긴다", async () => {
    pathname.current = "/stocks";
    renderNav();

    const login = await screen.findByRole("link", { name: "로그인" });
    expect(login).toHaveAttribute("href", "/oauth2/authorization/google?returnTo=%2Fstocks");
    expect(screen.queryByRole("button", { name: "계정 메뉴" })).toBeNull();
  });

  it("returnTo에 쿼리스트링도 담긴다", async () => {
    pathname.current = "/stocks";
    // 한글 쿼리는 location.search가 이미 퍼센트 인코딩해 돌려주므로 여기서는 ASCII로 본다.
    window.history.replaceState({}, "", "/stocks?industry=semiconductor&sort=change");
    renderNav();

    const login = await screen.findByRole("link", { name: "로그인" });
    const returnTo = new URL(login.getAttribute("href")!, "http://x").searchParams.get("returnTo");
    expect(returnTo).toBe("/stocks?industry=semiconductor&sort=change");
  });

  it("비로그인에게 랭킹을 잠그지 않는다 — 로그인 다이얼로그가 뜨는 것이 맞다 (001 FR-007)", async () => {
    renderNav();
    await screen.findByRole("link", { name: "로그인" });

    expect(within(nav()).getByRole("link", { name: "랭킹" })).toHaveAttribute("href", "/ranking");
  });
});

/**
 * 구글 인증은 마쳤지만 닉네임이 없는 상태(ROLE_PENDING).
 *
 * <p>이 사람은 `authenticated: true`인데 <b>지갑이 아직 없다</b> — 지갑은 닉네임 확정 순간에
 * 생긴다(001 FR-024). 랭킹으로 보내면 `RequireAuth`가 닉네임 화면으로 되돌리므로 왕복만 생긴다.
 */
describe("SideNav — 닉네임 미확정 (001 FR-003)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: null,
    });
  });

  it("랭킹이 잠기고 링크가 아니다 — 눌러도 왕복하지 않는다", async () => {
    renderNav();
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));

    await waitFor(() =>
      expect(within(nav()).queryByRole("link", { name: "랭킹" })).toBeNull(),
    );
    // 사라지는 것이 아니라 잠긴다 — 있는 자리가 바뀌면 사용자가 항목을 찾는다.
    expect(within(nav()).getByText("랭킹")).toBeInTheDocument();
  });

  it("뉴스와 주식은 잠기지 않는다 — 비로그인도 볼 수 있는 화면이다 (001 FR-006)", async () => {
    renderNav();
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));

    await waitFor(() =>
      expect(within(nav()).getByRole("link", { name: "주식" })).toBeInTheDocument(),
    );
    expect(within(nav()).getByRole("link", { name: "뉴스" })).toBeInTheDocument();
  });
});

/**
 * 계정 메뉴는 레일보다 넓다 (001 FR-012).
 *
 * <p><b>레일 폭은 64px인데 메뉴는 160px이다.</b> 메뉴는 레일 밖으로 펼쳐지는 것이 정상이므로,
 * 트리거와 레일 사이에 잘라 내는 상자가 하나라도 있으면 메뉴가 경계에서 잘려 보이지 않는다.
 * 실제로 레일에 걸려 있던 `overflow-y-auto`가 그렇게 만들었다 — 한 축이 `visible`이 아니면
 * 다른 축의 `visible`도 `auto`로 계산되므로(CSS Overflow §3) 세로만 자르려던 선언이
 * 가로까지 잘랐다.
 *
 * <p>jsdom은 Tailwind 클래스를 계산된 스타일로 풀지 않으므로 클래스 문자열을 직접 본다.
 */
describe("SideNav — 계정 메뉴가 레일 밖으로 펼쳐진다 (001 FR-012)", () => {
  const CLIPS = /(?:^|\s)overflow-(?:x-|y-)?(?:hidden|auto|scroll|clip)(?:\s|$)/;

  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("★ 메뉴와 레일 사이에 잘라 내는 상자가 없다", async () => {
    renderNav();
    await userEvent.click(await screen.findByRole("button", { name: "계정 메뉴" }));

    // 메뉴 자신의 `overflow-hidden`은 모서리를 둥글리는 것이라 대상이 아니다 — 조상만 본다.
    const clippers: string[] = [];
    for (let el = screen.getByRole("menu").parentElement; el; el = el.parentElement) {
      if (CLIPS.test(el.className)) clippers.push(`${el.tagName.toLowerCase()}.${el.className}`);
      if (el === nav()) break;
    }

    expect(clippers).toEqual([]);
  });

  it("그렇다고 스크롤을 없애지는 않는다 — 세로가 짧으면 항목에 닿을 길이 필요하다", () => {
    renderNav();

    // 항목 목록은 여전히 스크롤되는 상자 안에 있다. 이 단언이 없으면 위 규칙을
    // "레일에서 overflow를 지운다"로 만족시킬 수 있고, 그러면 짧은 화면에서 항목이 잘린다.
    const list = within(nav()).getByRole("list");
    let scroller: HTMLElement | null = list.parentElement;
    while (scroller && scroller !== nav() && !CLIPS.test(scroller.className)) {
      scroller = scroller.parentElement;
    }

    expect(scroller).not.toBeNull();
    expect(scroller).not.toBe(nav());
  });
});

/**
 * 로그아웃하면 레일에서 회원 정보가 **즉시** 사라져야 한다 (001 FR-008·012).
 *
 * <p><b>여기서 붙잡는 것은 `queryClient.clear()`가 만든 고아 관찰자다.</b> 캐시에서 쿼리를
 * 지우면 화면에 붙어 있던 관찰자가 지워진 객체를 계속 가리킨 채 마지막 데이터를 들고 있고,
 * 재조회를 걸 대상도 없어진다. 그래서 로그아웃한 뒤에도 아바타가 남고 `GET /api/auth/me`가
 * 한 번도 다시 나가지 않았다. `SideNav`는 `layout.tsx`에 있어 라우트를 옮겨도 언마운트되지
 * 않으므로 스스로 회복하지 못한다.
 */
describe("SideNav — 로그아웃 직후 (001 FR-008)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", { totalAssetKrw: 10_240_000, cashRatioPct: 40 });
  });

  it("★ 아바타가 즉시 사라지고 로그인 링크가 그 자리에 선다", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));

    await waitFor(() => expect(routes.called).toContain("/api/auth/logout"));
    // 서버 왕복을 기다리지 않는다. 답을 이미 알고 있으므로 이 프레임에서 바뀌어야 한다.
    await waitFor(() =>
      expect(within(nav()).queryByRole("link", { name: "로그인" })).not.toBeNull(),
    );
    expect(screen.queryByRole("button", { name: "계정 메뉴" })).toBeNull();
  });

  it("★ 다시 묻지 않는다 — 서버가 로그아웃을 확인해 주었으므로 답을 안다", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));
    await waitFor(() =>
      expect(within(nav()).queryByRole("link", { name: "로그인" })).not.toBeNull(),
    );

    expect(routes.called.filter((path) => path === "/api/auth/me")).toHaveLength(1);
  });

  it("★ 지갑은 남기지 않는다 — 다음 사람이 같은 브라우저에서 남의 잔고를 보면 안 된다", async () => {
    const { queryClient } = renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });
    queryClient.setQueryData(["wallet"], { totalAssetKrw: 10_240_000 });

    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));
    await waitFor(() =>
      expect(within(nav()).queryByRole("link", { name: "로그인" })).not.toBeNull(),
    );

    expect(queryClient.getQueryData(["wallet"])).toBeUndefined();
    // 환율은 세션에 딸린 값이 아니다. 지우면 레일의 관찰자만 고아가 된다.
    expect(queryClient.getQueryData(["fx", "usdkrw"])).not.toBeUndefined();
  });
});
