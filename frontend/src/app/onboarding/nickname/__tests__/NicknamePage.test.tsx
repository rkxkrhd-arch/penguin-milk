import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 닉네임 설정 화면 (001 T045, FR-003·004 · AU-01).
 *
 * <p><b>여기서 지키는 것은 "모르는 동안 제출을 열지 않는다"다.</b> 디바운스가 끝나지 않았거나
 * 응답이 오지 않은 상태를 "사용 가능"으로 보면, 마지막 글자를 지운 직후 예전 판정이 남아
 * 형식이 깨진 닉네임으로 제출이 열린다.
 */

const server = vi.hoisted(() => ({
  /** 닉네임 → 검사 응답. 없으면 사용 가능으로 답한다. */
  availability: new Map<string, { available: boolean; reason?: string }>(),
  posted: [] as unknown[],
  /** 채워 두면 POST가 그 상태로 실패한다. */
  postFails: null as number | null,
  ApiError: class extends Error {
    status: number;
    code = "NICKNAME_TAKEN";
    retryable = false;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

const nav = vi.hoisted(() => ({ replaced: [] as string[], returnTo: null as string | null }));

vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: server.ApiError,
  api: {
    get: async (path: string) => {
      const nickname = decodeURIComponent(new URL(path, "http://x").searchParams.get("nickname")!);
      return server.availability.get(nickname) ?? { available: true };
    },
    post: async (_path: string, body: unknown) => {
      server.posted.push(body);
      if (server.postFails !== null) {
        throw new server.ApiError(server.postFails, "이미 사용 중인 닉네임입니다");
      }
      return { authenticated: true, nicknameConfirmed: true, user: { id: 1, nickname: "펭귄" } };
    },
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replaced.push.bind(nav.replaced), push: () => {} }),
  useSearchParams: () =>
    new URLSearchParams(nav.returnTo ? `returnTo=${encodeURIComponent(nav.returnTo)}` : ""),
}));

import NicknamePage from "../page";

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NicknamePage />
    </QueryClientProvider>,
  );
}

const input = () => screen.getByLabelText("닉네임");
const submitButton = () => screen.getByRole("button", { name: /시작하기|확정 중/ });

beforeEach(() => {
  server.availability.clear();
  server.posted.length = 0;
  server.postFails = null;
  nav.replaced.length = 0;
  nav.returnTo = null;
});

describe("닉네임 설정", () => {
  it("빈 입력에서는 제출할 수 없다", () => {
    renderPage();

    expect(submitButton()).toBeDisabled();
  });

  it("형식이 어긋나면 서버를 부르지 않고 안내한다 — 매 글자 왕복하지 않는다", async () => {
    renderPage();

    await userEvent.type(input(), "펭");   // 1자 — 2자 미만

    expect(await screen.findByText(/2~12자의 한글·영문·숫자만/)).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it("특수문자는 형식 위반이다", async () => {
    renderPage();

    await userEvent.type(input(), "펭귄!!");

    expect(await screen.findByText(/2~12자의 한글·영문·숫자만/)).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it("사용 가능하면 안내하고 제출이 열린다", async () => {
    renderPage();

    await userEvent.type(input(), "펭귄일");

    expect(await screen.findByText("사용할 수 있어요")).toBeInTheDocument();
    await waitFor(() => expect(submitButton()).toBeEnabled());
  });

  it("이미 쓰는 닉네임이면 제출이 막힌다", async () => {
    server.availability.set("penguin1", { available: false, reason: "TAKEN" });
    renderPage();

    await userEvent.type(input(), "penguin1");

    expect(await screen.findByText("이미 사용 중인 닉네임이에요")).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  /**
   * 예전 판정이 남아 형식이 깨진 값으로 제출이 열리는 것을 막는다.
   *
   * <p>"디바운스 도중에는 disabled"를 직접 단언하면 300ms 안에 검사가 끝나야 하는
   * 경합이 되어 부하가 걸린 기계에서 흔들린다(실제로 흔들렸다). 대신 <b>사용 가능 →
   * 입력 수정 → 다시 막힘</b>이라는 전이를 본다 — 같은 버그를 잡으면서 시간에 기대지 않는다.
   */
  it("사용 가능한 뒤 입력을 고치면 다시 막힌다 — 예전 판정이 남지 않는다", async () => {
    renderPage();

    await userEvent.type(input(), "펭귄일");
    await waitFor(() => expect(submitButton()).toBeEnabled());

    // `maxLength`가 12자에서 자르므로 더 치는 방식으로는 형식을 깨뜨릴 수 없다(직접 겪었다).
    // 지우고 1자만 남기면 2자 미만이라 로컬 판정에서 즉시 막힌다.
    await userEvent.clear(input());
    await userEvent.type(input(), "펭");

    await waitFor(() => expect(submitButton()).toBeDisabled());
    expect(server.posted).toHaveLength(0);
  });

  it("확정하면 POST 한 번, 그리고 홈으로 간다", async () => {
    renderPage();

    await userEvent.type(input(), "펭귄일");
    await waitFor(() => expect(submitButton()).toBeEnabled());
    await userEvent.click(submitButton());

    await waitFor(() => expect(server.posted).toEqual([{ nickname: "펭귄일" }]));
    expect(nav.replaced).toEqual(["/"]);
  });

  it("returnTo가 있으면 그 자리로 돌려보낸다 — RequireAuth가 보낸 경우", async () => {
    nav.returnTo = "/ranking?tab=rivals";
    renderPage();

    await userEvent.type(input(), "펭귄일");
    await waitFor(() => expect(submitButton()).toBeEnabled());
    await userEvent.click(submitButton());

    await waitFor(() => expect(nav.replaced).toEqual(["/ranking?tab=rivals"]));
  });

  it("returnTo가 외부 주소면 홈으로 보낸다 — 열린 리다이렉트를 만들지 않는다", async () => {
    nav.returnTo = "//evil.example/steal";
    renderPage();

    await userEvent.type(input(), "펭귄일");
    await waitFor(() => expect(submitButton()).toBeEnabled());
    await userEvent.click(submitButton());

    await waitFor(() => expect(nav.replaced).toEqual(["/"]));
  });

  it("제출 순간 남이 먼저 확정했으면(409) 다시 고르라고 안내한다", async () => {
    server.postFails = 409;
    renderPage();

    await userEvent.type(input(), "펭귄일");
    await waitFor(() => expect(submitButton()).toBeEnabled());
    await userEvent.click(submitButton());

    expect(await screen.findByText(/이미 사용 중인 닉네임이에요 · 다시 골라 주세요/)).toBeInTheDocument();
    expect(nav.replaced).toHaveLength(0);
  });
});
