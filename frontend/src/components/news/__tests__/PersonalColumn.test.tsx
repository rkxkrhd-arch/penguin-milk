import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 지구본 우측 개인 정보 열 (001 FR-007·011·029).
 *
 * ⚠️ **가드는 "무엇이 보이나"가 아니라 "무엇을 불렀나"로 지킨다**(`AGENTS.md §9`).
 * 비로그인에게 금액이 안 보이는 것은 어차피 그릴 값이 없어서이기도 하므로, 렌더만 확인하면
 * 가드를 지워도 초록불이 켜진다. 001 `Header.test.tsx`가 지키던 두 가드가 여기로 왔다.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/news",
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

import { PersonalColumn } from "../PersonalColumn";
import { SIGN_IN_PROMPT } from "../SignInPromptCard";

const FX = { rate: 1384.2, asOf: "2026-09-01T00:30:00Z", stale: false };

function walletWith(overrides: Record<string, unknown> = {}) {
  return {
    totalAssetKrw: 10_240_000,
    cashKrw: 7_900_000,
    stockKrw: 2_340_000,
    pnlKrw: 240_000,
    pnlPct: 2.4,
    priceEffectKrw: 228_000,
    fxEffectKrw: 12_000,
    cashRatioPct: 77,
    fx: FX,
    asOf: "2026-09-01T05:30:00Z",
    positions: [],
    ...overrides,
  };
}

function position(id: number, name: string, valueKrw: number, pnlKrw: number) {
  return {
    company: { id, code: `C${id}`, name, industry: "semiconductor", currency: "KRW" },
    qty: 3,
    avgPriceLocal: 1000,
    avgFxRate: 1,
    priceLocal: 1200,
    valueKrw,
    pnlKrw,
    pnlPct: 3.4,
    priceEffectKrw: pnlKrw,
    fxEffectKrw: 0,
    weightPct: 20,
  };
}

function rankingRow(rank: number, nickname: string, returnPct: number, isMe = false) {
  return {
    rank,
    userId: rank * 10,
    nickname,
    totalAssetKrw: 10_000_000 - rank,
    returnPct,
    checkRatePct: 40,
    isRival: false,
    isMe,
  };
}

const RANKING = {
  tab: "all",
  updatedAt: "2026-09-01T05:30:00Z",
  fx: FX,
  total: 340,
  rivalCount: 0,
  me: rankingRow(12, "펭귄", 2.4, true),
  items: [rankingRow(1, "펭귄왕", 23.4), rankingRow(2, "물범", 11.2), rankingRow(3, "범고래", -3.1)],
  nextCursor: "next-page",
};

function renderColumn() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PersonalColumn />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
});

describe("PersonalColumn — 비로그인 (005 FR-026 · 001 FR-007)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    // 부르면 나올 응답을 일부러 넣어 둔다 — 404로 실패해서 통과하는 가짜 초록불을 막는다.
    routes.map.set("/api/wallet", walletWith());
    routes.map.set("/api/ranking?tab=all&limit=3", RANKING);
  });

  it("★ /api/wallet을 부르지 않는다 — 401이 로그인 다이얼로그를 띄운다 (001 FR-007)", async () => {
    renderColumn();
    await screen.findByText(SIGN_IN_PROMPT);

    expect(routes.called).toContain("/api/auth/me");
    expect(routes.called).not.toContain("/api/wallet");
  });

  /**
   * ★ **랭킹은 부른다** (2026-09-15 오너 요청). 순위표가 비로그인에게 열려 있으므로
   * (004 FR-005 개정 · AU-06) 이 조회는 200을 받고 `me`만 `null`이다.
   *
   * <p>⚠️ <b>그 계약이 다시 닫히면 401이 돌아오고 `client.ts`가 로그인 다이얼로그를 띄운다.</b>
   * 아무것도 누르지 않은 사용자에게 그게 뜨는 것이 001 FR-007이 막으려는 상황이고, 2026-09-15
   * 아침에 실제로 그렇게 나갔다가 되돌린 자리다. 지갑과 달리 <b>부르는 것이 맞다</b>는 판단을
   * 여기 단언으로 남긴다 — 누가 다시 막으면 이 테스트가 그 판단을 먼저 보게 한다.
   */
  it("★ 랭킹은 부른다 — 순위표는 비로그인에게 열려 있다 (004 FR-005 개정)", async () => {
    renderColumn();
    await screen.findByText(SIGN_IN_PROMPT);

    await waitFor(() =>
      expect(routes.called.some((p) => p.startsWith("/api/ranking"))).toBe(true),
    );
  });

  it("열이 사라지지 않고 안내 카드가 자리를 지킨다 (005 FR-026)", async () => {
    renderColumn();

    // 열이 통째로 사라지면 지구본이 좌측으로 치우친다 — 005 FR-026의 예외다.
    const login = await screen.findByRole("link", { name: "Google로 계속하기" });
    expect(login.getAttribute("href")).toContain("/oauth2/authorization/google");
  });

  /** 상위 셋이 카드에 실제로 선다 — 부르기만 하고 그리지 않으면 자리가 빈다. */
  it("인기 투자자 상위 셋이 보인다", async () => {
    renderColumn();

    expect(await screen.findByText("랭킹")).toBeInTheDocument();
  });
});

/**
 * 구글 인증은 마쳤지만 닉네임이 없는 상태. 이 사람에게는 지갑이 아직 없다(001 FR-024).
 * 부르면 403 NICKNAME_REQUIRED가 나고 `client.ts`가 닉네임 화면으로 하드 내비게이션한다.
 */
describe("PersonalColumn — 닉네임 미확정 (005 FR-026 · 001 FR-007)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", { authenticated: true, nicknameConfirmed: false, user: null });
    routes.map.set("/api/wallet", walletWith());
    routes.map.set("/api/ranking?tab=all&limit=3", RANKING);
  });

  it("★ /api/wallet을 부르지 않는다 — 403이 무한 리다이렉트를 만든다 (001 FR-003)", async () => {
    renderColumn();
    await screen.findByText(/닉네임을 정하면 지갑이 만들어지고/);

    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));
    expect(routes.called).not.toContain("/api/wallet");
    // 랭킹도 403 `NICKNAME_REQUIRED`가 난다 — 닉네임 화면으로 하드 내비게이션한다.
    expect(routes.called.some((p) => p.startsWith("/api/ranking"))).toBe(false);
  });

  it("닉네임 화면으로 가는 길을 준다", async () => {
    renderColumn();
    expect(await screen.findByRole("link", { name: "닉네임 정하러 가기" })).toHaveAttribute(
      "href",
      "/onboarding/nickname",
    );
  });
});

describe("PersonalColumn — 로그인 (001 FR-011)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
  });

  it("총 평가자산을 원화로 그리고 지갑으로 간다", async () => {
    routes.map.set("/api/wallet", walletWith());
    renderColumn();

    const link = await screen.findByRole("link", { name: /총 평가자산/ });
    expect(link).toHaveTextContent("₩10,240,000");
    expect(link).toHaveAttribute("href", "/portfolio/me");
    // 기준 통화는 KRW 하나다 — 달러를 병기하지 않는다(001 FR-011).
    expect(link.textContent).not.toMatch(/\$|USD/);
  });

  it("금액이 스크린리더에서 사라지지 않는다 — aria-label로 덮지 않는다 (AGENTS §6)", async () => {
    routes.map.set("/api/wallet", walletWith());
    renderColumn();

    const link = await screen.findByRole("link", { name: /총 평가자산/ });
    expect(link).toHaveAccessibleName(expect.stringContaining("10,240,000"));
  });

  it("환율 효과를 별도 줄로 보인다 (S10과 같은 규칙)", async () => {
    routes.map.set("/api/wallet", walletWith());
    renderColumn();

    expect(await screen.findByText(/환율 효과/)).toHaveTextContent("+₩12,000");
  });

  it("보유가 없으면 보유 종목 카드를 통째로 숨긴다 (001 FR-011)", async () => {
    routes.map.set("/api/wallet", walletWith({ positions: [] }));
    renderColumn();

    await screen.findByRole("link", { name: /총 평가자산/ });
    expect(screen.queryByText("보유 종목")).toBeNull();
  });

  it("보유가 넷이면 평가액 상위 셋만 보이고 나머지는 지갑으로 보낸다 (001 FR-011)", async () => {
    routes.map.set(
      "/api/wallet",
      walletWith({
        positions: [
          position(1, "가나전자", 1_000_000, 10_000),
          position(2, "다라화학", 4_000_000, -5_000),
          position(3, "마바바이오", 3_000_000, 0),
          position(4, "사아소재", 2_000_000, 7_000),
        ],
      }),
    );
    renderColumn();

    await screen.findByText("보유 종목");
    // 평가액 내림차순이다 — 서버가 준 순서를 그대로 쓰지 않는다.
    expect(screen.getByText("다라화학")).toBeInTheDocument();
    expect(screen.getByText("마바바이오")).toBeInTheDocument();
    expect(screen.getByText("사아소재")).toBeInTheDocument();
    expect(screen.queryByText("가나전자")).toBeNull();
    expect(screen.getByRole("link", { name: "1종목 더 보기" })).toHaveAttribute("href", "/portfolio/me");
  });

  it("조회가 실패하면 그 카드 자리에만 재시도가 선다 (001 FR-029)", async () => {
    routes.map.delete("/api/wallet");
    renderColumn();

    // 호출이 실제로 일어나고 실패했는지까지 본다 — 렌더만 보면 로딩 중과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/wallet"));
    expect(await screen.findByText(/일시적으로 불러올 수 없습니다/)).toBeInTheDocument();
    // 전역 오버레이로 알리지 않는다.
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("도착 전에 그럴듯한 금액을 먼저 그리지 않는다 (AGENTS §3)", async () => {
    routes.map.set("/api/wallet", walletWith());
    renderColumn();

    // 인증이 끝나기 전에는 안내 카드도 금액도 없다.
    expect(screen.queryByText(SIGN_IN_PROMPT)).toBeNull();
    expect(screen.queryByText(/₩/)).toBeNull();

    await screen.findByRole("link", { name: /총 평가자산/ });
  });
});

/**
 * 랭킹 미리보기 (`RankingPreviewCard` · 004 FR-001~004·014).
 *
 * ⚠️ **이 카드는 우측 열의 세 번째다.** 좌측(시장)이 아니라 여기 있는 이유는 답하는 질문이
 * *"남들은 어떤가"*가 아니라 *"내 돈이 몇 번째인가"*이기 때문이다 — 그래서 **내 줄이 반드시
 * 보이는지**를 단언한다. 상위 셋만 남아도 "랭킹이 보인다"로는 똑같아 보인다.
 */
describe("PersonalColumn — 랭킹 미리보기 (004 FR-001~004)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", walletWith());
    routes.map.set("/api/ranking?tab=all&limit=3", RANKING);
  });

  it("상위 셋과 전체 인원을 보인다", async () => {
    renderColumn();

    expect(await screen.findByText("랭킹")).toBeInTheDocument();
    expect(screen.getByText("340명")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /펭귄왕/ })).toHaveAttribute("href", "/portfolio/10");
  });

  it("★ 상위 셋 밖이어도 내 줄이 붙는다 — 없으면 남의 성적표다", async () => {
    renderColumn();

    const mine = await screen.findByRole("link", { name: /내 순위/ });
    expect(mine).toHaveTextContent("#12");
    expect(mine).toHaveTextContent("+2.40%");
  });

  it("★ 내가 상위 셋 안이면 두 번 그리지 않는다", async () => {
    routes.map.set("/api/ranking?tab=all&limit=3", {
      ...RANKING,
      me: rankingRow(2, "물범", 11.2, true),
      items: [rankingRow(1, "펭귄왕", 23.4), rankingRow(2, "물범", 11.2, true), rankingRow(3, "범고래", -3.1)],
    });
    renderColumn();

    await screen.findByText("랭킹");
    expect(screen.getAllByText("물범")).toHaveLength(1);
  });

  /**
   * ⚠️ **지웠다는 사실 자체를 단언한다.** 익숙한 문구라 이유를 모르는 사람이 "빠졌네" 하고
   * 되살리기 쉽다. 001 FR-014는 그 문구를 **랭킹 화면에** 요구하고 여기는 S1이다
   * (2026-09-08 오너 결정) — 문구가 붙는 자리로는 헤더의 `전체 랭킹 보기`가 데려간다.
   */
  it("★ 면책 문구를 두지 않는다 — 미리보기라 전체 랭킹 화면이 그 자리다", async () => {
    renderColumn();
    await screen.findByText("랭킹");

    expect(screen.queryByText("모의 투자 성적이며 실제 수익과 무관합니다")).toBeNull();
  });

  it("전체 랭킹으로 가는 길을 헤더 우측에 둔다", async () => {
    renderColumn();

    const link = await screen.findByRole("link", { name: "전체 랭킹 보기" });
    expect(link).toHaveAttribute("href", "/ranking");
    // 목록 아래가 아니라 **헤더 안**이다 — 카드 길이와 무관하게 자리가 같아야 한다.
    expect(link.closest("header")).not.toBeNull();
  });

  it("★ 조회가 실패하면 카드째 사라진다 — 지갑 옆에 두 번째 오류 상자를 세우지 않는다", async () => {
    routes.map.delete("/api/ranking?tab=all&limit=3");
    renderColumn();

    await waitFor(() => expect(routes.called).toContain("/api/ranking?tab=all&limit=3"));
    // 지갑은 살아 있어야 한다 — 미리보기 하나가 죽었다고 내 자산이 사라지면 안 된다.
    expect(await screen.findByRole("link", { name: /총 평가자산/ })).toBeInTheDocument();
    expect(screen.queryByText("랭킹")).toBeNull();
    expect(screen.queryByText(/일시적으로 불러올 수 없습니다/)).toBeNull();
  });
});
