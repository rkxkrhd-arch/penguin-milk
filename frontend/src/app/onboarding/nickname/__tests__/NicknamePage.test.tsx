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
 *
 * <p><b>그리고 경품 이벤트 경고가 막지 않는지</b>(2026-09-08 오너 결정). 형식이 어긋나도
 * 확정은 열려 있어야 한다 — 여기서 닫히면 이벤트에 참여하지 않는 사용자가 가입을 못 한다.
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

/** 이벤트 형식(`[지역]_[반]_[이름]`) — 경고 없이 바로 확정되는 값이다. */
const EVENT_NICKNAME = "부울경_4반_우재현";
/** 이벤트 형식이 아닌 값 — 확정 전에 경고를 한 번 받는다. */
const PLAIN_NICKNAME = "펭귄일";

/**
 * 지금 보이는 단계. 지나간 단계도 DOM에 남지만 `aria-hidden`이라 역할 조회에서 빠진다 —
 * 그래서 이 조회가 늘 하나만 돌려준다.
 */
const activeStep = () => screen.getByRole("group");

/** 입력하고 `시작하기`까지 누른다 — 여러 테스트가 같은 두 단계를 밟는다. */
async function typeAndSubmit(nickname: string) {
  await userEvent.type(input(), nickname);
  await waitFor(() => expect(submitButton()).toBeEnabled());
  await userEvent.click(submitButton());
}

/** 환영 단계에서 눌러 넘어간다. 자동 이동은 `WelcomePanel.test.tsx`가 따로 본다. */
async function leaveFromWelcome() {
  await userEvent.click(await screen.findByRole("button", { name: "바로 시작하기" }));
}

beforeEach(() => {
  document.body.innerHTML = "";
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

  /**
   * 라벨을 걷고 placeholder에는 <b>예시</b>를 두었으므로, 이름은 `aria-label`이 갖는다.
   * 예시를 이름 자리에 두면 스크린리더가 이 입력을 `부울경_4반_우재현`이라고 읽는다.
   * `getByLabelText`가 그것을 본다: `aria-label`을 지우면 이 파일의 거의 모든 테스트가
   * 입력을 찾지 못해 함께 무너진다.
   */
  it("이름은 aria-label이 갖고 placeholder는 예시를 보여 준다", () => {
    renderPage();

    // `예:`가 붙어 있어야 한다 — 없으면 미리 입력된 값으로 읽는 사람이 생긴다.
    expect(screen.getByLabelText("닉네임")).toHaveAttribute(
      "placeholder",
      "예: 부울경_4반_우재현",
    );
    expect(screen.queryByText("닉네임")).toBeNull();
  });

  it("들어오면 입력칸에 포커스가 가 있다 — 이 화면이 하는 일은 입력 하나다", () => {
    renderPage();

    expect(input()).toHaveFocus();
  });

  it("형식이 어긋나면 서버를 부르지 않고 안내한다 — 매 글자 왕복하지 않는다", async () => {
    renderPage();

    await userEvent.type(input(), "펭");   // 1자 — 2자 미만

    expect(await screen.findByText(/2~16자의 한글·영문·숫자·밑줄/)).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it("특수문자는 형식 위반이다", async () => {
    renderPage();

    await userEvent.type(input(), "펭귄!!");

    expect(await screen.findByText(/2~16자의 한글·영문·숫자·밑줄/)).toBeInTheDocument();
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

    await userEvent.type(input(), PLAIN_NICKNAME);
    await waitFor(() => expect(submitButton()).toBeEnabled());

    // `maxLength`가 16자에서 자르므로 더 치는 방식으로는 형식을 깨뜨릴 수 없다(직접 겪었다).
    // 지우고 1자만 남기면 2자 미만이라 로컬 판정에서 즉시 막힌다.
    await userEvent.clear(input());
    await userEvent.type(input(), "펭");

    await waitFor(() => expect(submitButton()).toBeDisabled());
    expect(server.posted).toHaveLength(0);
  });

  it("이벤트 형식이면 경고를 건너뛰고 환영 단계로 간다", async () => {
    renderPage();

    await typeAndSubmit(EVENT_NICKNAME);

    await waitFor(() => expect(server.posted).toEqual([{ nickname: EVENT_NICKNAME }]));
    expect(await screen.findByRole("group", { name: "시작 안내" })).toBeInTheDocument();
    // 확정이 끝나기 전에는 이동하지 않는다 — 환영 단계에서 누르거나 기다려야 넘어간다.
    expect(nav.replaced).toHaveLength(0);

    await leaveFromWelcome();
    expect(nav.replaced).toEqual(["/news"]);
  });

  it("returnTo가 있으면 그 자리로 돌려보낸다 — RequireAuth가 보낸 경우", async () => {
    nav.returnTo = "/ranking?tab=rivals";
    renderPage();

    await typeAndSubmit(EVENT_NICKNAME);
    await leaveFromWelcome();

    await waitFor(() => expect(nav.replaced).toEqual(["/ranking?tab=rivals"]));
  });

  it("returnTo가 외부 주소면 앱 안(`/news`)으로 보낸다 — 열린 리다이렉트를 만들지 않는다", async () => {
    nav.returnTo = "//evil.example/steal";
    renderPage();

    await typeAndSubmit(EVENT_NICKNAME);
    await leaveFromWelcome();

    await waitFor(() => expect(nav.replaced).toEqual(["/news"]));
  });

  it("밑줄이 든 닉네임은 형식 위반이 아니다 — 이벤트 형식이 입력조차 안 되던 자리다", async () => {
    renderPage();

    await userEvent.type(input(), EVENT_NICKNAME);

    expect(await screen.findByText("사용할 수 있어요")).toBeInTheDocument();
    await waitFor(() => expect(submitButton()).toBeEnabled());
  });

  /**
   * 형식 표기는 <b>자기 요소를 갖는다</b> — 그 자리가 사용자가 그대로 옮겨 적어야 하는
   * 부분이라 굵게 그린다. 문장 전체를 한 정규식으로 보면 이 구분이 사라지고, 강조를
   * 걷어내도 테스트가 초록으로 남는다.
   */
  it("이벤트 참여 조건을 확정 전에 항상 적어 둔다 — 확정한 뒤에는 못 바꾼다", () => {
    renderPage();

    expect(screen.getByText("[지역]_[반]_[이름]")).toBeInTheDocument();
    expect(screen.getByText(/형식으로 지어 주세요/)).toBeInTheDocument();
  });

  it("제출 순간 남이 먼저 확정했으면(409) 다시 고르라고 안내한다", async () => {
    server.postFails = 409;
    renderPage();

    await typeAndSubmit(EVENT_NICKNAME);

    expect(await screen.findByText(/이미 사용 중인 닉네임이에요 · 다시 골라 주세요/)).toBeInTheDocument();
    expect(nav.replaced).toHaveLength(0);
  });
});

/**
 * 경품 이벤트 형식 경고 (2026-09-08 오너 결정).
 *
 * <p><b>여기서 지키는 것은 "경고가 막지 않는다"다.</b> 형식을 제출 조건으로 걸면 이벤트에
 * 참여하지 않는 사용자가 가입을 못 한다 — 그래서 버튼이 열려 있는지, 경고를 지나 확정이
 * 되는지를 단언한다. "경고가 뜨는지"만 보면 그 조건을 잃어도 초록으로 남는다.
 */
describe("이벤트 형식 경고", () => {
  const confirmAnyway = () => screen.getByRole("button", { name: /이대로 확정|확정 중/ });

  it("형식이 어긋나도 제출 버튼은 열려 있다 — 경고는 막는 장치가 아니다", async () => {
    renderPage();

    await userEvent.type(input(), PLAIN_NICKNAME);

    await waitFor(() => expect(submitButton()).toBeEnabled());
  });

  it("형식이 어긋나면 경고 단계로 넘어간다 — 바로 POST하지 않는다", async () => {
    renderPage();

    await typeAndSubmit(PLAIN_NICKNAME);

    await waitFor(() => expect(activeStep()).toHaveAccessibleName("이벤트 형식 안내"));
    expect(server.posted).toHaveLength(0);
    expect(nav.replaced).toHaveLength(0);
  });

  it("`이대로 확정`을 누르면 경고한 그 값이 확정되고 환영 단계로 간다", async () => {
    renderPage();

    await typeAndSubmit(PLAIN_NICKNAME);
    await userEvent.click(await screen.findByRole("button", { name: /이대로 확정|확정 중/ }));

    await waitFor(() => expect(server.posted).toEqual([{ nickname: PLAIN_NICKNAME }]));
    await leaveFromWelcome();
    expect(nav.replaced).toEqual(["/news"]);
  });

  it("`다시 입력`을 누르면 확정하지 않고 입력 단계로 돌아온다 — 입력값이 남는다", async () => {
    renderPage();

    await typeAndSubmit(PLAIN_NICKNAME);
    await userEvent.click(screen.getByRole("button", { name: "다시 입력" }));

    await waitFor(() => expect(activeStep()).toHaveAccessibleName("닉네임 입력"));
    expect(server.posted).toHaveLength(0);
    expect(input()).toHaveValue(PLAIN_NICKNAME);
    // 방금 누른 버튼이 보이지 않는 단계로 밀려나므로 포커스를 잃지 않게 되돌려 준다.
    expect(input()).toHaveFocus();
  });

  it("확정에 실패하면 입력 단계로 돌려보낸다 — 409 안내가 그 단계에 뜬다", async () => {
    server.postFails = 409;
    renderPage();

    await typeAndSubmit(PLAIN_NICKNAME);
    await userEvent.click(confirmAnyway());

    expect(await screen.findByText(/이미 사용 중인 닉네임이에요 · 다시 골라 주세요/)).toBeInTheDocument();
    await waitFor(() => expect(activeStep()).toHaveAccessibleName("닉네임 입력"));
    expect(nav.replaced).toHaveLength(0);
  });
});
