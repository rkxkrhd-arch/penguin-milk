import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 화면 안내가 시작되는 자리 (S15P21E103-217 · 001 FR-043·FR-043a).
 *
 * <p><b>여기서 지키는 것은 "묻고 시작한다"와 "거절한 사람을 다시 붙잡지 않는다" 둘이다.</b>
 * 앞엣것이 빠지면 랜딩을 막 지나온 방문자가 아무 예고 없이 딤에 덮인 채 첫 조작을
 * 요구받고, 뒤엣것이 빠지면 닫은 안내가 새로고침마다 되살아난다.
 *
 * <p><b>화면에 무엇이 그려졌는지보다 스토어가 어떻게 움직였는지를 본다</b>
 * (`AGENTS.md §9`). 말풍선은 자리를 재기 전까지 감춰진 채로 DOM에 있으므로, 그려졌다는
 * 사실만으로는 안내가 실제로 그 단계에 있는지 알 수 없다.
 */

const auth = vi.hoisted(() => ({ state: { authenticated: false, isLoading: false } }));
const nav = vi.hoisted(() => ({ pathname: "/news", search: "", pushed: [] as string[] }));

vi.mock("@/lib/session", () => ({ useAuth: () => auth.state }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  // 종목 구역은 이제 `?company=`로 판정한다(`TOUR_AREA.stock`).
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: (href: string) => nav.pushed.push(href), replace: () => {} }),
}));

import { TOUR_LABEL, TOUR_SCENARIOS, TOUR_STEPS, tourSteps, tourTotal } from "@/lib/tutorial/steps";
import { SEEK_FRAMES } from "../TutorialOverlay";
import { markTourOffered, tourOffered, useTourStore } from "@/lib/tutorial/store";
import { TutorialOverlay } from "../TutorialOverlay";

/**
 * 안내가 살 수 있는 최소한의 화면.
 *
 * <p>포털 대상(`tour-root`)과 <b>묻는 자리가 가리킬 아이콘</b> 둘이 필요하다. 진짜 화면에서
 * 뒤엣것은 뉴스 우측 열의 동그라미다(`PersonalColumn`).
 */
function renderTour() {
  const root = document.createElement("div");
  root.id = "tour-root";
  document.body.appendChild(root);

  const entry = document.createElement("button");
  entry.dataset.tour = "tour-entry";
  document.body.appendChild(entry);

  return render(<TutorialOverlay />);
}

/**
 * 가리킬 자리 하나를 화면에 세운다.
 *
 * <p>대상이 아예 없으면 오버레이가 탐색을 포기하고 <b>딤까지 걷는다</b>(아래 "가리킬 것이
 * 없는 화면"). 그러면 말풍선의 버튼도 없어져 무엇을 눌렀는지 잴 수 없다.
 */
function anchor(name: string, inner = ""): HTMLElement {
  const el = document.createElement("div");
  el.dataset.tour = name;
  el.innerHTML = inner;
  document.body.appendChild(el);
  return el;
}

/** 그 구역의 단계가 배열에서 몇 번째인가. 순서가 바뀌어도 따라온다. */
const stepAt = (area: string) => TOUR_STEPS.findIndex((s) => s.area === area);

beforeEach(() => {
  document.body.innerHTML = "";
  window.sessionStorage.clear();
  useTourStore.setState({ open: false, index: 0, run: 0 });
  auth.state = { authenticated: false, isLoading: false };
  nav.pathname = "/news";
  nav.search = "";
  nav.pushed = [];
});

describe("처음 온 방문자에게 저절로 열릴 때", () => {
  it("나라 선택이 아니라 안내가 무엇인지 묻는 자리에서 시작한다", () => {
    renderTour();

    const { open, index } = useTourStore.getState();
    expect(open).toBe(true);
    // 0번이 아니라 <b>묻는 자리</b>인지를 본다 — 순서가 바뀌어도 뜻이 남는다.
    expect(TOUR_STEPS[index]?.gate).toBe(true);
  });

  it("묻는 자리의 버튼은 `나중에`와 `둘러보기`다", () => {
    renderTour();

    expect(screen.getByRole("button", { name: TOUR_LABEL.begin })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: TOUR_LABEL.later })).toBeInTheDocument();
    // `건너뛰기`·`다음`은 도는 중인 사람에게 하는 말이다. 시작하기 전에는 건너뛸 것도
    // 다음도 없다.
    expect(screen.queryByRole("button", { name: TOUR_LABEL.skip })).toBeNull();
    expect(screen.queryByRole("button", { name: TOUR_LABEL.next })).toBeNull();
  });

  it("묻는 자리에는 진행 표시가 없다", () => {
    renderTour();

    // 아직 시작하지 않은 사람에게 `1 / 6`은 이미 한 걸음 왔다는 거짓말이다.
    expect(screen.queryByText(/\d+\s*\/\s*\d+/)).toBeNull();
  });

  it("둘러보기를 누르면 첫 단계로 이어진다", async () => {
    renderTour();

    await userEvent.click(screen.getByRole("button", { name: TOUR_LABEL.begin }));

    const { open, index } = useTourStore.getState();
    expect(open).toBe(true);
    expect(TOUR_STEPS[index]?.gate).toBeUndefined();
  });
});

describe("거절한 뒤", () => {
  it("나중에를 누르면 닫히고, 다시 들어와도 열리지 않는다", async () => {
    const view = renderTour();

    await userEvent.click(screen.getByRole("button", { name: TOUR_LABEL.later }));
    expect(useTourStore.getState().open).toBe(false);
    // 기억은 세션에 남는다 — `useRef`로만 들면 새로고침에 처음 값으로 돌아간다.
    expect(tourOffered()).toBe(true);

    // 새로 들어온 것과 같은 상태를 만든다. 스토어는 비고 세션 기억만 남는다.
    view.unmount();
    useTourStore.setState({ open: false, index: 0, run: 0 });
    renderTour();

    // ⚠️ 이 단언은 `tourOffered()` 가드를 지우면 깨진다 — 그것이 이 테스트가 지키는 것이다.
    expect(useTourStore.getState().open).toBe(false);
    expect(screen.queryByRole("button", { name: TOUR_LABEL.begin })).toBeNull();
  });
});

describe("아이콘으로 직접 열 때", () => {
  it("묻지 않고 첫 단계에서 시작한다", () => {
    // 우측 열의 동그라미와 계정 메뉴가 부르는 것이 이것이다.
    useTourStore.getState().start();

    const { open, index } = useTourStore.getState();
    expect(open).toBe(true);
    // 이미 보기로 정하고 누른 사람에게 "둘러볼까요?"를 한 번 더 묻지 않는다.
    expect(TOUR_STEPS[index]?.gate).toBeUndefined();
  });
});

/**
 * 가리킬 것이 없는 화면에서 **어둠만 남지 않는다** (2026-09-17).
 *
 * <p><b>오너가 본 증상은 이랬다</b> — *"뉴스에서 다른 페이지로 가면 지구본과 컨텐츠 사이에
 * 오버레이가 생긴다."* 화면 전체가 `ink` 22%로 덮여 바탕이 `#08090c`에서 `#383a3d`로 떴고,
 * 정작 말풍선은 `invisible`이었다. 안내는 없고 어둠만 있는 화면이다.
 *
 * <p><b>구멍 없는 어둠은 원래 화면 전환의 몇 프레임을 메우는 것이다.</b> 옛 자리의 구멍을
 * 닫고 새 자리가 정해지면 다시 여는데, 대상이 <b>아예 없는</b> 화면에서는 그 "다시"가 오지
 * 않는다. 탐색 루프가 {@link SEEK_FRAMES}를 다 쓰고 조용히 멈추기 때문이다.
 *
 * <p><b>눈으로는 확인할 수 없었다.</b> headless 크롬은 `--virtual-time-budget`에서 rAF를
 * 진행시키지 않아 스크린샷이 늘 "재는 중"으로 찍힌다 — 고치기 전과 후가 똑같이 나온다.
 * 그래서 이 단언이 이 수정의 유일한 증거다.
 */
describe("가리킬 것이 없는 화면", () => {
  it("대상도 대비책도 없으면 어둠을 걷는다 — 안내 없는 딤만 남지 않는다", async () => {
    vi.useFakeTimers();
    try {
      // 랭킹 단계다. `my-rank`도 대비책 `ranking`도 이 화면에는 없다.
      const index = TOUR_STEPS.findIndex((s) => s.area === "ranking");
      nav.pathname = "/ranking";
      useTourStore.setState({ open: true, index, run: 1 });
      renderTour();

      // 어둠은 처음에는 있다 — 아직 찾는 중이라 "없다"고 단정할 수 없다.
      expect(screen.queryByTestId("tour-dim")).not.toBeNull();

      // 탐색 루프가 포기할 때까지 돌린다(rAF는 jsdom에서 타이머로 돈다).
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16 * (SEEK_FRAMES + 5));
      });

      // 다 찾아보고 없었다 — 가리킬 것이 없는데 덮을 이유도 없다.
      expect(screen.queryByTestId("tour-dim")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * 과거 모의투자까지 이어지는 마지막 두 걸음 (001 FR-043b · S15P21E103-288).
 *
 * <p><b>여기서 지키는 것 셋이다.</b> ① 로그인한 사람은 랭킹에서 시나리오 목록으로 이어진다.
 * ② 비로그인 방문자는 거기가 끝이고 닿을 수 없는 단계를 분모에 세지 않는다. ③ 안내가
 * 시나리오를 <b>대신 시작하지 않는다.</b>
 *
 * <p>③이 가장 조용한 위험이다. 회차는 사용자당 하나라(009 FR-027) 진행 중인 것이 있으면
 * `시작`이 "종료하고 시작할까요"를 먼저 띄운다 — 안내가 그 버튼을 눌러 버리면 남의 회차를
 * 끝낸다. 지금은 마지막 단계의 주 버튼이 대신 눌러 주기로 가기 전에 빠져나가므로 안전한데,
 * <b>뒤에 단계가 하나 붙는 순간 그 이른 반환이 사라진다.</b> 그때 이 단언이 잡는다.
 */
describe("과거 모의투자로 이어질 때", () => {
  beforeEach(() => {
    // 저절로 열리는 길을 막는다 — 열리면 묻는 자리로 돌아가 아래 상태가 지워진다.
    markTourOffered();
  });

  it("★ 로그인했으면 랭킹의 `다음`이 시나리오 목록으로 데려간다", async () => {
    auth.state = { authenticated: true, isLoading: false };
    nav.pathname = "/ranking";
    useTourStore.setState({ open: true, index: stepAt("ranking"), run: 1 });
    anchor("ranking");
    renderTour();

    await userEvent.click(screen.getByRole("button", { name: TOUR_LABEL.next }));

    expect(nav.pushed).toContain("/replay");
  });

  it("★ 로그인하지 않았으면 랭킹이 끝이고 과거 모의투자로 가지 않는다", async () => {
    auth.state = { authenticated: false, isLoading: false };
    nav.pathname = "/ranking";
    useTourStore.setState({ open: true, index: stepAt("ranking"), run: 1 });
    anchor("ranking");
    renderTour();

    // 마지막이므로 `다음`이 아니라 `시작하기`다.
    expect(screen.queryByRole("button", { name: TOUR_LABEL.next })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: TOUR_LABEL.done }));

    expect(useTourStore.getState().open).toBe(false);
    // 닿을 수 없는 화면으로 보내면 `RequireAuth`가 되돌려 안내가 막다른 길이 된다.
    expect(nav.pushed).not.toContain("/replay");
    expect(nav.pushed).toContain("/news");
  });

  it("★ 진행 표시의 분모가 그 사람이 실제로 도는 단계 수다", () => {
    auth.state = { authenticated: false, isLoading: false };
    nav.pathname = "/ranking";
    useTourStore.setState({ open: true, index: stepAt("ranking"), run: 1 });
    anchor("ranking");
    renderTour();

    const open = tourTotal(tourSteps(false));
    const all = tourTotal(tourSteps(true));

    expect(open).toBeLessThan(all);
    expect(screen.getByText(`${open} / ${open}`)).toBeInTheDocument();
  });

  it("★ 안내가 시나리오를 대신 시작하지 않는다", async () => {
    auth.state = { authenticated: true, isLoading: false };
    nav.pathname = "/replay";
    useTourStore.setState({ open: true, index: stepAt("replay"), run: 1 });
    // 진짜 목록과 같은 모양이다 — 카드마다 `시작` 버튼이 하나씩 있다.
    const list = anchor(TOUR_SCENARIOS, "<button>시작</button><button>시작</button>");
    const started = vi.fn();
    list.querySelectorAll("button").forEach((b) => b.addEventListener("click", started));
    renderTour();

    const step = TOUR_STEPS[stepAt("replay")];
    await userEvent.click(screen.getByRole("button", { name: step?.doneLabel ?? "" }));

    expect(started).not.toHaveBeenCalled();
    expect(useTourStore.getState().open).toBe(false);
    // 고를 화면 앞에 선 사람을 뉴스로 끌고 가지 않는다 — 그 자리에 두고 닫기만 한다.
    expect(nav.pushed).toEqual([]);
  });

  it("★ 구간을 고르면 주차 화면에서 안내가 스스로 닫힌다", () => {
    auth.state = { authenticated: true, isLoading: false };
    nav.pathname = "/replay";
    useTourStore.setState({ open: true, index: stepAt("replay"), run: 1 });
    anchor(TOUR_SCENARIOS, "<button>시작</button>");
    const view = renderTour();

    expect(useTourStore.getState().open).toBe(true);

    // 시작을 누르면 세션 주차 화면으로 옮겨 간다(`replaySessionHref`).
    nav.pathname = "/replay/42";
    view.rerender(<TutorialOverlay />);

    // 닫지 않으면 목록으로 돌아오는 순간 끝낸 단계가 다시 켜진다.
    expect(useTourStore.getState().open).toBe(false);
  });

  it("지난 회차의 채점표를 열어 본 것은 구간을 고른 것이 아니다", () => {
    auth.state = { authenticated: true, isLoading: false };
    nav.pathname = "/replay";
    useTourStore.setState({ open: true, index: stepAt("replay"), run: 1 });
    anchor(TOUR_SCENARIOS, "<button>시작</button>");
    const view = renderTour();

    nav.pathname = "/replay/runs/2026-03-01-covid";
    view.rerender(<TutorialOverlay />);

    expect(useTourStore.getState().open).toBe(true);
  });
});
