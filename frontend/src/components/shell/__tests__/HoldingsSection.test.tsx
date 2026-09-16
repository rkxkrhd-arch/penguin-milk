import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HoldingsSection, type HoldingRow } from "../HoldingsSection";

/**
 * 보유 종목 구획 — S9 포트폴리오와 S10 지갑이 **같은 것**을 그린다.
 *
 * <p>두 화면이 각자 목록을 그리다 갈렸고("레이아웃이 다르다"는 신고가 두 번), 2026-09-08에
 * 구획째 공용으로 올렸다. <b>여기가 깨지면 두 화면이 함께 깨진다</b> — 그것이 이 층에 가드를
 * 두는 이유다. 화면 쪽 테스트는 "무엇을 넘기고 무엇을 안 넘기는가"만 본다.
 */

function row(over: Partial<HoldingRow> = {}): HoldingRow {
  return {
    companyId: 1,
    name: "삼성전자",
    industry: "semiconductor",
    weightPct: 21.04,
    valueKrw: 1_424_000,
    returnPct: 0.28,
    ...over,
  };
}

describe("HoldingsSection — 보유 종목", () => {
  it("업종·비중·평가액·수익률을 그린다", () => {
    render(<HoldingsSection rows={[row()]} />);

    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    expect(screen.getByText("반도체")).toBeInTheDocument();
    expect(screen.getByText("비중 21.04%")).toBeInTheDocument();
    expect(screen.getByText("₩1,424,000")).toBeInTheDocument();
    expect(screen.getByText("+0.28%")).toBeInTheDocument();
  });

  /**
   * 업종 배지를 눌렀을 때 아무 일도 일어나지 않는다는 신고에서 나온 규칙이다. 배지에만 링크를
   * 걸면 이름과 금액이 죽은 자리가 되므로 <b>줄 전체</b>가 링크여야 하고, 그 사실은 배지가
   * 링크 <b>안에</b> 있다는 것으로만 확인된다.
   */
  it("줄 전체가 그 종목 상세로 가는 링크다 — 업종 배지도 그 안에 있다", () => {
    render(<HoldingsSection rows={[row()]} />);

    const link = screen.getByRole("link", { name: /삼성전자/ });
    expect(link).toHaveAttribute("href", "/stocks?company=1");
    expect(link).toContainElement(screen.getByText("반도체"));
  });

  it("비중이 큰 것부터 세운다 — 받은 순서를 그대로 쓰지 않는다", () => {
    render(
      <HoldingsSection
        rows={[
          row({ companyId: 1, name: "삼성전자", weightPct: 12.5 }),
          row({ companyId: 2, name: "엔비디아", weightPct: 40.2 }),
          row({ companyId: 3, name: "현대차", weightPct: 21 }),
        ]}
      />,
    );

    // 바로 위 자산 구성이 큰 조각부터 세운다 — 어긋나면 같은 자산을 두 순서로 읽게 된다
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([
      expect.stringContaining("엔비디아"),
      expect.stringContaining("현대차"),
      expect.stringContaining("삼성전자"),
    ]);
  });

  /**
   * ★ 두 화면의 차이는 <b>데이터가 정하는 것만</b> 남는다. 수량·달러 현재가는 지갑에서만
   * 채워지고, 남의 포트폴리오에서는 계약이 그 필드를 주지 않는다(FR-015 · 헌법 VII).
   */
  it("★ 수량·현재가는 받았을 때만 그린다", () => {
    const { rerender } = render(<HoldingsSection rows={[row()]} />);

    expect(screen.queryByText(/주$/)).toBeNull();
    expect(screen.queryByText(/현재가/)).toBeNull();

    rerender(<HoldingsSection rows={[row({ qty: 3, priceUsd: 412.3 })]} />);

    expect(screen.getByText("3주")).toBeInTheDocument();
    expect(screen.getByText("현재가 $412.30")).toBeInTheDocument();
  });

  /**
   * ★ 지갑이 원화 손익(`pnlKrw`)의 부호로 색을 정하고 있었다. 보이는 값으로 판정하지 않으면
   * `-0.004%`가 **`-0.00%`로 쓰인 채 분홍**이 된다 — `AGENTS.md §1`이 금지하는 그 모양이다.
   */
  it("★ 퍼센트의 색은 보이는 값으로 판정한다", () => {
    render(<HoldingsSection rows={[row({ returnPct: -0.004 })]} />);

    // `-0.004`는 `0.00%`로 쓰인다(`(-0).toFixed(2)`). 그 값으로 판정하므로 색은 무채색이다.
    const shown = screen.getByText("0.00%");
    expect(shown.className).toContain("text-ink-dim");
    expect(shown.className).not.toContain("neon-pink");
  });

  it("보유가 없으면 빈 상태 문구를 낸다 — 현금 행으로 목록을 채우지 않는다", () => {
    render(<HoldingsSection rows={[]} />);

    // 현금 비중은 위 자산 구성 막대와 범례가 갖는다. 한 화면에 같은 수를 두 번 쓰지 않는다.
    expect(screen.getByText("아직 보유한 종목이 없습니다.")).toBeInTheDocument();
    expect(screen.queryByText("현금")).toBeNull();
  });
});
