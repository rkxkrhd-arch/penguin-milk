import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IndustryRatioBar, type IndustrySlice } from "../IndustryRatioBar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/news",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

/**
 * 업종 비율 막대 (2026-09-18 오너 요청 · 005 FR-023).
 *
 * <p>여섯 행을 한 줄 누적 막대로 합치면서 <b>규칙 둘이 새로 생겼다.</b> 둘 다 화면에서는
 * 그럴듯해 보이고 틀려도 에러가 나지 않는 종류다.
 *
 * <ol>
 *   <li><b>길이의 분모가 합계다.</b> 행일 때는 최다 업종 대비였다(`count / max`). 최다 대비를
 *       그대로 두면 조각 폭의 합이 100%를 넘어 <b>마지막 조각이 트랙 밖으로 밀린다.</b></li>
 *   <li><b>건수가 조각의 읽음말에만 있다.</b> 범례가 색과 이름만 주기로 했으므로(오너 요청)
 *       조각이 그 값을 지지 않으면 건수가 <b>호버로만 닿는 정보</b>가 된다 —
 *       `AGENTS.md §6`이 금지한다.</li>
 * </ol>
 *
 * <p>그리고 <b>FR-023의 지구본 강조는 그전까지 테스트가 없었다.</b> 행에서 조각으로 옮기면서
 * 배선이 바뀌었으므로 여기서 함께 잡는다.
 */

const ITEMS: IndustrySlice[] = [
  { industry: "semiconductor", count: 6, countries: ["us", "kr"] },
  { industry: "auto", count: 3, countries: ["de"] },
  { industry: "oil", count: 1, countries: ["cn"] },
];

beforeEach(() => {
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

/** 조각은 읽음말로 찾는다 — 범례는 `aria-hidden`이라 접근성 쿼리에 걸리지 않는다. */
const segment = (name: RegExp) => screen.getByLabelText(name);

describe("업종 비율 막대 — 조각 폭", () => {
  /**
   * ★ **분모는 합계다.** 6+3+1 = 10이므로 60% · 30% · 10%이고 합이 정확히 100%다.
   * 최다 대비(`count / max`)로 두면 100 · 50 · 16.7이 되어 합이 166.7%가 된다.
   */
  it("★ 조각 폭의 합이 100%다 — 최다 업종 대비가 아니라 전체 합 대비", () => {
    render(<IndustryRatioBar items={ITEMS} />);

    // 폭은 `Tooltip`이 감싸는 상자가 갖는다(`anchorStyle`) — 조각의 부모다.
    const widths = [/반도체/, /자동차/, /석유/].map((name) => {
      const box = segment(name).parentElement!;
      return Number.parseFloat(box.style.width);
    });

    expect(widths).toEqual([60, 30, 10]);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  });

  it("건수가 고르면 조각도 고르다 — 셋이 하나씩이면 각 1/3이다", () => {
    render(
      <IndustryRatioBar
        items={[
          { industry: "semiconductor", count: 1 },
          { industry: "auto", count: 1 },
          { industry: "oil", count: 1 },
        ]}
      />,
    );

    for (const name of [/반도체/, /자동차/, /석유/]) {
      expect(Number.parseFloat(segment(name).parentElement!.style.width)).toBeCloseTo(100 / 3);
    }
  });

  /**
   * 0건 업종은 **조각도 범례도 없다** — 폭 0짜리 조각과 이름만 있는 범례가 남는다
   * (`screens.md §7`이 금지하는 `0`으로 채우기 · `AssetMix`와 같은 규칙).
   */
  it("0건 업종은 조각을 만들지 않는다", () => {
    render(
      <IndustryRatioBar
        items={[
          { industry: "semiconductor", count: 2 },
          { industry: "auto", count: 0 },
        ]}
      />,
    );

    expect(segment(/반도체/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/자동차/)).toBeNull();
    expect(screen.queryByText("자동차")).toBeNull();
  });

  it("전부 0건이면 아무것도 그리지 않는다 — 빈 트랙만 남기지 않는다", () => {
    const { container } = render(
      <IndustryRatioBar items={[{ industry: "semiconductor", count: 0 }]} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});

describe("업종 비율 막대 — 건수는 호버 없이도 닿는다 (AGENTS.md §6)", () => {
  /**
   * ★ 범례가 색과 이름만 주기로 했으므로(오너 요청) 건수를 지는 것은 조각의 읽음말뿐이다.
   * 이것이 빠지면 마우스가 없는 사용자에게 <b>건수가 통째로 사라진다</b> — 화면은 멀쩡하다.
   */
  it("★ 조각의 읽음말에 업종과 건수가 함께 있다", () => {
    render(<IndustryRatioBar items={ITEMS} />);

    expect(segment(/반도체/)).toHaveAccessibleName("반도체 6개");
    expect(segment(/자동차/)).toHaveAccessibleName("자동차 3개");
    expect(segment(/석유/)).toHaveAccessibleName("석유 1개");
  });

  it("★ 목적지가 없어도 조각은 초점을 받는다 — 브리핑 패널이 그 경우다", async () => {
    render(<IndustryRatioBar items={ITEMS} />);

    // 링크가 아니므로 role로는 찾히지 않는다. 초점을 받는지가 단언 대상이다.
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.tab();
    expect(segment(/반도체/)).toHaveFocus();
  });

  it("목적지를 주면 조각이 링크다 — 행이 `LinkRow`였을 때 하던 일을 잃지 않는다", () => {
    render(<IndustryRatioBar items={ITEMS} hrefFor={(i) => `/stocks?industry=${i}`} />);

    const link = screen.getByRole("link", { name: "반도체 6개" });
    expect(link).toHaveAttribute("href", "/stocks?industry=semiconductor");
  });

  /**
   * 호버하면 툴팁이 같은 말을 한다(오너 요청 — *"어떤 업종 몇 개"*). 읽음말과 툴팁이 같은
   * 문장인 것은 의도다 — 보는 사람과 듣는 사람이 다른 값을 받으면 안 된다.
   */
  it("호버하면 툴팁에 `업종 N개`가 뜬다", async () => {
    render(<IndustryRatioBar items={ITEMS} />);

    await userEvent.hover(segment(/자동차/));

    const root = document.getElementById("tooltip-root")!;
    expect(await within(root).findByText("자동차 3개")).toBeInTheDocument();
  });
});

describe("업종 비율 막대 — 범례 (2026-09-18 오너 요청)", () => {
  /**
   * 오너가 요청한 것은 *"ratio bar 아래에 색상 인디케이터 + 업종 레이블"*이고 목적은
   * *"어떤 색상이 어떤 업종인지"*다. 그래서 이름은 보이고 건수는 없다.
   */
  it("업종마다 색 점과 이름이 가로로 놓인다", () => {
    const { container } = render(<IndustryRatioBar items={ITEMS} />);

    const legend = container.querySelector("ul")!;
    expect(legend.className).toContain("flex-wrap");
    expect(within(legend).getByText("반도체")).toBeInTheDocument();
    expect(within(legend).getByText("자동차")).toBeInTheDocument();
    expect(within(legend).getByText("석유")).toBeInTheDocument();

    // 점은 그 업종의 포인트 컬러다 — 색이 갈리면 범례가 막대를 설명하지 못한다.
    expect(legend.querySelector(".bg-industry-fill-semiconductor")).not.toBeNull();
    expect(legend.querySelector(".bg-industry-fill-auto")).not.toBeNull();
  });

  /**
   * ★ **범례는 접근성 트리에서 빠진다.** 조각의 읽음말이 이미 업종과 건수를 말하므로,
   * 범례까지 읽히면 업종 여섯에 같은 이름이 두 번씩 나온다.
   */
  it("★ 범례는 `aria-hidden`이다 — 조각의 읽음말과 같은 말을 두 번 읽지 않는다", () => {
    const { container } = render(<IndustryRatioBar items={ITEMS} />);

    expect(container.querySelector("ul")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("업종 비율 막대 — 지구본 강조 (005 FR-023)", () => {
  /**
   * ★ 지구본은 업종을 모르므로 서버가 준 `industries[].countries`를 위로 알린다.
   * <b>행에서 조각으로 옮기면서 이 배선이 바뀌었고, 그전까지 테스트가 없었다.</b>
   */
  it("★ 조각에 호버하면 그 업종의 나라를 알린다", async () => {
    const onHighlight = vi.fn();
    render(<IndustryRatioBar items={ITEMS} onHighlight={onHighlight} />);

    await userEvent.hover(segment(/반도체/));

    expect(onHighlight).toHaveBeenCalledWith(["us", "kr"]);
  });

  it("★ 초점으로도 알린다 — 마우스가 없어도 강조가 된다", async () => {
    const onHighlight = vi.fn();
    render(<IndustryRatioBar items={ITEMS} onHighlight={onHighlight} />);

    await userEvent.tab();

    expect(onHighlight).toHaveBeenCalledWith(["us", "kr"]);
  });

  /**
   * ★ **상자를 벗어나면 반드시 푼다.** 조각 단위로만 처리하면 커서가 카드 밖으로 빠르게
   * 나갈 때 마지막 강조가 남아 <b>지구본이 어두운 채로 굳는다</b>(목록이 행이던 때부터 있던
   * 방어이고, 실제로 그렇게 굳었다).
   */
  it("★ 막대를 벗어나면 강조를 푼다", async () => {
    const onHighlight = vi.fn();
    const { container } = render(
      <IndustryRatioBar items={ITEMS} onHighlight={onHighlight} />,
    );

    await userEvent.hover(segment(/반도체/));
    onHighlight.mockClear();
    await userEvent.unhover(container.firstElementChild as Element);

    expect(onHighlight).toHaveBeenCalledWith([]);
  });

  it("나라 목록이 없는 업종은 빈 배열을 알린다 — 브리핑 패널의 조각이 그렇다", async () => {
    const onHighlight = vi.fn();
    render(
      <IndustryRatioBar items={[{ industry: "semiconductor", count: 2 }]} onHighlight={onHighlight} />,
    );

    await userEvent.hover(segment(/반도체/));

    expect(onHighlight).toHaveBeenCalledWith([]);
  });
});
