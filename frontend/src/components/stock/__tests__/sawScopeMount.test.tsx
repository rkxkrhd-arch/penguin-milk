import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("../StockDetailBody", () => ({ StockDetailBody: () => <div /> }));
vi.mock("./../PriceHeader", () => ({ PriceHeader: () => <div /> }));
vi.mock("@/features/trade/OrderPanel", () => ({ OrderPanel: () => <div /> }));
vi.mock("@/features/trade/MobileOrderBar", () => ({ MobileOrderBar: () => <div /> }));

/** 감싸졌는지만 본다 — 판정은 `SawScope.test.tsx`가 검사한다. */
vi.mock("@/features/trade/SawScope", () => ({
  SawScope: ({ companyId, children }: { companyId: number; children: ReactNode }) => (
    <div data-testid="saw-scope" data-company={String(companyId)}>
      {children}
    </div>
  ),
}));

import { StockDetailShell } from "../StockDetailShell";

/**
 * 껍데기가 확인 4항목의 클라이언트 경계를 세우는가 (003 FR-007 · S15P21E103-177).
 *
 * <p><b>이것이 끊겨 있던 고리다.</b> 판정하는 요소(차트·거래량·뉴스·지표)와 쓰는 곳(주문 패널)
 * 사이를 잇는 것이 없어서 네 항목이 언제나 `false`였고 확인율이 0%였다.
 *
 * <p>`StockDetailShell`은 <b>서버 컴포넌트</b>다(`AGENTS.md §8` — 배치만 하는 껍데기는 서버로
 * 남긴다). 그래서 값을 직접 만들 수 없고 `SawScope`를 세우는 것이 이 화면이 할 수 있는 전부다.
 * 그 한 줄이 지워지면 아래 단언이 빨개진다.
 */
describe("StockDetailShell — 확인 4항목 경계", () => {
  it("주문 패널이 든 트리를 SawScope로 감싼다", () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <StockDetailShell companyId={42} />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("saw-scope")).toHaveAttribute("data-company", "42");
  });
});
