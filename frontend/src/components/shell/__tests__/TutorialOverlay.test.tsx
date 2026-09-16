import { render, screen } from "@testing-library/react";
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

import { TOUR_LABEL, TOUR_STEPS } from "@/lib/tutorial/steps";
import { tourOffered, useTourStore } from "@/lib/tutorial/store";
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
