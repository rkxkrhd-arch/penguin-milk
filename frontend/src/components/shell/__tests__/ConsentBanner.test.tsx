import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ConsentBanner, CONSENT_ACCEPT, CONSENT_DECLINE } from "../ConsentBanner";
import { resetAnalyticsConsentCache } from "@/lib/analytics";

/** `layout.tsx`가 그리는 포털 자리를 테스트에서 만들어 준다. */
function withDialogRoot() {
  const root = document.createElement("div");
  root.id = "dialog-root";
  document.body.appendChild(root);
}

/**
 * 방문 기록 수집 동의 배너.
 *
 * <p><b>여기서 지키는 것은 "한 번 답하면 다시 묻지 않는다"와 "거부도 답이다"다.</b>
 * 거부를 안 고른 것으로 취급하면 매번 다시 뜨고, 사용자는 결국 동의를 누른다.
 */
describe("ConsentBanner", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    window.localStorage.clear();
    resetAnalyticsConsentCache();
    withDialogRoot();
  });

  it("아직 안 골랐으면 두 선택지를 같은 무게로 보여 준다", () => {
    render(<ConsentBanner />);

    const accept = screen.getByRole("button", { name: CONSENT_ACCEPT });
    const decline = screen.getByRole("button", { name: CONSENT_DECLINE });

    // 한쪽만 크면 받아 낸 동의의 근거가 약해진다. `Button`의 크기 값 자체를 적으면
    // 그 값이 바뀔 때 애먼 테스트가 깨지므로, 두 버튼이 **서로 같은지**만 본다.
    const sizeOf = (el: Element) =>
      el.className
        .split(" ")
        .filter((c) => /^(px-|py-|text-(xs|sm|base|lg|xl)$)/.test(c))
        .sort()
        .join(" ");
    expect(sizeOf(decline)).toBe(sizeOf(accept));
    expect(sizeOf(accept)).not.toBe("");
  });

  it("거부를 누르면 배너가 사라지고 그 답이 남는다", async () => {
    const user = userEvent.setup();
    render(<ConsentBanner />);

    await user.click(screen.getByRole("button", { name: CONSENT_DECLINE }));

    expect(screen.queryByRole("button", { name: CONSENT_DECLINE })).toBeNull();
    expect(window.localStorage.getItem("consent:analytics")).toBe("denied");
  });

  it("이미 답한 사람에게는 뜨지 않는다", () => {
    window.localStorage.setItem("consent:analytics", "granted");
    resetAnalyticsConsentCache();

    render(<ConsentBanner />);

    expect(screen.queryByRole("button", { name: CONSENT_ACCEPT })).toBeNull();
  });
});
