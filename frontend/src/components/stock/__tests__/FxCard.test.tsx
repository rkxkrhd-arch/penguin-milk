import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 기준환율 카드 (2026-09-16 요청 · `FxCard`).
 *
 * <p>여기서 지키는 것은 둘이다. **값이 라벨보다 눈에 띄고**, **지연일 때 그 사실이 카드 안에
 * 줄로 들어온다.** 뒤엣것이 이 카드를 만든 이유의 절반이다 — 예전에는 값 옆에 붙는 배지여서
 * 280px 폭에서 줄이 접히면 경고가 숫자 사이에 끼어 눈에 걸리지 않았다.
 */
const fx = vi.hoisted(() => ({
  body: { rate: 1384.2, asOf: "2026-09-16T02:00:00Z", stale: false } as Record<string, unknown>,
  fail: false,
}));
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = true;
  }
  return {
    ApiError,
    api: {
      get: async () => {
        if (fx.fail) throw new ApiError("boom");
        return fx.body;
      },
    },
  };
});

import { FxCard } from "../FxCard";

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <FxCard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fx.body = { rate: 1384.2, asOf: "2026-09-16T02:00:00Z", stale: false };
  fx.fail = false;
});

describe("기준환율 카드", () => {
  it("환율과 고시 시각을 그린다", async () => {
    renderCard();

    expect(await screen.findByText("₩1,384.20")).toBeInTheDocument();
    expect(screen.getByText("오늘의 기준환율")).toBeInTheDocument();
    expect(screen.getByText(/고시/)).toBeInTheDocument();
  });

  /**
   * ★ **값이 라벨보다 눈에 띈다.** 라벨은 3급 그대로(`text-xs`·`ink-faint`)이고 값만 올렸다.
   * 둘이 같은 급이면 카드를 따로 만든 뜻이 없다.
   */
  it("값이 두 줄 높이로 서고 라벨보다 크다", async () => {
    renderCard();

    const value = await screen.findByText("₩1,384.20");
    // 높이는 `leading`이 정한다 — 라벨 + 고시 시각 두 줄을 합친 38px이다.
    // 글자는 24px이고 줄 상자만 38px이다 — 값이 커지면 라벨이 두 줄로 접힌다.
    expect(value.className).toContain("text-[24px]");
    expect(value.className).toContain("leading-[38px]");
    expect(value.className).toContain("font-bold");
    expect(screen.getByText("오늘의 기준환율").className).toContain("text-xs");
  });

  /**
   * ★ 지연이면 카드 안에 그 사실이 **제 줄로** 들어온다(FR-019).
   *
   * 문구는 `StaleFxBadge`가 소유한다 — 여기서 다시 타이핑하면 같은 상태를 두 곳이 다른 말로
   * 설명하게 된다.
   */
  it("환율이 지연 중이면 카드가 그 사실을 말한다", async () => {
    fx.body = { rate: 1384.2, asOf: "2026-09-16T02:00:00Z", stale: true };
    renderCard();

    expect(await screen.findByText("환율 정보가 지연되고 있습니다")).toBeInTheDocument();
  });

  it("지연이 아니면 경고를 띄우지 않는다", async () => {
    renderCard();

    await screen.findByText("₩1,384.20");
    expect(screen.queryByText("환율 정보가 지연되고 있습니다")).toBeNull();
  });

  /** 환율을 한 번도 못 받았으면 상수 문구를 쓴다 — 금액 자리와 같은 말이어야 한다(T056). */
  it("환율을 못 받으면 상수 문구가 온다", async () => {
    fx.fail = true;
    renderCard();

    await waitFor(() => expect(screen.getByText("환율 정보 없음")).toBeInTheDocument());
  });
});
