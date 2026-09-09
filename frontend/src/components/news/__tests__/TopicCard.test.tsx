import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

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
