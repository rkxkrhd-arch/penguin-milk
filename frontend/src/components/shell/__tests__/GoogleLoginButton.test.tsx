import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * 뉴스·랭킹의 구글 로그인 버튼 (001 FR-007 · 2026-09-18 오너 요청).
 *
 * <p>여기서 지키는 것은 <b>"같은 곳으로 나가는 버튼이 화면마다 다르게 보이지 않는다"</b>이다.
 * 이 버튼은 한동안 `primary`(시안 채움)에 글자만 있었고 랜딩만 흰 면에 G 마크를 달고 있었다.
 * 두 모습이 다시 갈리면 사용자는 같은 로그인을 서로 다른 기능으로 본다.
 *
 * <p><b>치수는 여기서 재지 않는다.</b> 랜딩은 `xl`, 이 카드는 `sm`이고 그렇게 갈리는 것이
 * 결정이다(오너가 범위에서 뺐다). 랜딩 쪽의 대비와 치수는 `LandingPage.test`가 잰다.
 */

const pathname = vi.hoisted(() => ({ current: "/news" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

import { GOOGLE_LOGIN_LABEL, GoogleLoginButton } from "../GoogleLoginButton";

/** 버튼은 링크다 — 구글로 나가는 하드 내비게이션이라 `<button>`으로 감싸지 않는다. */
const link = () => screen.getByRole("link", { name: GOOGLE_LOGIN_LABEL });

describe("GoogleLoginButton — 랜딩과 같은 색과 마크 (2026-09-18)", () => {
  it("★ 흰 면과 윤곽선을 갖는다 — 랜딩의 구글 버튼과 같은 변형이다", () => {
    render(<GoogleLoginButton />);

    const tokens = link().className.split(/\s+/);
    // 부분 일치가 아니라 토큰 단위로 본다 — `bg-white/80` 같은 값이 들어와도 잡아야 한다.
    expect(tokens).toContain("bg-white");
    expect(tokens).toContain("inset-ring-ink-faint");
    // 시안 채움으로 되돌아가면 여기서 깨진다. 그것이 이 단언의 일이다.
    expect(tokens).not.toContain("bg-neon-blue");
  });

  it("★ 글자는 흰 면 위에서 읽히는 색이다", () => {
    render(<GoogleLoginButton />);

    const tokens = link().className.split(/\s+/);
    // 흰 면 위 19.87:1. 다크의 `ink`는 밝은 글자색이라 흰 면 위에서 1.2:1로 사라진다.
    expect(tokens).toContain("text-on-accent");
    expect(tokens).not.toContain("text-ink");
  });

  /**
   * ★ 상표는 흉내 낼 수 없다. 네 색이 모두 살아 있어야 구글 로그인으로 읽히고,
   * `currentColor`로 바꾸면 한 색이 되어 제공자를 알아볼 수 없게 된다.
   */
  it("★ G 마크가 글자가 아니라 그림이고 네 색을 갖는다", () => {
    render(<GoogleLoginButton />);

    const mark = link().querySelector("svg");
    expect(mark).not.toBeNull();
    const fills = [...(mark?.querySelectorAll("path") ?? [])].map((el) => el.getAttribute("fill"));
    expect(fills).toEqual(expect.arrayContaining(["#EA4335", "#4285F4", "#FBBC05", "#34A853"]));
  });

  /**
   * ★ 마크가 이름을 만들지 않는다(`AGENTS.md §6`). `aria-hidden`을 빼면 접근 가능한 이름이
   * 마크까지 먹어 스크린리더가 같은 말을 두 번 읽는다. 위의 `link()`가 이름으로 찾는 것이
   * 이미 그 확인이지만, 속성 자체를 지우는 변경을 여기서 잡는다.
   */
  it("★ 마크는 읽히지 않는다 — 이름은 옆의 글자가 갖는다", () => {
    render(<GoogleLoginButton />);

    expect(link().querySelector("svg")).toHaveAttribute("aria-hidden");
  });

  /**
   * ⚠️ **마크가 버튼 높이를 가져가면 안 된다.** 높이는 글자 상자가 정하는데 `sm`의 `text-xs`는
   * 줄 상자가 16px이라, 랜딩과 같은 `size-5`(20px)를 달면 버튼이 4px 자란다. 이 버튼은 우측
   * 열에서 다른 카드들과 리듬을 맞춰 서 있다.
   */
  it("★ 마크가 글자 상자보다 크지 않다 — 크면 버튼 높이가 자란다", () => {
    render(<GoogleLoginButton />);

    expect(link().querySelector("svg")?.getAttribute("class")).toContain("size-4");
  });

  it("보던 자리로 돌아오게 하는 주소를 만든다 (001 FR-007)", () => {
    pathname.current = "/ranking";
    render(<GoogleLoginButton />);

    expect(link()).toHaveAttribute(
      "href",
      "/oauth2/authorization/google?returnTo=%2Franking",
    );
  });
});
