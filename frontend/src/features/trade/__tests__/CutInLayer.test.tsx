import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { CutInLayer } from "../CutInLayer";

/**
 * 컷인 "같은 조건 하루 1회" (004 FR-016·R-10).
 *
 * <p>003이 남긴 미결 사항이었다 — 표시 이력을 어디에 둘지 정해지지 않아 매번 떴다.
 * 서버에 둘 자리가 없어서(헌법 V·VI) 화면의 `localStorage`로 정했고, 이 테스트가 그 계약이다.
 *
 * <p><b>기록 시점이 표시 순간이 아니라 퇴장 순간</b>인 것도 함께 굳힌다. 이미지 파일이 없어
 * 사라진 날까지 "봤다"로 세면 그날을 날린다.
 */
describe("CutInLayer 하루 1회", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("처음에는 보여 준다", () => {
    render(<CutInLayer cutInKey="genius" />);

    expect(screen.getByRole("presentation", { hidden: true })).toBeInTheDocument();
  });

  it("퇴장한 뒤 다시 마운트하면 같은 날에는 안 보여 준다", async () => {
    const first = render(<CutInLayer cutInKey="genius" />);
    // 화면 클릭이 즉시 퇴장이고, 그때 기록한다
    document.body.click();
    await waitFor(() => expect(window.localStorage.length).toBeGreaterThan(0));
    first.unmount();

    const { container } = render(<CutInLayer cutInKey="genius" />);

    expect(container).toBeEmptyDOMElement();
  });

  it("다른 조건은 따로 센다 — genius를 봤어도 hodl은 보여 준다", async () => {
    const first = render(<CutInLayer cutInKey="genius" />);
    document.body.click();
    await waitFor(() => expect(window.localStorage.length).toBeGreaterThan(0));
    first.unmount();

    render(<CutInLayer cutInKey="hodl" />);

    expect(screen.getByRole("presentation", { hidden: true })).toBeInTheDocument();
  });

  it("어제 본 기록은 오늘을 막지 않는다", () => {
    window.localStorage.setItem("cutin:genius:2020-01-01", "1");

    render(<CutInLayer cutInKey="genius" />);

    expect(screen.getByRole("presentation", { hidden: true })).toBeInTheDocument();
  });

  it("조건별로 한 줄만 남는다 — 지난 날짜 기록은 지운다", async () => {
    window.localStorage.setItem("cutin:genius:2020-01-01", "1");
    window.localStorage.setItem("cutin:genius:2020-01-02", "1");

    render(<CutInLayer cutInKey="genius" />);
    document.body.click();

    await waitFor(() => {
      const keys = Object.keys(window.localStorage).filter((k) => k.startsWith("cutin:genius:"));
      expect(keys).toHaveLength(1);
      expect(keys[0]).not.toContain("2020");
    });
  });

  it("cutInKey가 null이면 아무것도 그리지 않고 기록도 없다", () => {
    const { container } = render(<CutInLayer cutInKey={null} />);

    expect(container).toBeEmptyDOMElement();
    expect(window.localStorage.length).toBe(0);
  });
});
