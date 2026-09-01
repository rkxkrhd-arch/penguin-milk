import { render, screen, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/navigation은 라우터 컨텍스트를 요구한다. 헤더가 쓰는 것은 경로 하나뿐이라 그것만 준다.
const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

// SWR fetcher를 통째로 갈아끼운다 — fetch를 흉내 내는 것보다 경로별 응답이 분명하다.
const routes = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  api: {
    get: async (path: string) => {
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

/** SWR 캐시는 모듈 전역이다. provider를 새로 주지 않으면 앞 테스트의 응답이 다음 테스트로 샌다. */
function renderHeader() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Header />
    </SWRConfig>,
  );
}

beforeEach(() => {
  routes.map.clear();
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

  it("총 평가자산을 원화로 보여주고 클릭하면 지갑으로 간다", async () => {
    renderHeader();
    const asset = await screen.findByTestId("header-asset");
    expect(asset).toHaveTextContent("₩10,240,000");
    expect(asset).toHaveAttribute("href", "/wallet");
    // 달러 표기는 헤더에 없다 — 기준 통화는 KRW 하나다(FR-011).
    expect(asset.textContent).not.toMatch(/\$|USD/);
  });

  it("손익이 이익이면 emerald", async () => {
    renderHeader();
    const asset = await screen.findByTestId("header-asset");
    expect(asset.className).toContain("text-neon-emerald");
    expect(asset.className).not.toContain("text-neon-pink");
  });

  it("손익이 손실이면 pink", async () => {
    routes.map.set("/api/wallet", walletWith(-8_400));
    renderHeader();
    const asset = await screen.findByTestId("header-asset");
    expect(asset.className).toContain("text-neon-pink");
  });

  it("환율이 stale이면 자산 옆에 경고가 붙는다 (FR-019)", async () => {
    routes.map.set("/api/fx/usdkrw", { ...FX, stale: true });
    renderHeader();
    expect(await screen.findByLabelText(/환율 정보가 지연/)).toBeInTheDocument();
  });

  it("환율이 정상이면 경고가 없다", async () => {
    renderHeader();
    await screen.findByTestId("header-asset");
    expect(screen.queryByLabelText(/환율 정보가 지연/)).toBeNull();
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
    // 지갑 응답을 등록하지 않았으므로, 불렀다면 fetcher가 throw하고 자산이 렌더될 일이 없다.
    expect(screen.queryByTestId("header-asset")).toBeNull();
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
    await screen.findByTestId("header-asset");

    expect(screen.queryByRole("switch")).toBeNull();
    for (const label of [/과거/, /실시간/, /모드/]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });
});
