import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { components } from "@/api/schema";
import { TopicRow, topicTitle } from "../TopicRow";

type Topic = components["schemas"]["TopicRow"];

function topic(over: Partial<Topic> = {}): Topic {
  return {
    id: 7,
    date: "2026-08-31",
    country: { code: "us", name: "미국", viewOnly: false },
    industry: "semiconductor",
    title: "AI 칩 수요 급증",
    direction: "up",
    impact: "direct",
    keywords: [{ id: 1, term: "반도체" }],
    ...over,
  };
}

describe("TopicRow — 필드 구성", () => {
  /**
   * ★ `screens.md §5`가 **다섯 개**를 정했다 — 국가 배지 · 날짜 · 제목 · 방향 · 영향.
   * 업종을 여섯 번째로 넣었다가 뺐다(코드리뷰 2026-09-02). 스펙에 없는 것을 더하면
   * 행이 길어지고 §8의 모바일 2줄이 깨진다.
   */
  it("업종을 렌더하지 않는다 — §5가 정한 필드는 다섯이다", () => {
    render(<TopicRow topic={topic()} />);

    expect(screen.getByText("미국")).toBeInTheDocument();
    expect(screen.getByText("8/31")).toBeInTheDocument();
    expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument();
    expect(screen.getByText("호재")).toBeInTheDocument();
    expect(screen.getByText(/직접/)).toBeInTheDocument();
    // 업종은 없다
    expect(screen.queryByText(/반도체/)).toBeNull();
  });

  /**
   * ★ §8 — *"관련 뉴스 행은 모바일에서 **2줄**(배지·날짜·방향 / 제목 전폭 326)"*.
   *
   * 그래서 **DOM 순서가 메타 먼저, 제목 나중**이어야 한다. 제목을 먼저 두고 `basis-full`을
   * 주면 제목이 한 줄, 방향·영향이 밀려 또 한 줄 — **모바일이 3줄**이 된다(첫 구현이 그랬다).
   * 데스크톱에서는 `sm:order-*`가 제목을 가운데로 끌어온다.
   */
  it("★ DOM 순서가 메타 → 제목이다 (§8 모바일 2줄)", () => {
    const { container } = render(<TopicRow topic={topic()} />);
    const texts = [...container.querySelectorAll("a > span")].map((s) => s.textContent);

    // 제목이 마지막이다 — 앞에 오면 모바일이 3줄이 된다
    expect(texts[texts.length - 1]).toBe("AI 칩 수요 급증");
    expect(texts[0]).toBe("미국");
    expect(texts[1]).toBe("8/31");
  });

  it("데스크톱에서는 제목이 메타 사이로 온다 — sm:order로만 바꾼다", () => {
    const { container } = render(<TopicRow topic={topic()} />);
    const html = container.innerHTML;

    expect(html).toContain("sm:order-2"); // 제목
    expect(html).toContain("sm:order-3"); // 방향·영향
  });

  it("혼조에는 의미색을 칠하지 않는다 — 오른 것도 내린 것도 아니다", () => {
    render(<TopicRow topic={topic({ direction: "mixed" })} />);
    expect(screen.getByText("혼조").className).toContain("text-ink-dim");
  });

  it("국가색 tint 클래스가 실제로 붙는다", () => {
    const { container } = render(
      <TopicRow topic={topic({ country: { code: "jp", name: "일본", viewOnly: true } })} />,
    );
    expect(container.innerHTML).toContain("bg-country-jp/10");
  });
});

/**
 * ★ 계약은 `title: string`(non-null)인데 `schema.sql:136`이 NULL을 허용하고 002 백엔드가
 * 그대로 내린다(요청 ⑤, 미해결). **타입이 거짓말을 하는 자리**라 런타임으로 막는다 —
 * TypeScript는 이 분기를 요구하지 않으므로 이 테스트가 유일한 가드다.
 */
describe("topicTitle — 제목이 없을 때", () => {
  it("키워드 나열로 대체한다", () => {
    expect(
      topicTitle({
        title: null as unknown as string,
        date: "2026-08-31",
        keywords: [
          { id: 1, term: "반도체" },
          { id: 2, term: "수출" },
        ],
      }),
    ).toBe("반도체 · 수출");
  });

  it("키워드도 없으면 날짜로 대체한다 — 빈 줄을 그리지 않는다", () => {
    expect(
      topicTitle({ title: null as unknown as string, date: "2026-08-31", keywords: [] }),
    ).toBe("8/31 토픽");
  });

  it("제목이 있으면 그대로 쓴다", () => {
    expect(topicTitle({ title: "유가 반등", date: "2026-08-24", keywords: [] })).toBe("유가 반등");
  });
});
