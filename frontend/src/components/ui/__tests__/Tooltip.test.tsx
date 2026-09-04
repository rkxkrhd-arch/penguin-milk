import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { CursorTooltip, Tooltip, placeTooltip } from "../Tooltip";

/**
 * 공용 툴팁 (`screens.md §6` — `Tooltip` · 공통).
 *
 * ⚠️ **붙는 자리는 DOM으로 검증할 수 없다.** jsdom은 `getBoundingClientRect()`가 전부 0을
 * 돌려주므로 렌더된 `style.left`를 단언해 봐야 규칙이 아니라 0을 확인하는 것이다. 그래서
 * 자리 규칙은 순수 함수 `placeTooltip()`으로 직접 단언하고(아래 첫 describe), DOM 쪽은
 * **잘리지 않는 곳에 그려지는가 · 언제 뜨고 지는가 · 보조 기술에 어떻게 전해지는가**를 본다.
 */

beforeEach(() => {
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

const root = () => document.getElementById("tooltip-root")!;

describe("placeTooltip — 넘칠 것 같으면 뒤집고, 그래도 넘치면 민다", () => {
  const VIEWPORT = { width: 1000, height: 800 };
  const PANEL = { width: 100, height: 40 };

  it("right — 트리거 오른쪽에 8px 띄우고 세로로 가운데 맞춘다", () => {
    const anchor = { left: 0, top: 300, width: 64, height: 40 };

    expect(placeTooltip(anchor, PANEL, VIEWPORT, "right")).toEqual({ left: 72, top: 300 });
  });

  /**
   * ★ 좌측 레일이 폭 64px로 화면 **왼쪽 끝**에 서 있으므로 평소에는 뒤집힐 일이 없다.
   * 뒤집기는 오른쪽 끝에 붙은 트리거를 위한 것이다 — 그 자리가 생겼을 때 조용히 화면
   * 밖으로 나가지 않게 한다.
   */
  it("right — 오른쪽이 좁으면 왼쪽으로 뒤집는다", () => {
    const anchor = { left: 900, top: 300, width: 64, height: 40 };

    // 964 + 8 + 100 = 1072 > 1000 - 8 → 왼쪽으로. 900 - 8 - 100 = 792
    expect(placeTooltip(anchor, PANEL, VIEWPORT, "right").left).toBe(792);
  });

  it("top — 트리거 위에 8px 띄우고 가로로 가운데 맞춘다", () => {
    const anchor = { left: 400, top: 300, width: 40, height: 20 };

    // 위: 300 - 8 - 40 = 252 / 가로 중앙: 400 + 20 - 50 = 370
    expect(placeTooltip(anchor, PANEL, VIEWPORT, "top")).toEqual({ left: 370, top: 252 });
  });

  it("top — 위가 좁으면 아래로 뒤집는다", () => {
    const anchor = { left: 400, top: 10, width: 40, height: 20 };

    // 10 - 8 - 40 = -38 < 8 → 아래로. 10 + 20 + 8 = 38
    expect(placeTooltip(anchor, PANEL, VIEWPORT, "top").top).toBe(38);
  });

  /**
   * ★ 뒤집는 것만으로는 부족하다. 세로로 가운데를 맞추면 화면 맨 위·맨 아래 트리거에서
   * 패널이 뷰포트를 벗어난다 — 그때는 가장자리 여백까지만 민다.
   */
  it("가장자리를 넘지 않게 민다", () => {
    const top = placeTooltip({ left: 0, top: 0, width: 64, height: 40 }, PANEL, VIEWPORT, "right");
    expect(top.top).toBe(8);

    const bottom = placeTooltip(
      { left: 0, top: 790, width: 64, height: 40 },
      PANEL,
      VIEWPORT,
      "right",
    );
    expect(bottom.top).toBe(800 - 40 - 8);
  });

  /** 패널이 뷰포트보다 크면 상한이 하한보다 작아진다. 그때는 왼쪽 위 여백에 건다. */
  it("패널이 뷰포트보다 커도 화면 밖으로 내보내지 않는다", () => {
    const huge = { width: 2000, height: 2000 };

    expect(placeTooltip({ left: 500, top: 400, width: 40, height: 40 }, huge, VIEWPORT, "top"))
      .toEqual({ left: 8, top: 8 });
  });
});

describe("Tooltip — 잘리는 상자를 빠져나온다", () => {
  /**
   * ★ **이 컴포넌트가 존재하는 이유다.**
   *
   * 좌측 레일의 항목 목록은 `overflow-y-auto`이고, CSS는 한 축이 `visible`이 아니면 다른 축도
   * `auto`로 계산하므로 **가로까지 잘린다**(`screens.md §3` ⚠️ — 계정 메뉴가 폭 64px 레일
   * 경계에서 통째로 사라졌던 그 문제다). `position: fixed`로도 못 빠져나온다: 레일의 `glass`가
   * 쓰는 `backdrop-filter`가 fixed 자손의 컨테이닝 블록을 만든다.
   *
   * 그래서 포털이 **선택이 아니라 요구**다. 누군가 이걸 컨테이너 안 `absolute`로 되돌리면
   * 이 테스트가 깨진다.
   */
  it("★ 패널이 잘리는 조상 밖 `#tooltip-root`에 그려진다", async () => {
    render(
      <div data-testid="clipped" className="overflow-hidden">
        <Tooltip content="랭킹">
          <button type="button">아이콘</button>
        </Tooltip>
      </div>,
    );

    await userEvent.hover(screen.getByRole("button", { name: "아이콘" }));

    const panel = screen.getByText("랭킹");
    expect(screen.getByTestId("clipped").contains(panel)).toBe(false);
    expect(root().contains(panel)).toBe(true);
  });

  it("포인터를 가로채지 않는다 — 가로채면 그 아래 트리거의 호버가 끊겨 깜빡인다", async () => {
    render(
      <Tooltip content="랭킹">
        <button type="button">아이콘</button>
      </Tooltip>,
    );

    await userEvent.hover(screen.getByRole("button", { name: "아이콘" }));

    expect(screen.getByText("랭킹").className).toContain("pointer-events-none");
  });
});

describe("Tooltip — 언제 뜨고 지나", () => {
  function renderTooltip() {
    return render(
      <Tooltip content="랭킹">
        <button type="button">아이콘</button>
      </Tooltip>,
    );
  }

  const trigger = () => screen.getByRole("button", { name: "아이콘" });

  it("닫혀 있으면 패널이 DOM에 없다", () => {
    renderTooltip();
    expect(screen.queryByText("랭킹")).toBeNull();
  });

  it("호버로 뜨고 벗어나면 사라진다", async () => {
    renderTooltip();

    await userEvent.hover(trigger());
    expect(screen.getByText("랭킹")).toBeInTheDocument();

    await userEvent.unhover(trigger());
    expect(screen.queryByText("랭킹")).toBeNull();
  });

  it("키보드 포커스로도 뜬다 — 마우스가 없어도 이름을 볼 수 있어야 한다", async () => {
    renderTooltip();

    await userEvent.tab();
    expect(trigger()).toHaveFocus();
    expect(screen.getByText("랭킹")).toBeInTheDocument();

    await userEvent.tab();
    expect(screen.queryByText("랭킹")).toBeNull();
  });

  /** WAI-ARIA가 툴팁 해제 수단을 요구한다 — 포커스로 띄운 뒤 빠져나갈 방법이 있어야 한다. */
  it("Escape로 닫는다", async () => {
    renderTooltip();

    await userEvent.hover(trigger());
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByText("랭킹")).toBeNull();
  });

  /**
   * ★ 누르면 사라진다. 계정 메뉴처럼 **그 자리에서 열리는 것**이 있으면 툴팁이 그 위를 덮는다.
   *
   * ⚠️ `pointerdown`에서 닫는 것만으로는 부족하다 — 브라우저가 곧바로 포커스를 주고
   * (`pointerdown` → `focus`), 그 `focus`가 방금 닫은 것을 도로 연다. 그래서 커서가 떠날
   * 때까지는 다시 열지 않는다.
   */
  it("★ 트리거를 누르면 사라지고, 포커스가 따라와도 다시 열리지 않는다", async () => {
    renderTooltip();

    await userEvent.click(trigger());

    expect(trigger()).toHaveFocus(); // 클릭이 포커스를 준 것이 맞다
    expect(screen.queryByText("랭킹")).toBeNull();
  });

  it("커서가 떠났다 돌아오면 다시 열린다 — 눌렀다는 사실은 그때 풀린다", async () => {
    renderTooltip();

    await userEvent.click(trigger());
    await userEvent.unhover(trigger());
    await userEvent.hover(trigger());

    expect(screen.getByText("랭킹")).toBeInTheDocument();
  });

  /**
   * ★ `open`을 넘기면 열림의 주인이 위로 간다 — 형제 중 하나만 열려야 하는 자리
   * (`MetricStrip`의 지표 7개)가 그 경우다. 스스로 열면 여러 패널이 겹친 채 남는다.
   */
  it("★ open을 넘기면 호버로 스스로 열지 않는다", async () => {
    render(
      <Tooltip content="랭킹" open={false}>
        <button type="button">아이콘</button>
      </Tooltip>,
    );

    await userEvent.hover(trigger());

    expect(screen.queryByText("랭킹")).toBeNull();
  });
});

describe("Tooltip — 보조 기술에 어떻게 전하나", () => {
  /**
   * ★ 아이콘 내비의 툴팁은 **이미 트리거의 이름인 말**을 눈에 보이게 할 뿐이다.
   * 이어 버리면 스크린리더가 "랭킹 랭킹"으로 두 번 읽는다.
   */
  it("★ children이 노드면 패널을 접근성 트리에서 뺀다 — 이름이 두 번 읽히지 않게", async () => {
    render(
      <Tooltip content="랭킹">
        <button type="button">
          <span className="sr-only">랭킹</span>
        </button>
      </Tooltip>,
    );

    await userEvent.hover(screen.getByRole("button", { name: "랭킹" }));

    // 눈에는 보이지만(getByText) 보조 기술에는 없다(role 조회가 못 찾는다).
    expect(screen.getByText("랭킹", { selector: "[role=tooltip]" })).toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).toBeNull();
    // 이름은 트리거가 계속 갖는다 — 툴팁이 이름을 만들지 않는다(AGENTS.md §6).
    expect(screen.getByRole("button", { name: "랭킹" })).not.toHaveAttribute("aria-describedby");
  });

  /**
   * ★ 지표 툴팁처럼 **이름에 없는 정보**를 줄 때는 `aria-describedby`로 이어야 읽힌다.
   * 배선을 요청하는 방법(함수)과 배선이 켜지는 조건이 같아서 어긋날 수 없다.
   */
  it("★ children이 함수면 aria-describedby로 잇고 패널이 읽힌다", async () => {
    render(
      <Tooltip content="이익 대비 주가가 몇 배인지">
        {(describedBy) => (
          <button type="button" aria-label="PER 설명" aria-describedby={describedBy} />
        )}
      </Tooltip>,
    );

    const button = screen.getByRole("button", { name: "PER 설명" });
    expect(button).not.toHaveAttribute("aria-describedby");

    await userEvent.hover(button);

    const panel = screen.getByRole("tooltip");
    expect(button.getAttribute("aria-describedby")).toBe(panel.id);
    expect(panel).toHaveTextContent("이익 대비 주가가 몇 배인지");
  });
});

/**
 * ★ **툴팁 표면은 서비스에 하나다** (2026-09-04 통합 · `screens.md §2-6`).
 *
 * 통합 전에는 앵커형(`rounded-xl`)과 지구본 국가 툴팁(`rounded-full px-3`)의 모양이 달랐다.
 * `AGENTS.md` 맨 앞 절이 경고하는 그 형태다 — *"같은 것이 화면마다 갈린다"*(활성 칩 배경 3종,
 * 국가 배지 tint 두 벌…). 둘이 다시 갈라지면 이 테스트가 깨진다.
 */
describe("Tooltip · CursorTooltip — 표면은 하나다", () => {
  const surface = (el: HTMLElement) => el.className.replace(" invisible", "");

  it("★ 앵커형과 커서형이 같은 표면 클래스를 쓴다", async () => {
    const anchored = render(
      <Tooltip content="랭킹">
        <button type="button">아이콘</button>
      </Tooltip>,
    );
    await userEvent.hover(screen.getByRole("button", { name: "아이콘" }));
    const fromAnchor = surface(root().querySelector("[role=tooltip]") as HTMLElement);
    anchored.unmount();

    render(
      <CursorTooltip clientX={10} clientY={10}>
        랭킹
      </CursorTooltip>,
    );
    const fromCursor = surface(root().querySelector("[role=tooltip]") as HTMLElement);

    expect(fromCursor).toBe(fromAnchor);
    // 갈라졌던 지점을 콕 집어 둔다 — 알약이 아니라 `rounded-xl`이다(§2-6).
    expect(fromAnchor).toContain("rounded-xl");
    expect(fromAnchor).not.toContain("rounded-full");
  });

  it("두 형태 모두 같은 포털 루트로 나간다", () => {
    render(
      <CursorTooltip clientX={10} clientY={10}>
        랭킹
      </CursorTooltip>,
    );

    expect(root().querySelector("[role=tooltip]")).not.toBeNull();
  });
});
