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
import { CompanyCard } from "../CompanyCard";

type Card = components["schemas"]["CompanyCard"];

const KR: Card["company"] = {
  id: 1,
  market: "KR",
  code: "005930",
  name: "삼성전자",
  industry: "semiconductor",
  currency: "KRW",
};

const US: Card["company"] = {
  id: 5,
  market: "US",
  code: "NVDA",
  name: "엔비디아",
  industry: "semiconductor",
  currency: "USD",
};

function card(over: Partial<Card> = {}): Card {
  return {
    company: KR,
    price: 41_104.21,
    priceKrw: 41_104,
    changePct: -2.08,
    volumeRatio: 0.52,
    newsCount: 6,
    badge: null,
    ...over,
  };
}

describe("CompanyCard — FR-004 · SC-003", () => {
  /**
   * ★ **SC-003 — 카드에 재무 지표 0장.** 3급 정보는 상세 화면에만 둔다(헌법 II).
   *
   * 이 단언이 지키는 것은 "무엇이 없는가"다. PER·PBR·부채비율 같은 것을 카드에 더하려면
   * 계약에 필드를 먼저 넣어야 하고, 그러면 `ScreenerControllerTest`의 필드 목록 단언이
   * 먼저 깨진다. 여기는 그 두 번째 그물이다.
   */
  it("★ 재무 지표를 그리지 않는다 — 정렬 뱃지가 없으면 지표 글자도 없다", () => {
    render(<CompanyCard card={card()} />);

    for (const label of ["PER", "PBR", "부채", "영업이익", "영업이익률", "현금흐름", "매출 YoY"]) {
      expect(screen.queryByText(new RegExp(label))).toBeNull();
    }
  });

  it("코드·이름·원화·등락률·배수·토픽 칩이 있다", () => {
    render(<CompanyCard card={card()} />);

    expect(screen.getByText("005930")).toBeInTheDocument();
    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    expect(screen.getByText("₩41,104")).toBeInTheDocument();
    expect(screen.getByText("-2.08%")).toBeInTheDocument();
    expect(screen.getByText(/거래량 0\.5×/)).toBeInTheDocument();
    expect(screen.getByText("토픽 6건")).toBeInTheDocument();
  });

  /** FR-004 — **토픽 0건이면 칩을 숨긴다.** `토픽 0건`은 정보가 아니라 잡음이다. */
  it("★ 토픽 0건이면 칩을 숨긴다", () => {
    render(<CompanyCard card={card({ newsCount: 0 })} />);
    expect(screen.queryByText(/토픽/)).toBeNull();
  });

  /** FR-023 — 배수가 없으면 `0×`로 때우지 않는다(거래일 20일 미만). */
  it("배수가 null이면 배수 칩만 없다 — 0×를 그리지 않는다", () => {
    render(<CompanyCard card={card({ volumeRatio: null })} />);
    expect(screen.queryByText(/거래량/)).toBeNull();
    expect(screen.getByText("토픽 6건")).toBeInTheDocument();
  });

  /**
   * ★ 칩이 둘 다 없어도 **줄 높이는 남는다** — 없애면 그 카드만 짧아져 그리드가
   * 들쭉날쭉해진다. `ScreenerService.badge()`가 값 없어도 뱃지를 만드는 것과 같은 판단이고,
   * 예전에는 두 컴포넌트가 같은 배치 문제에 반대 규칙을 적용했다(코드리뷰 2026-09-02).
   */
  it("★ 칩이 둘 다 없어도 칩 줄의 높이는 남는다", () => {
    const { container } = render(<CompanyCard card={card({ volumeRatio: null, newsCount: 0 })} />);

    expect(screen.queryByText(/거래량/)).toBeNull();
    expect(screen.queryByText(/토픽/)).toBeNull();
    // 높이를 잡아 둔 빈 줄이 있다
    expect(container.querySelector(".h-4")).toBeInTheDocument();
  });

  /**
   * ★ FR-004 — **2배 이상은 강조.** 색만으로 말하지 않으므로 아이콘과 sr-only 문구가 함께 온다
   * (AGENTS.md §6).
   */
  it("★ 배수 2배 이상은 강조하고 색 아닌 채널도 함께 준다", () => {
    const { container } = render(<CompanyCard card={card({ volumeRatio: 3.24 })} />);

    expect(screen.getByText(/거래량 3\.2×/).className).toContain("text-neon-blue");
    expect(screen.getByText("평소보다 많이 거래됨")).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("경계값 2.0배도 강조다 — 서버 SPIKE_MULTIPLE과 같은 포함 기준", () => {
    render(<CompanyCard card={card({ volumeRatio: 2 })} />);
    expect(screen.getByText(/거래량 2\.0×/).className).toContain("text-neon-blue");
  });

  /**
   * ★ **표시와 강조가 같은 편에 선다.** 예전에는 `1.99`가 `거래량 2.0×`로 쓰이면서 강조는
   * 안 붙어, 같은 화면에 `2.0×` 강조된 카드와 안 된 카드가 나란히 섰다 — 같은 숫자에 반대
   * 의미다. **그리고 이 테스트가 그 모순을 정답으로 잠가 뒀다**(코드리뷰 2026-09-02).
   *
   * 표기를 버림으로 낮춰 해결했다. 판정을 반올림값으로 바꾸면 차트(서버 `Bar.spike`)와
   * 갈리므로 그쪽은 건드리지 않았다.
   */
  it("★ 2배 미만은 2.0×로 쓰이지 않는다 — 표시와 강조가 어긋나지 않는다", () => {
    render(<CompanyCard card={card({ volumeRatio: 1.9987 })} />);

    const chip = screen.getByText(/거래량/);
    expect(chip.textContent).toContain("1.9×");
    expect(chip.textContent).not.toContain("2.0×");
    expect(chip.className).not.toContain("text-neon-blue");
  });

  it("강조된 배수는 표기도 2.0× 이상이다", () => {
    render(<CompanyCard card={card({ volumeRatio: 2.04 })} />);

    const chip = screen.getByText(/거래량/);
    expect(chip.textContent).toContain("2.0×");
    expect(chip.className).toContain("text-neon-blue");
  });

  /** FR-006 — 미국 종목은 원화 주 · 달러 보조. 상세와 **같은 컴포넌트**를 쓴다(FR-026). */
  it("미국 종목은 달러를 병기하고 국내는 원화만이다", () => {
    const { unmount } = render(
      <CompanyCard card={card({ company: US, price: 205.83, priceKrw: 284_916 })} />,
    );
    expect(screen.getByText("₩284,916")).toBeInTheDocument();
    expect(screen.getByText("$205.83")).toBeInTheDocument();
    unmount();

    render(<CompanyCard card={card()} />);
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  /**
   * ★ **원화와 달러가 한 줄에 온다** (2026-09-07 오너 결정 · `DualCurrency` §카드만 한 줄인 이유).
   *
   * 달러를 원화 아래에 쌓으면 미국 카드만 한 줄 길어지고, 두 시장이 섞인 그리드에서 같은 행의
   * 국내 카드 아래가 빈다. jsdom은 높이를 재지 못하므로 **높이를 만드는 구조**를 단언한다:
   * 두 숫자가 같은 부모 안에 있고(= 한 줄), 원화가 먼저이며, 밑줄이 맞춰져 있다.
   *
   * `items-baseline`까지 보는 이유는 크기가 24와 14로 다르기 때문이다 — 가운데 정렬로 두면
   * 한 줄이 되고도 작은 쪽이 떠 보여, 눕힌 것이 실수처럼 읽힌다.
   */
  it("★ 미국 종목의 원화·달러는 한 줄이고 원화가 먼저다", () => {
    render(<CompanyCard card={card({ company: US, price: 205.83, priceKrw: 284_916 })} />);

    const krw = screen.getByText("₩284,916");
    const usd = screen.getByText("$205.83");

    expect(krw.parentElement).toBe(usd.parentElement);
    expect(krw.compareDocumentPosition(usd) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(krw.parentElement?.className).toContain("items-baseline");
  });

  /**
   * ★ 그래서 **미국 카드에 국내 카드보다 많은 줄이 생기지 않는다** — 위 테스트가 지키는 구조의
   * 목적이 이것이다. 달러가 줄을 하나 더 만들면 이 개수가 갈린다.
   */
  it("★ 미국 카드와 국내 카드의 줄 수가 같다", () => {
    const us = render(
      <CompanyCard card={card({ company: US, price: 205.83, priceKrw: 284_916 })} />,
    );
    const usLines = us.container.querySelectorAll("p").length;
    us.unmount();

    const kr = render(<CompanyCard card={card()} />);
    expect(kr.container.querySelectorAll("p").length).toBe(usLines);
  });

  it("카드를 누르면 그 종목 상세로 간다 (FR-007)", () => {
    render(<CompanyCard card={card()} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/stocks/1");
  });
});

describe("CompanyCard — 첫 줄 (2026-09-07 오너 결정)", () => {
  /**
   * ★ **이름이 왼쪽 1급, 코드가 오른쪽 보조다.** 시장 탭을 걷어 두 시장을 한 목록에 섞으면서
   * 훑어 찾는 단위가 코드에서 이름으로 바뀌었다(`NameRow` docblock).
   *
   * DOM 순서로 단언한다 — 클래스만 보면 자리가 바뀌었는지 알 수 없고, 순서만 보면 강조가
   * 따라왔는지 알 수 없어 **둘을 함께** 본다. 예전 배치(코드 왼쪽·굵게)에서는 둘 다 깨진다.
   */
  it("★ 이름이 코드보다 앞에 오고 굵은 쪽은 이름이다", () => {
    render(<CompanyCard card={card()} />);

    const name = screen.getByText("삼성전자");
    const code = screen.getByText("005930");

    expect(name.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(name.className).toContain("font-bold");
    expect(code.className).not.toContain("font-bold");
  });

  /**
   * ★ 국기는 이모지 금지 규칙(AGENTS.md §6)의 예외이고, **국가명을 텍스트로 남긴다** —
   * 스크린리더는 국기를 읽지 않으므로 이 줄이 없으면 그 사용자에게 시장 정보가 사라진다.
   * 카드에 국가색이 없어 국기가 유일한 시각 채널인 자리다.
   */
  it("★ 시장에 맞는 국기와 국가명이 코드 옆에 온다", () => {
    const { unmount } = render(<CompanyCard card={card()} />);
    expect(screen.getByText("🇰🇷")).toBeInTheDocument();
    expect(screen.getByText("대한민국")).toBeInTheDocument();
    unmount();

    render(<CompanyCard card={card({ company: US })} />);
    expect(screen.getByText("🇺🇸")).toBeInTheDocument();
    expect(screen.getByText("미국")).toBeInTheDocument();
  });

  /** 이모지 자체는 읽히지 않게 한다 — 국가명 텍스트가 그 이름을 맡는다. */
  it("국기 이모지는 aria-hidden이다", () => {
    render(<CompanyCard card={card()} />);
    expect(screen.getByText("🇰🇷")).toHaveAttribute("aria-hidden");
  });

  /**
   * ★ 국기 맵을 새로 만들지 않는다 — `lib/country`의 것 하나를 쓴다(005에서 네 벌이었다).
   *
   * 계약에 없는 시장이 오면 `marketCountry`가 **소문자로 내린 시장 코드**를 내고, 그것이
   * 국가 코드와 같으면(`JP` → `jp`) 그 국가로 그려진다. 005가 이미 다섯 국가의 국기를 들고
   * 있어서 생기는 성질이고, 거래소를 나라 이름으로 부르는 관례상 대개 맞는 그림이다.
   *
   * ⚠️ 이 테스트는 그 동작을 **허가하는 것이 아니라 고정하는 것**이다. 계약이 시장을 늘리면
   * `MARKET_COUNTRY`(= `Record<Market, CountryCode>`)에서 컴파일이 먼저 막히므로 맵을 채우지
   * 않고 배포될 수는 없다.
   */
  it("시장 코드가 국가 코드와 같으면 그 국가로 그려진다", () => {
    render(<CompanyCard card={card({ company: { ...KR, market: "JP" as never } })} />);

    expect(screen.getByText("🇯🇵")).toBeInTheDocument();
    expect(screen.getByText("일본")).toBeInTheDocument();
  });

  /**
   * ★ 그 밖의 값은 **백기 + 코드 그대로**다. `undefined`나 빈 자리를 남기지 않는다 —
   * 국기 자리가 비면 카드 첫 줄의 오른쪽 정렬이 종목마다 어긋난다.
   */
  it("★ 모르는 시장은 백기이고 자리가 비지 않는다", () => {
    render(<CompanyCard card={card({ company: { ...KR, market: "XX" as never } })} />);

    expect(screen.getByText("🏳")).toBeInTheDocument();
    expect(screen.getByText("xx")).toBeInTheDocument();
    expect(screen.getByText("005930")).toBeInTheDocument();
  });
});

describe("CompanyCard — 정렬 뱃지 (FR-005)", () => {
  /**
   * ★ 헌법 II — **절대값 단독 금지.** `PER 8.0`만 보여주면 사용자가 높은지 낮은지 알 수 없다.
   * 업종 평균 병기가 이 뱃지의 존재 조건이다.
   */
  it("★ PER 뱃지에 업종 평균이 병기된다", () => {
    render(
      <CompanyCard card={card({ badge: { metric: "per", value: 8, industryAvg: 17.4285 } })} />,
    );

    expect(screen.getByText("8.0")).toBeInTheDocument();
    expect(screen.getByText(/업종 17\.4/)).toBeInTheDocument();
  });

  /** 매출 YoY는 서버가 0~1 소수로 준다 — 화면이 퍼센트로 바꾸고 부호를 붙인다. */
  it("매출 YoY 뱃지는 퍼센트로 부호와 함께 그린다", () => {
    render(
      <CompanyCard
        card={card({ badge: { metric: "revenue_yoy", value: 0.22, industryAvg: 0.09 } })}
      />,
    );

    expect(screen.getByText("+22%")).toBeInTheDocument();
    expect(screen.getByText(/업종 \+9%/)).toBeInTheDocument();
  });

  /** FR-023 — 값이 없으면 `공시 자료 없음`. 0이나 `-`로 표시하지 않는다. */
  it("★ 값이 없으면 `공시 자료 없음`이고 0을 그리지 않는다", () => {
    render(
      <CompanyCard card={card({ badge: { metric: "per", value: null, industryAvg: 17.4 } })} />,
    );

    expect(screen.getByText("공시 자료 없음")).toBeInTheDocument();
    expect(screen.queryByText("0.0")).toBeNull();
  });

  /**
   * 상세 화면의 참고 지표는 업종 평균이 없으면 **지표를 숨기지만**(FR-023a),
   * 카드는 숨길 수 없다 — 그 값이 지금 정렬 기준이라 감추면 왜 이 순서인지가 사라진다.
   */
  it("업종 평균이 없어도 뱃지 자체는 남는다 — 정렬 기준이 보여야 한다", () => {
    render(
      <CompanyCard card={card({ badge: { metric: "per", value: 8, industryAvg: null } })} />,
    );

    expect(screen.getByText("8.0")).toBeInTheDocument();
    expect(screen.queryByText(/업종 /)).toBeNull();
  });

  it("뱃지가 null이면 그 줄이 아예 없다 — change·volume 정렬", () => {
    render(<CompanyCard card={card({ badge: null })} />);
    expect(screen.queryByText("PER")).toBeNull();
    expect(screen.queryByText(/공시 자료 없음/)).toBeNull();
  });
});
