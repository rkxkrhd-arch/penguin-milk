import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { CountryTopics } from "@/api/news";
import { SUMMARY_PENDING_LABEL } from "@/components/shell/SummaryPending";
import { TopicCard } from "../TopicCard";

type Card = CountryTopics["items"][number];

function card(over: Partial<Card> = {}): Card {
  return {
    id: 7,
    industry: "auto",
    direction: "mixed",
    impact: "direct",
    title: "기아 3분기 실적, 시장 기대치 상회",
    fallback: false,
    summaryFirstLine: "영업이익이 컨센서스를 웃돌았다.",
    changePct: null,
    sparkline: [],
    keywords: [{ id: 1, term: "기아" }],
    ...over,
  };
}

/**
 * S15P21E103-184 — LLM 제목이 없는 토픽(`fallback=true`)을 화면이 고장처럼 보여 줬다.
 *
 * 백엔드는 그 자리에 대표 키워드 나열을 제목으로 넣어 보낸다. 설계대로인데 화면이 그 사실을
 * 어디에도 적지 않아, 이슈를 등록한 사람도 파이프라인 결함으로 오해했다.
 */
describe("TopicCard — 요약 준비 중", () => {
  it("폴백이면 `요약 준비 중` 배지를 그린다", () => {
    render(<TopicCard card={card({ fallback: true, title: "타이거즈 · 대구 · 라이온즈", summaryFirstLine: null })} />);

    expect(screen.getByText(SUMMARY_PENDING_LABEL)).toBeInTheDocument();
    // 제목은 그대로 1급이다 — 키워드 나열이어도 작게 만들거나 바꾸지 않는다
    expect(screen.getByRole("link", { name: "타이거즈 · 대구 · 라이온즈" })).toBeInTheDocument();
  });

  it("정식 제목이면 배지가 없다 — 있으면 모든 카드가 준비 중으로 보인다", () => {
    render(<TopicCard card={card()} />);

    expect(screen.queryByText(SUMMARY_PENDING_LABEL)).toBeNull();
    expect(screen.getByText("영업이익이 컨센서스를 웃돌았다.")).toBeInTheDocument();
  });
});

/**
 * S15P21E103-211 — 배지 줄과 칩 줄이 카드 클릭을 막았다.
 *
 * 두 줄은 제목 링크의 확장 영역(`after:inset-0`) 위에 있어야 하지만(`z-10`), 그러면 줄 전체와
 * 줄의 여백이 클릭을 먹는다. 누를 수 있는 것은 업종 배지와 키워드 칩뿐이다. 그래서 줄은 통과시키고
 * (`pointer-events-none`) 링크만 다시 받는다(`pointer-events-auto`).
 *
 * jsdom은 Tailwind를 모른다. 그래서 그 두 클래스가 뜻하는 CSS **두 줄만** 여기서 세운다 — 이 시험이
 * 재는 것은 "어느 요소가 포인터를 받는가"이고, `user-event`가 클릭 전에 계산 스타일의 `pointer-events`
 * 를 확인해 `none`이면 거부하므로 그 동작이 그대로 잡힌다. 겹침·좌표는 브라우저에서 따로 확인한다.
 */
describe("TopicCard — 클릭은 링크만 받는다", () => {
  // 전역에 세운 것(스타일·리스너)은 렌더가 실패해도 반드시 걷는다 — 남으면 뒤 테스트의 클릭 기본
  // 동작이 막힌다(코드리뷰 2026-09-10). `try/finally`는 렌더 전에 등록한 것을 못 덮는다.
  let teardown: (() => void) | null = null;
  afterEach(() => {
    teardown?.();
    teardown = null;
  });

  function renderWithPointerCss(ui: React.ReactElement) {
    const style = document.createElement("style");
    style.textContent =
      ".pointer-events-none{pointer-events:none}.pointer-events-auto{pointer-events:auto}";
    document.head.appendChild(style);
    // jsdom은 링크 이동을 구현하지 않아 클릭마다 콘솔에 오류를 남긴다 — 여기서 보는 것은 이동이 아니라
    // "누를 수 있었는가"이므로 기본 동작만 막는다
    const stopNav = (e: Event) => e.preventDefault();
    document.addEventListener("click", stopNav);
    teardown = () => {
      document.removeEventListener("click", stopNav);
      style.remove();
    };
    return render(ui);
  }

  /** user-event가 클릭 전에 계산 스타일을 보고 `none`이면 거부한다 — 그 거부가 "통과시킨다"의 증거다. */
  const rejectsPointer = (user: ReturnType<typeof userEvent.setup>, el: Element) =>
    expect(user.click(el)).rejects.toThrow(/pointer-events/);

  it("배지 줄 — 줄 자체, 방향·영향 배지, 준비 중 배지는 포인터를 받지 않는다", async () => {
    const user = userEvent.setup();
    renderWithPointerCss(<TopicCard card={card({ fallback: true })} />);

    const direction = screen.getByText("중립");
    await rejectsPointer(user, direction);
    await rejectsPointer(user, screen.getByText("직접 영향"));
    await rejectsPointer(user, screen.getByText(SUMMARY_PENDING_LABEL));
    // 줄(배지들의 부모) 자체 — 여백을 누른 것에 해당한다
    await rejectsPointer(user, direction.parentElement!);
  });

  it("칩 줄 — 줄 자체는 포인터를 받지 않는다 (배지 줄과 따로 잰다: 한쪽만 되돌려도 잡혀야 한다)", async () => {
    const user = userEvent.setup();
    renderWithPointerCss(<TopicCard card={card()} />);

    const chip = screen.getByRole("link", { name: "기아" });
    await rejectsPointer(user, chip.parentElement!);
  });

  it("업종 배지·키워드 칩·제목 링크는 여전히 눌린다 — 각자 자기 목적지가 있다", async () => {
    const user = userEvent.setup();
    renderWithPointerCss(<TopicCard card={card()} />);

    await user.click(screen.getByRole("link", { name: "자동차" }));
    await user.click(screen.getByRole("link", { name: "기아" }));
    await user.click(screen.getByRole("link", { name: "기아 3분기 실적, 시장 기대치 상회" }));
  });
});
