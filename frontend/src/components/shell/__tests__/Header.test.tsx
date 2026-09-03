import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/navigation은 라우터 컨텍스트를 요구한다. 헤더가 쓰는 것은 경로 하나뿐이라 그것만 준다.
const pathname = vi.hoisted(() => ({ current: "/" }));
// AccountMenu(T073)가 로그아웃 후 이동에 useRouter를 쓴다.
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

// SWR fetcher를 통째로 갈아끼운다 — fetch를 흉내 내는 것보다 경로별 응답이 분명하다.
const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

import { Header } from "../Header";

const FX = { rate: 1384.2, asOf: "2026-09-01T00:30:00Z", stale: false };

function walletWith(pnlKrw: number) {
  return {
    totalAssetKrw: 10_240_000,
    cashKrw: 240_000,
    stockKrw: 10_000_000,
    pnlKrw,
    pnlPct: 2.4,
    priceEffectKrw: pnlKrw,
    fxEffectKrw: 0,
    cashRatioPct: 2.3,
    fx: FX,
    asOf: "2026-09-01T00:30:00Z",
    positions: [],
  };
}

/** 쿼리 캐시를 테스트마다 새로 만든다. 공유하면 앞 테스트의 응답이 다음으로 샌다. */
function renderHeader() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Header />
    </QueryClientProvider>,
  );
}

/**
 * 지갑까지 도착한 자산 링크.
 * `auth/me` → (authenticated 확인) → `wallet` 워터폴이라 두 단계를 기다려야 한다.
 * findByTestId만 쓰면 자산 자리가 `―`인 로딩 상태를 잡아 버린다.
 */
async function findLoadedAsset() {
  const asset = await screen.findByTestId("header-asset");
  await waitFor(() => expect(asset.textContent).toMatch(/₩/));
  return asset;
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  pathname.current = "/";
  routes.map.set("/api/fx/usdkrw", FX);
});

describe("Header — 로그인 상태 (FR-010·011·012)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", walletWith(240_000));
  });

  it("페이지 탭은 뉴스·주식 둘뿐이고 현재 경로가 활성이다", async () => {
    pathname.current = "/stocks";
    renderHeader();

    const nav = screen.getByRole("navigation", { name: "전역" });
    expect(within(nav).getByRole("link", { name: "뉴스" })).toHaveAttribute("href", "/");
    const stocks = within(nav).getByRole("link", { name: "주식" });
    expect(stocks).toHaveAttribute("href", "/stocks");
    expect(stocks).toHaveAttribute("aria-current", "page");
    expect(within(nav).queryByRole("link", { name: "포트폴리오" })).toBeNull();
  });

  it("토픽 레포트에서도 뉴스 탭이 활성이다 — 레포트는 뉴스 섹션이다 (005 FR-017)", async () => {
    // 레포트는 주소만으로 열리므로(002 차트 핀·006 검색이 그리로 들어온다) 탭 밖 경로가 생긴다.
    // 처리하지 않으면 aria-current가 통째로 사라져 스크린리더 사용자가 섹션을 잃는다.
    pathname.current = "/topics/42";
    renderHeader();

    const nav = screen.getByRole("navigation", { name: "전역" });
    expect(within(nav).getByRole("link", { name: "뉴스" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "주식" })).not.toHaveAttribute("aria-current");
  });

  it("총 평가자산을 원화로 보여주고 클릭하면 지갑으로 간다", async () => {
    renderHeader();
    const asset = await findLoadedAsset();
    expect(asset).toHaveTextContent("₩10,240,000");
    expect(asset).toHaveAttribute("href", "/wallet");
    // 달러 표기는 헤더에 없다 — 기준 통화는 KRW 하나다(FR-011).
    expect(asset.textContent).not.toMatch(/\$|USD/);
  });

  it("손익이 이익이면 emerald", async () => {
    renderHeader();
    const asset = await findLoadedAsset();
    expect(asset.className).toContain("text-neon-emerald");
    expect(asset.className).not.toContain("text-neon-pink");
  });

  it("손익이 손실이면 pink", async () => {
    routes.map.set("/api/wallet", walletWith(-8_400));
    renderHeader();
    const asset = await findLoadedAsset();
    expect(asset.className).toContain("text-neon-pink");
  });

  it("환율이 stale이면 자산 옆에 경고가 붙는다 (FR-019)", async () => {
    routes.map.set("/api/fx/usdkrw", { ...FX, stale: true });
    renderHeader();
    expect(await screen.findByLabelText(/환율 정보가 지연/)).toBeInTheDocument();
  });

  it("환율이 정상이면 경고가 없다", async () => {
    renderHeader();
    await findLoadedAsset();
    expect(screen.queryByLabelText(/환율 정보가 지연/)).toBeNull();
  });

  it("지갑을 못 불러오면 초록(이익)으로 물들이지 않는다", async () => {
    routes.map.delete("/api/wallet");
    renderHeader();
    const asset = await screen.findByTestId("header-asset");
    // 호출이 실제로 일어나고 실패했는지까지 확인한다 — 렌더만 보면 로딩 중과 구분이 안 된다.
    await waitFor(() => expect(routes.called).toContain("/api/wallet"));
    expect(asset).toHaveTextContent("―");
    expect(asset.className).toContain("text-ink-dim");
    expect(asset.className).not.toContain("text-neon-emerald");
  });

  it("스크린리더가 금액을 그대로 읽는다 — aria-label로 덮지 않는다", async () => {
    renderHeader();
    const asset = await findLoadedAsset();
    // 링크 이름에 금액이 들어 있어야 한다. aria-label을 걸면 여기서 금액이 사라진다.
    expect(asset).toHaveAccessibleName(expect.stringContaining("10,240,000"));
    expect(asset).toHaveAccessibleName(expect.stringContaining("총 평가자산"));
  });

  it("랭킹 버튼이 있다", async () => {
    renderHeader();
    expect(screen.getByRole("link", { name: "랭킹" })).toHaveAttribute("href", "/ranking");
  });
});

describe("Header — 비로그인 (FR-012)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  });

  it("자산 자리에 로그인 버튼이 뜨고 returnTo에 현재 경로가 담긴다", async () => {
    pathname.current = "/stocks";
    renderHeader();
    const login = await screen.findByRole("link", { name: "로그인" });
    expect(login).toHaveAttribute(
      "href",
      "/oauth2/authorization/google?returnTo=%2Fstocks",
    );
    expect(screen.queryByTestId("header-asset")).toBeNull();
  });

  it("비로그인이면 /api/wallet을 부르지 않는다 — 부르면 401이 로그인 다이얼로그를 띄운다", async () => {
    renderHeader();
    await screen.findByRole("link", { name: "로그인" });
    // 렌더 결과가 아니라 실제 호출 목록을 본다. 비로그인이면 자산은 어차피 안 뜨므로
    // 화면만 확인하면 가드를 지워도 초록불이 켜진다 — 그건 회귀를 못 잡는 테스트다.
    expect(routes.called).toContain("/api/auth/me");
    expect(routes.called).not.toContain("/api/wallet");
  });

  it("returnTo에 쿼리스트링도 담긴다", async () => {
    pathname.current = "/stocks";
    // 한글 쿼리는 location.search가 이미 퍼센트 인코딩해 돌려주므로 여기서는 ASCII로 본다.
    window.history.replaceState({}, "", "/stocks?sector=semis&page=2");
    renderHeader();
    const login = await screen.findByRole("link", { name: "로그인" });
    const returnTo = new URL(login.getAttribute("href")!, "http://x").searchParams.get("returnTo");
    expect(returnTo).toBe("/stocks?sector=semis&page=2");
    window.history.replaceState({}, "", "/");
  });
});

/**
 * 구글 인증은 마쳤지만 닉네임이 없는 상태(ROLE_PENDING). 배포에서 무한 리다이렉트를 낸 자리다.
 *
 * <p>이 사람은 `authenticated: true`인데 <b>지갑이 아직 없다</b> — 지갑은 닉네임 확정 순간에
 * 생긴다(FR-024). 그래서 `/api/wallet`은 반드시 403 NICKNAME_REQUIRED가 나고,
 * client.ts가 그 코드를 보면 닉네임 화면으로 하드 내비게이션한다.
 * 닉네임 화면에도 이 헤더가 있으므로, 부르는 순간 화면이 다시 뜨고 또 부르고를 무한 반복하며
 * returnTo가 한 겹씩 쌓인다(URL 길이가 매번 두 배).
 */
describe("Header — 닉네임 미확정 (FR-003)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: null,
    });
    // 부르면 나올 응답을 일부러 넣어 둔다 — 안 부르는 것이 통과 조건이므로
    // 404로 실패해서 통과하는 가짜 초록불을 막는다.
    routes.map.set("/api/wallet", walletWith(0));
  });

  it("닉네임 미확정이면 /api/wallet을 부르지 않는다 — 부르면 403이 무한 리다이렉트를 만든다", async () => {
    pathname.current = "/onboarding/nickname";
    renderHeader();

    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));
    // auth/me가 끝난 뒤 지갑을 부를 틈을 준다. 곧바로 단언하면 아직 안 부른 것과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/fx/usdkrw"));
    expect(routes.called).not.toContain("/api/wallet");
  });
});

describe("Header — 모드 토글 (FR-010)", () => {
  it("실시간/과거 같은 모드 전환 요소가 없다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", walletWith(0));
    renderHeader();
    await findLoadedAsset();

    expect(screen.queryByRole("switch")).toBeNull();
    for (const label of [/과거/, /실시간/, /모드/]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });
});
