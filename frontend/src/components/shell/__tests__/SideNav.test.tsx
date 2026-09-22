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
import { LOCKED_HINT, RAIL_TOGGLE_LABEL, TOUR_ENTRY_ITEM } from "../navItems";
import { useSideNavStore } from "@/lib/sidenav";
import { useTourStore } from "@/lib/tutorial/store";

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
/** 툴팁은 레일 밖 포털에 그려진다 — 레일 안을 찾으면 나오지 않는 것이 정상이다. */
const tooltipRoot = () => document.getElementById("tooltip-root")!;

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  pathname.current = "/";
  routes.map.set("/api/fx/usdkrw", FX);
  window.history.replaceState({}, "", "/");
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
  // 스토어는 모듈 싱글턴이라 앞 테스트에서 펼친 것이 다음 테스트로 샌다.
  useSideNavStore.setState({ open: false });
  window.localStorage.clear();
});

/*
 * 레일이 하나의 판으로 서고, 세 영역이 선으로 갈린다 (2026-09-15 오너 요청).
 *
 * <p>구조는 `컨트롤 ── 내비 ── 계정`이다. 그전에는 여백만 있어서 접기 버튼이 <b>첫 번째
 * 메뉴</b>처럼 읽혔고, 계정 칸도 내비의 마지막 항목처럼 보였다.
 */
describe("SideNav — 판과 구분선", () => {
  /** 선은 읽는 정보가 아니라 보이는 경계다. 보조 기술에는 `<ul>`과 `<nav>`가 묶음을 알린다. */
  it("★ 구분선이 둘이고 보조 기술에서는 숨는다 — 컨트롤 · 내비 · 계정", () => {
    const { container } = renderNav();

    const dividers = container.querySelectorAll('[aria-hidden="true"].h-px');
    expect(dividers).toHaveLength(2);
  });

  /** 접든 펴든 구조는 같다 — 선이 사라지면 접힌 레일에서 세 영역이 아이콘 줄 하나가 된다. */
  it("접어도 구분선이 남는다", async () => {
    const { container } = renderNav();
    await userEvent.click(screen.getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    expect(container.querySelectorAll('[aria-hidden="true"].h-px')).toHaveLength(2);
  });

  /**
   * ★ **레일은 유리가 아니다.** 뒤가 비치면 지구본이 지나갈 때마다 레일의 밝기가 달라져,
   * 판이 하나 서 있다는 느낌이 나지 않는다. 늘 거기 있는 구조물은 자기 색을 갖는다.
   */
  it("★ 레일은 자기 바탕색을 갖는다 — 카드와 같은 유리를 쓰지 않는다", () => {
    renderNav();

    expect(nav().className).toContain("bg-rail");
    // 클래스 토큰 단위로 본다 — `border-glass-border`에도 그 글자가 들어 있다.
    expect(nav().className.split(" ")).not.toContain("glass");
  });

  /**
   * ★ **오른쪽 경계선은 자리를 차지하면 안 된다** (2026-09-15 오너 보고).
   *
   * <p>`border-r`을 주면 `box-sizing: border-box` 때문에 안쪽 폭이 1px 줄어든다. 접힌 레일은
   * 64px이고 가로 여백 24px을 빼면 정확히 아이콘 칸 40px이라 <b>여유가 0</b>이다. 그 1px에
   * 칸이 넘쳐 항목 목록 상자(`overflow-y-auto`)가 <b>가로 스크롤바를 띄웠고</b>, 레일 하단에
   * 흰 막대가 가로질러 섰다. `box-shadow`는 자리를 차지하지 않으므로 같은 선을 그린다.
   */
  it("★ 경계선이 레이아웃 폭을 먹지 않는다 — 접힌 레일에 가로 스크롤바가 서던 자리다", () => {
    renderNav();

    const classes = nav().className.split(" ");
    expect(classes).not.toContain("border-r");
    /*
     * <b>문자열 전체가 아니라 오른쪽 선 부분만 본다</b>(2026-09-17). 2026-09-17에 윗변의 빛이
     * 같은 `box-shadow`에 한 겹 더 들어왔는데(`--color-glass-sheen`), 통째로 단언하고 있어서
     * <b>의도가 그대로인데도 빨개졌다.</b> 이 단언이 지키려는 것은 "선을 어떻게 그리는가"이지
     * 그림자가 몇 겹인가가 아니다.
     */
    expect(nav().className).toContain("1px_0_0_0_var(--color-glass-border)");
  });

  /**
   * 레일도 카드와 <b>같은 빛을 받는다</b> (2026-09-17 오너 요청 — 사이드바에도 반영).
   *
   * <p>⚠️ <b>`sheen` 유틸을 쓰지 못하는 유일한 표면이다.</b> 그 유틸도 `box-shadow`라 위 오른쪽
   * 선과 함께 주면 뒤에 오는 쪽이 앞을 덮는다. 그래서 레일만 한 줄에 두 겹을 적고, 이 단언이
   * 그 두 겹이 함께 남아 있는지 본다.
   */
  it("레일의 윗변도 빛을 받는다 — 카드와 같은 토큰이다", () => {
    renderNav();
    expect(nav().className).toContain("inset_0_1px_0_var(--color-glass-sheen)");
  });

  /**
   * ★ **반투명과 blur는 한 쌍이다** (2026-09-17 오너 요청 — *"외곽선은 같은데 반투명하지 않아"*).
   *
   * <p>⚠️ 2026-09-15에 레일에서 `glass`를 걷어낸 이유가 *"레일 뒤로 지구본이 지나가면 밝기가
   * 그때그때 달라져 판이 하나 서 있다는 느낌이 나지 않는다"*였다. 알파를 되살리면서 blur를
   * 빠뜨리면 <b>그 지적이 그대로 돌아온다</b> — 뒤를 흐려야 지나가는 지구본이 움직이는 그림이
   * 아니라 느린 번짐이 된다.
   *
   * <p>알파는 `--color-rail` 토큰이 갖고 있어 여기서 잴 수 없으므로, 이 단언은 <b>blur가 함께
   * 있는지</b>만 본다. 토큰 쪽 값은 `globals.css`의 주석이 근거(3급 4.64:1)를 들고 있다.
   */
  it("★ 뒤를 흐린다 — 반투명만 남기면 지구본이 지나갈 때 레일이 흔들린다", () => {
    renderNav();
    const classes = nav().className.split(" ");
    expect(classes).toContain("backdrop-blur-[22px]");
    expect(classes).toContain("backdrop-saturate-[120%]");
  });
});

describe("SideNav — 계정 칸은 footer다 (2026-09-15 오너 요청)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  });

  /**
   * 로그인은 <b>CTA가 아니다.</b> 그전에는 꽉 찬 `neon-blue` 동그라미라 레일에서 가장 센
   * 색이었고, 계정 메뉴와 같은 자리인데도 혼자 버튼처럼 튀었다.
   */
  it("★ 로그인이 꽉 찬 accent 버튼이 아니다 — 가리켰을 때만 시안이 돈다", async () => {
    renderNav();

    const login = await screen.findByRole("link", { name: "로그인" });
    const resting = login.className
      .split(" ")
      .filter((c) => !c.startsWith("hover:"))
      .join(" ");
    expect(resting).not.toContain("bg-neon-blue");
    expect(login.className).toContain("hover:bg-neon-blue/10");
  });

  /** 아이콘이 40px이다 — `RAIL_ICON_SLOT`의 칸 폭과 같아, 접힌 레일에서 중심이 칸과 겹친다. */
  it("로그인 아이콘이 칸을 꽉 채운다 — 접힌 레일에서 가운데에 선다", async () => {
    renderNav();

    expect((await screen.findByRole("link", { name: "로그인" })).className).toContain("size-10");
  });
});

describe("SideNav — 항목과 활성 표시 (001 FR-010)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("항목은 다섯이고 각자의 자리로 간다", () => {
    renderNav();

    const links = within(nav()).getAllByRole("link");
    // 브랜드 마크와 계정 진입점을 빼고 항목만 본다.
    expect(within(nav()).getByRole("link", { name: "뉴스" })).toHaveAttribute("href", "/news");
    expect(within(nav()).getByRole("link", { name: "주식" })).toHaveAttribute("href", "/stocks");
    expect(within(nav()).getByRole("link", { name: "과거 모의투자" })).toHaveAttribute(
      "href",
      "/replay",
    );
    expect(within(nav()).getByRole("link", { name: "랭킹" })).toHaveAttribute("href", "/ranking");
    expect(within(nav()).getByRole("link", { name: "검색" })).toHaveAttribute("href", "/search");
    expect(links.some((l) => l.getAttribute("href") === "/portfolio")).toBe(false);
  });

  /**
   * ★ **주식 바로 아래다** (2026-09-17 오너 요청 — 계정 메뉴에서 옮겨 왔다).
   *
   * <p>그 둘이 하는 일은 같고(종목을 보고 사고판다) 갈라지는 것은 <b>언제의 시장인가</b>
   * 하나다. 떨어뜨려 놓으면 둘이 다른 기능으로 읽히므로 <b>순서가 곧 그 말이다</b> —
   * 목록 어딘가에 있기만 하면 되는 것이 아니다.
   */
  it("★ 과거 모의투자가 주식 바로 다음에 선다", () => {
    renderNav();

    const hrefs = within(nav())
      .getAllByRole("link")
      .map((l) => l.getAttribute("href"));

    expect(hrefs.indexOf("/replay")).toBe(hrefs.indexOf("/stocks") + 1);
  });

  /**
   * ★ replay 경로는 전부 닉네임 확정을 요구하므로(계약 `NicknameRequired`) 잠그지 않으면
   * 눌렀을 때 `RequireAuth`가 닉네임 화면으로 되돌린다 — 사용자는 왜 튕겼는지 모른 채 두 번
   * 이동한다. 랭킹과 같은 규칙이고, 이유는 이름에 붙어 다닌다.
   */
  it("★ 닉네임이 없으면 과거 모의투자가 잠기고 이유가 이름에 붙는다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: null,
    });
    renderNav();

    await waitFor(() =>
      expect(within(nav()).queryByRole("link", { name: "과거 모의투자" })).toBeNull(),
    );
    // 사라지는 것이 아니라 잠긴다 — 있던 자리가 비면 사용자가 항목을 찾는다.
    expect(within(nav()).getByText(`과거 모의투자 · ${LOCKED_HINT}`)).toBeInTheDocument();
  });

  it("과거 모의투자 회차 화면에서도 그 항목이 활성이다", () => {
    pathname.current = "/replay/42";
    renderNav();

    expect(within(nav()).getByRole("link", { name: "과거 모의투자" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("현재 경로가 활성이고 그 사실이 aria-current로도 전달된다", () => {
    pathname.current = "/stocks";
    renderNav();

    const stocks = within(nav()).getByRole("link", { name: "주식" });
    expect(stocks).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "뉴스" })).not.toHaveAttribute("aria-current");
  });

  it("토픽 레포트에서도 뉴스가 활성이다 — 레포트는 뉴스 섹션이다 (005 FR-017)", () => {
    // 레포트는 주소만으로 열리므로(002 관련 뉴스·006 검색이 그리로 들어온다) 항목 밖 경로가 생긴다.
    // 처리하지 않으면 aria-current가 통째로 사라져 스크린리더 사용자가 섹션을 잃는다.
    pathname.current = "/topics/42";
    renderNav();

    expect(within(nav()).getByRole("link", { name: "뉴스" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav()).getByRole("link", { name: "주식" })).not.toHaveAttribute("aria-current");
  });

  it("랜딩(`/`)에서는 활성인 항목이 하나도 없다 (010 FR-012)", () => {
    // 랜딩은 내비 항목이 아니다. `isActive`가 접두사로만 판정하므로 `/`를 항목으로 두면
    // 모든 항목이 어느 화면에서나 활성이 된다 — 그 특례를 지웠다는 것을 여기서 지킨다.
    pathname.current = "/";
    renderNav();

    for (const label of ["뉴스", "주식", "랭킹", "검색"]) {
      expect(within(nav()).getByRole("link", { name: label })).not.toHaveAttribute("aria-current");
    }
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

  /**
   * ⚠️ **`/과거/`를 더 이상 세지 않는다** (2026-09-17). 과거 모의투자가 계정 메뉴에서 레일
   * 항목으로 옮겨 오면서 그 말이 레일에 서게 됐다. <b>이 가드가 지키려던 것은 그 단어가 아니라
   * "레일이 화면을 모드로 가르지 않는다"</b>(001 FR-010)이므로, 켜고 끄는 것(`switch`)과
   * 모드라고 말하는 문구를 계속 잰다 — 새 항목은 상태가 없는 <b>목적지</b>라 여기 걸리지 않는다.
   */
  it("모드 토글이 없다 (001 FR-010)", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    expect(screen.queryByRole("switch")).toBeNull();
    for (const label of [/실시간/, /모드/]) {
      expect(screen.queryByText(label)).toBeNull();
    }
    // 과거 모의투자는 링크다 — 눌린 상태를 갖는 것은 토글이고, 이것은 가는 곳이다.
    const replay = within(nav()).getByRole("link", { name: "과거 모의투자" });
    expect(replay).not.toHaveAttribute("aria-pressed");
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
    // 이름 뒤에 잠긴 이유가 붙으므로(아래 `잠긴 항목은 이유를 말한다`) 이름만 본다.
    expect(within(nav()).getByText(/랭킹/)).toBeInTheDocument();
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

/**
 * 레일에는 아이콘밖에 없다 — 이름은 `sr-only`로만 있어서 **마우스 사용자는 받을 곳이
 * 없었다**(`screens.md §3` — *"아이콘만 두고 이름은 보조 기술에 준다"*).
 */
describe("SideNav — 아이콘의 이름을 툴팁으로 준다", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("항목에 호버하면 이름이 뜬다", async () => {
    renderNav();

    const stocks = within(nav()).getByRole("link", { name: "주식" });
    expect(within(tooltipRoot()).queryByText("주식")).toBeNull();

    await userEvent.hover(stocks);
    expect(within(tooltipRoot()).getByText("주식")).toBeInTheDocument();

    await userEvent.unhover(stocks);
    expect(within(tooltipRoot()).queryByText("주식")).toBeNull();
  });

  /**
   * ★ **이게 이 툴팁이 포털인 이유다.**
   *
   * 항목 목록은 `overflow-y-auto` 상자 안에 있고, 한 축이 `visible`이 아니면 다른 축도
   * `auto`로 계산되므로 **폭 64px 레일에서 가로로 잘린다**. 계정 메뉴(`w-40`)가 정확히 그
   * 경계에서 사라졌던 문제다(`screens.md §3` ⚠️). 레일의 `glass`가 쓰는 `backdrop-filter`가
   * fixed 자손의 컨테이닝 블록을 만들어 `position: fixed`로도 못 빠져나온다.
   *
   * 누군가 툴팁을 레일 안 `absolute`로 되돌리면 여기서 깨진다.
   */
  it("★ 툴팁이 레일 밖에 그려진다 — overflow로 잘리지 않는다", async () => {
    renderNav();

    await userEvent.hover(within(nav()).getByRole("link", { name: "랭킹" }));

    const panel = within(tooltipRoot()).getByText("랭킹");
    expect(nav().contains(panel)).toBe(false);
  });

  /**
   * ★ 툴팁은 **이름을 만들지 않는다.** 링크의 접근 가능한 이름은 `sr-only`가 계속 갖고,
   * 패널은 접근성 트리에서 빠진다 — 이으면 "주식 주식"으로 두 번 읽힌다(`AGENTS.md §6`).
   */
  it("★ 툴팁이 링크의 이름을 덮거나 두 번 읽히게 하지 않는다", async () => {
    renderNav();

    const stocks = within(nav()).getByRole("link", { name: "주식" });
    await userEvent.hover(stocks);

    expect(stocks).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("tooltip")).toBeNull();
    // 이름은 그대로 하나다 — 이 조회가 깨지면 이름이 바뀐 것이다.
    expect(within(nav()).getByRole("link", { name: "주식" })).toBe(stocks);
  });

  it("계정 자리에도 이름이 뜬다", async () => {
    renderNav();

    await userEvent.hover(await screen.findByRole("button", { name: "계정 메뉴" }));
    expect(within(tooltipRoot()).getByText("계정 메뉴")).toBeInTheDocument();
  });
});

/**
 * 닉네임 미확정 사용자에게 랭킹은 잠긴다(001 FR-003). **왜 잠겼는지**를 알려 주는 자리다.
 */
describe("SideNav — 잠긴 항목은 이유를 말한다 (001 FR-003)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("랭킹이 링크가 아니게 되고 호버하면 이유가 뜬다", async () => {
    renderNav();

    await waitFor(() => expect(within(nav()).queryByRole("link", { name: /랭킹/ })).toBeNull());

    const locked = within(nav()).getByText(`랭킹 · ${LOCKED_HINT}`);
    await userEvent.hover(locked);

    expect(within(tooltipRoot()).getByText(`랭킹 · ${LOCKED_HINT}`)).toBeInTheDocument();
  });

  /**
   * ★ 이유는 **툴팁에만 있으면 안 된다.** 잠긴 항목은 `<span>`이라 포커스를 받지 못하므로
   * 키보드로는 툴팁에 닿을 방법이 아예 없다. 예전에 네이티브 `title`이 들고 있던 것이
   * 그래서 마우스 전용이었다 — 이제 `sr-only`가 항상 들고 있다.
   */
  it("★ 이유가 보조 기술에는 호버 없이도 있다 — title 속성이 아니다", async () => {
    renderNav();

    const locked = await within(nav()).findByText(`랭킹 · ${LOCKED_HINT}`);
    expect(locked).toHaveClass("sr-only");
    expect(locked.closest("[aria-disabled]")).not.toHaveAttribute("title");
  });
});

/**
 * 레일 맨 위는 **접고 펴는 토글**이다 (2026-09-14 오너 요청 · `screens.md §3` 내비).
 *
 * <p>2026-09-08부터 그 자리는 랜딩(`/`)으로 가는 브랜드 마크였다. 같은 요청에서 로그인한
 * 사람은 랜딩에 머물지 않게 되었으므로(`landing/SignedInRedirect`) 그 링크가 데려갈 곳이
 * 로그인 사용자에게는 이미 없다.
 *
 * <p><b>지키려는 것은 "펼치면 이름이 한 벌만 남는다"이다.</b> 접힌 레일에서 이름은 `sr-only`와
 * 툴팁이 나눠 갖고, 펼치면 버튼 안의 글자가 그 둘을 대신한다. 셋이 동시에 서면 접근 가능한
 * 이름이 "뉴스 뉴스"가 되고 커서를 올릴 때마다 같은 말이 옆에 한 번 더 뜬다(`AGENTS.md §6`).
 */
describe("SideNav — 접고 펴기 (2026-09-14)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("★ 맨 위는 랜딩으로 가는 링크가 아니라 토글 버튼이다", () => {
    renderNav();

    expect(within(nav()).queryByRole("link", { name: "펭귄밀크 홈" })).toBeNull();
    const toggle = within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("누르면 펼쳐지고 이름이 바뀐다 — 상태는 aria-expanded로도 전달된다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    const toggle = within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.open });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  /**
   * ★ **토글 버튼만 펼쳐도 글자를 내놓지 않는다** (2026-09-14 오너 요청 ②).
   *
   * <p>항목의 이름은 어디로 가는지를 말하지만 `사이드바 접기`는 방금 누른 것을 되풀이하는
   * 말이라 펼친 레일 맨 위에 한 줄을 차지할 값이 없다.
   */
  it("★ 펼쳐도 토글 버튼은 글자를 내놓지 않는다 — 이름은 `sr-only`에만 있다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    expect(within(nav()).getByText(RAIL_TOGGLE_LABEL.open)).toHaveClass("sr-only");
  });

  /**
   * ★ **툴팁도 뜨지 않는다** (2026-09-15 오너 요청 — *"버튼 토글시 사이드바 접기 문구를 없애라"*).
   *
   * <p>그전에는 이 버튼만 툴팁을 고정으로 켜 두어, 커서를 올릴 때마다 *"사이드바 접기"*가 옆에
   * 떴다. 아이콘이 이미 어느 방향으로 움직이는지를 말하고 있어(`PanelLeftClose`·
   * `PanelLeftOpen`) 그 말이 군더더기였다 — 항목의 툴팁과 달리 이 버튼은 <b>이름을 모를 수
   * 없는</b> 자리다.
   *
   * <p><b>`sr-only`는 그대로다</b>(위 단언). 그것이 이 버튼의 접근 가능한 이름이고, 지우면
   * 아이콘만 남아 보조 기술이 읽을 것이 없어진다(`AGENTS.md §6`).
   */
  it("★ 가리켜도 툴팁이 뜨지 않는다 — 아이콘이 이미 방향을 말한다", async () => {
    renderNav();

    const toggle = within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed });
    await userEvent.hover(toggle);

    expect(within(tooltipRoot()).queryByText(RAIL_TOGGLE_LABEL.closed)).toBeNull();
    // 이름은 사라지지 않았다 — 보조 기술은 그대로 받는다.
    expect(toggle).toHaveAccessibleName(RAIL_TOGGLE_LABEL.closed);
  });

  /**
   * ★ **레일의 세 영역이 같은 기하를 쓴다** (2026-09-15 오너 요청 — *"로그인처럼 버튼의 폭
   * 크기를 키워 달라"*).
   *
   * <p>접기 버튼은 40px 정사각이라 레일 맨 위에 <b>작은 조각 하나</b>가 떠 있었다. 아래 메뉴
   * 넷과 계정 칸은 모두 줄이어서 이 버튼만 다른 종류로 보였다. 이제 셋이 같은 줄(`RAIL_ROW`)과
   * 같은 아이콘 칸(`RAIL_ICON_SLOT`)을 쓰므로, 아이콘 중심이 왼쪽에서 32px에 나란히 선다.
   */
  it("★ 접기 버튼이 메뉴와 같은 줄 기하를 쓴다 — 작은 정사각이 아니다", () => {
    renderNav();

    const toggle = within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed });
    expect(toggle.className).toContain("w-full");
    // 40px 정사각으로 되돌아가면 이 단언이 잡는다.
    expect(toggle.className).not.toContain("size-10");
  });

  /**
   * ★★ **접는 동안 아이콘이 튀지 않는다** (2026-09-14 오너 보고).
   *
   * <p>처음에는 접힌 레일에만 가로 여백이 없고 항목이 `justify-center`로 가운데 섰다. 끝
   * 상태의 좌표는 양쪽 다 맞았는데도 <b>접는 동안 아이콘이 튀었다</b> — 폭만 시간을 두고
   * 줄어들고 여백과 정렬은 그 자리에서 바뀌므로, 아직 224px인 레일의 한가운데로 아이콘이
   * 먼저 뛴 다음 미끄러져 왔다.
   *
   * <p><b>그래서 줄의 기하가 두 모습에서 같아야 한다.</b> jsdom은 좌표를 재지 못하므로
   * 클래스 문자열을 그대로 비교한다 — 한쪽에만 `w-10`이나 `justify-center`가 붙는 순간 깨진다.
   */
  it("★★ 줄의 기하가 접힘·펼침에서 같다 — 다르면 접는 동안 아이콘이 튄다", async () => {
    renderNav();

    const closed = within(nav()).getByRole("link", { name: "주식" }).className;
    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));
    const opened = within(nav()).getByRole("link", { name: "주식" }).className;

    expect(opened).toBe(closed);
  });

  /**
   * ★★ **툴팁 상자가 줄의 폭을 먹지 않는다.**
   *
   * <p>`ui/Tooltip`은 트리거를 `inline-flex shrink-0`으로 감싸므로 줄의 `w-full`이 <b>자기를
   * 감싼 상자</b>를 가리키게 되고, 그 상자의 폭은 내용(아이콘 칸 40px)이 정한다. 그대로 두면
   * 접기 시작하는 순간 활성 항목의 파란 알약이 레일보다 먼저 40px로 주저앉아 한 번 툭 끊긴다.
   */
  it("★★ 접힌 줄을 감싼 툴팁 상자가 폭을 100%로 넘겨받는다", () => {
    renderNav();

    const row = within(nav()).getByRole("link", { name: "주식" });
    expect(row.parentElement?.className).toContain("inline-flex");
    expect(row.parentElement?.style.width).toBe("100%");
  });

  /**
   * ★★ **가로 여백은 레일이 아니라 안쪽 두 상자가 갖는다.**
   *
   * <p>여백이 아이콘 칸의 기준이므로 접힘·펼침에서 같아야 하고(그래야 아이콘 중심이 32px에
   * 고정된다), <b>레일 자신이 가지면 안 된다</b> — 활성 항목의 강조 막대는 레일의 왼쪽
   * 모서리에 붙어야 하는데 목록 상자가 `overflow-y-auto`라 그 상자 밖(음수 x)은 잘린다.
   */
  it("★★ 가로 여백을 안쪽 상자가 갖고, 접고 펴도 그대로다", async () => {
    renderNav();

    const list = () => within(nav()).getByRole("list").parentElement!;
    // 하단 칸은 레일의 마지막 자식이다 — 계정·로그인 중 어느 쪽이 서 있든 같은 상자다.
    const footer = () => nav().lastElementChild as HTMLElement;

    expect(nav().className).not.toContain("px-3");
    expect(list().className).toContain("px-3");

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    expect(nav().className).not.toContain("px-3");
    expect(list().className).toContain("px-3");
    expect(footer().className).toContain("px-3");
  });

  /**
   * ★★ **줄이 넘치는 것을 스스로 자른다** (2026-09-14 오너 보고 ②).
   *
   * <p>줄의 폭은 부모를 100%로 따라가지만 안에 든 것의 최소 폭은 그보다 크다 — 아이콘 칸 40px +
   * 간격 4px + 이름의 오른쪽 여백 12px = 56px이고 접힌 레일의 안쪽은 40px이다. 펼치기 시작하는
   * 순간(레일은 아직 64px인데 이름은 이미 흐름 안에 있다) 그 차이가 넘치고, 목록 상자가
   * `overflow-y-auto`라 다른 축도 `auto`로 계산되어 <b>가로 스크롤바가 나타난다.</b>
   */
  it("★★ 줄이 자기 안에서 자른다 — 없으면 펼치는 순간 가로 스크롤바가 뜬다", () => {
    renderNav();

    expect(within(nav()).getByRole("link", { name: "주식" }).className).toContain("overflow-hidden");
  });

  it("★ 접힌 레일에서 항목 이름은 눈에 보이지 않는다 — `sr-only`와 툴팁이 나눠 갖는다", () => {
    renderNav();

    expect(within(nav()).getByText("주식")).toHaveClass("sr-only");
  });

  it("★ 펼치면 그 이름이 버튼 안으로 들어온다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    const label = within(nav()).getByText("주식");
    expect(label).not.toHaveClass("sr-only");
    // 이름은 여전히 하나다 — `sr-only`를 남긴 채 글자를 더하면 "주식 주식"으로 읽힌다.
    expect(within(nav()).getByRole("link", { name: "주식" })).toContainElement(label);
  });

  it("★ 펼친 뒤에는 툴팁을 씌우지 않는다 — 같은 말이 눈에 두 번 선다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));
    await userEvent.hover(within(nav()).getByRole("link", { name: "주식" }));

    expect(within(tooltipRoot()).queryByText("주식")).toBeNull();
  });

  it("펼친 상태를 기억한다 — 화면을 옮길 때마다 다시 펴게 하지 않는다", async () => {
    const { unmount } = renderNav();
    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));
    unmount();

    // 저장한 값을 읽는 것은 모듈이 처음 평가될 때다. 여기서는 그 값이 실제로 적혔는지만 본다 —
    // 읽는 쪽까지 재려면 모듈을 다시 import해야 하고, 그러면 스토어가 둘이 된다.
    expect(window.localStorage.getItem("penguin:sidenav-open")).toBe("1");
  });

  /**
   * ★★ **하단 칸도 가운데로 정렬하지 않는다** (2026-09-14 오너 보고 ②).
   *
   * <p>`items-center`는 <b>지금 이 상자의 폭</b>을 기준으로 가운데를 잡는데, 접는 동안 그 폭이
   * 224에서 64로 줄어드는 중이라 동그라미가 레일 한가운데에서 32px까지 미끄러져 온다 —
   * 항목이 겪었던 것과 같은 문제다. 자리는 왼쪽에 붙은 40px 아이콘 칸이 잡는다.
   */
  it("★★ 하단 칸이 가운데 정렬을 쓰지 않는다 — 접는 동안 동그라미가 미끄러진다", () => {
    renderNav();

    const footer = nav().lastElementChild as HTMLElement;
    expect(footer.className).not.toContain("items-center");
  });

  /**
   * ★★ **접고 펴도 하단 칸의 높이가 같다** (2026-09-17 오너 보고 — *"토글할 때 푸터에서
   * 사용자 이름이 들어오며 푸터 높이가 달라지며 레이아웃이 깨진다"*).
   *
   * <p>접힌 쪽이 높이를 갖지 않던 동안에는 동그라미 40px이 그대로 칸의 높이였고, 펼치면
   * 컨트롤이 `h-12` 줄을 갖고 오므로 48px이 되었다. 레일은 세로 flex라 그 8px에 <b>구분선과
   * 그 위의 모든 것이 밀린다.</b>
   *
   * <p>높이를 주는 클래스를 두 모습에서 뽑아 맞대 본다 — 어느 요소가 그것을 갖는지는
   * 접힘·펼침이 다르므로(칸이냐 줄이냐) 특정 요소를 집지 않는다.
   */
  it("★★ 접힘과 펼침에서 하단 칸의 높이가 같다", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    const footerHeights = () =>
      [...(nav().lastElementChild as HTMLElement).querySelectorAll<HTMLElement>("*")]
        .flatMap((el) => el.className.split(" "))
        .filter((c) => /^h-\d+$/.test(c));

    const collapsed = footerHeights();
    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));
    const expanded = footerHeights();

    expect(collapsed).toEqual(expanded);
    // 높이를 주는 것이 하나는 있어야 한다 — 둘 다 비면 위 단언이 빈 배열끼리 통과한다.
    expect(collapsed.length).toBeGreaterThan(0);
  });

  it("★ 펼쳐도 계정 자리는 여전히 아바타를 갖는다 — 닉네임이 이름을 덮지 않는다", async () => {
    renderNav();
    await screen.findByRole("button", { name: "계정 메뉴" });

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    // `aria-label`을 그대로 두면 보이는 닉네임이 접근 가능한 이름에서 사라진다(`AGENTS.md §6`).
    // 설명이 값 **앞에** 오는지까지 본다 — 순서가 뒤집히면 닉네임이 설명처럼 읽힌다.
    const trigger = within(nav()).getByRole("button", { name: /계정 메뉴\s*펭귄/ });
    expect(trigger).toHaveTextContent("펭귄");
  });
});

/**
 * 화면 안내 입구 (001 FR-043 · 2026-09-17 오너 요청 — *"사이드바의 바디에 아래쪽, 푸터 바로 위"*).
 *
 * <p>여기서 지키는 것은 **자리**와 **하는 일** 둘이다. 자리를 잃으면 갈 곳이 있는 항목 넷과
 * 한 덩어리로 읽혀 <b>다섯 번째 메뉴</b>가 되고, 하는 일을 잃으면 눌러도 아무 일이 없는 줄이
 * 레일에 하나 서 있게 된다 — 둘 다 화면은 멀쩡해 보인다.
 */
describe("SideNav — 화면 안내 (001 FR-043)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    // 스토어는 모듈 싱글턴이라 앞 테스트에서 연 것이 다음으로 샌다.
    useTourStore.setState({ open: false, index: 0, run: 0 });
  });

  it("★ 누르면 화면 안내가 열린다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: TOUR_ENTRY_ITEM.label }));

    expect(useTourStore.getState().open).toBe(true);
  });

  /**
   * ★ **목록 안이 아니라 바디의 바닥이다.** 항목 넷은 갈 곳이 있고 이것은 지금 화면 위에
   * 안내를 연다 — 같은 목록에 이어 붙이면 그 차이가 보이지 않는다. 자리를 잡는 것은
   * `mt-auto`이고, 그것이 없으면 목록 바로 아래에 붙어 푸터와 멀어진다.
   */
  it("★ 항목 목록 밖, 바디의 맨 아래에 선다 — 푸터를 가르는 선 바로 위", () => {
    renderNav();

    const entry = within(nav()).getByRole("button", { name: TOUR_ENTRY_ITEM.label });
    const list = within(nav()).getByRole("list");
    const body = list.parentElement!;

    expect(list).not.toContainElement(entry);
    expect(body.lastElementChild).toContainElement(entry);
    expect((body.lastElementChild as HTMLElement).className).toContain("mt-auto");
  });

  it("★ 접힌 레일에서는 이름을 `sr-only`와 툴팁이 나눠 갖는다", async () => {
    renderNav();

    expect(within(nav()).getByText(TOUR_ENTRY_ITEM.label)).toHaveClass("sr-only");

    await userEvent.hover(within(nav()).getByRole("button", { name: TOUR_ENTRY_ITEM.label }));

    expect(await within(tooltipRoot()).findByText(TOUR_ENTRY_ITEM.label)).toBeInTheDocument();
  });

  it("펼치면 그 이름이 버튼 안으로 들어온다", async () => {
    renderNav();

    await userEvent.click(within(nav()).getByRole("button", { name: RAIL_TOGGLE_LABEL.closed }));

    expect(within(nav()).getByText(TOUR_ENTRY_ITEM.label)).not.toHaveClass("sr-only");
  });

  /**
   * ★ **묻는 자리가 이 줄을 가리킨다**(FR-043a). 표식을 지우면 저절로 열린 안내가 가리킬 것을
   * 잃고, 오버레이는 딤만 덮은 채 말풍선을 내지 못한다 — 그러면 `나중에`조차 없어서 처음 온
   * 방문자의 화면이 어두운 채로 남는다.
   */
  it("★ 묻는 자리가 찾을 표식을 갖는다", () => {
    renderNav();

    expect(within(nav()).getByRole("button", { name: TOUR_ENTRY_ITEM.label })).toHaveAttribute(
      "data-tour",
      TOUR_ENTRY_ITEM.tour,
    );
  });
});
