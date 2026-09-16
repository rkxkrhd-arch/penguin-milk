import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CountryCode } from "@/api/news";
import { CountryFallbackList } from "../CountryFallbackList";

const COUNTRIES: { code: CountryCode; name: string; topicCount: number | null }[] = [
  { code: "kr", name: "대한민국", topicCount: 4 },
  { code: "us", name: "미국", topicCount: 0 },
  { code: "cn", name: "중국", topicCount: null },
];

function renderList(selected: CountryCode | null = null) {
  const onSelect = vi.fn();
  render(<CountryFallbackList countries={COUNTRIES} selected={selected} onSelect={onSelect} />);
  return onSelect;
}

describe("CountryFallbackList — 지구본 아래 국가 목록", () => {
  it("토픽 수를 적는다 — 조회 실패는 숫자 대신 줄표다", () => {
    renderList();

    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    // `null`을 `0`으로 적으면 "오늘 토픽이 없다"는 거짓말이 된다.
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  /**
   * ★ **0건인 나라도 누를 수 있다.** 그 나라의 빈 상태를 보는 것도 답이므로 막지 않는다.
   * 흐리게 두는 것과 못 누르게 하는 것은 다르다(005 FR-007).
   */
  it("★ 0건인 나라도 고를 수 있다", async () => {
    const onSelect = renderList();

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));

    expect(onSelect).toHaveBeenCalledWith("us");
  });

  /**
   * 고른 상태를 색으로만 알리지 않는다. 테두리와 글자 굵기는 보이는 신호이고, 눌렸다는 사실은
   * 보조 기술에도 있어야 한다(`AGENTS.md §6`).
   */
  it("고른 나라는 `aria-pressed`로도 알린다", () => {
    renderList("kr");

    expect(screen.getByRole("button", { name: /대한민국/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: /미국/ })).toHaveAttribute("aria-pressed", "false");
  });

  /**
   * `data-topics`는 화면 안내가 읽는다(001 FR-042 · S15P21E103-190). 브리핑이 0건인 나라에
   * 걸리면 안내의 `다른 나라 보기`가 이 값으로 뉴스가 있는 나라를 고른다.
   */
  it("화면 안내가 읽을 토픽 수를 속성으로 남긴다", () => {
    const { container } = render(
      <CountryFallbackList countries={COUNTRIES} selected={null} onSelect={() => {}} />,
    );

    const counts = [...container.querySelectorAll("li")].map((li) => li.dataset.topics);
    expect(counts).toEqual(["4", "0", "0"]);
  });
});
