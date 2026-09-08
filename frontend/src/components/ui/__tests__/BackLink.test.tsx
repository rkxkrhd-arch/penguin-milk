import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BackLink } from "../BackLink";

/**
 * 나가는 길 — `목록으로`(S5) · `랭킹으로`(S9) · `뒤로`(S10).
 *
 * <p><b>단언하는 것은 렌더 결과가 아니라 눌렀을 때 일어난 일이다</b>(AGENTS.md §9). 이 컴포넌트가
 * 지키려는 것은 *"눌러도 아무 일이 없는 뒤로가기가 되지 않는다"* 하나라, 링크가 그려졌다는
 * 단언만으로는 그 규칙이 통째로 빠져도 통과한다.
 *
 * <p>실행하면 jsdom이 <code>Not implemented: navigation to another Document</code>를 찍는다.
 * <b>그게 통과의 증거다</b> — 기본 동작을 막지 않은 클릭이 실제로 링크를 따라갔다는 뜻이고,
 * jsdom에는 따라갈 문서가 없을 뿐이다.
 */

/** `history.length`는 prototype의 getter라 스파이를 걸 수 없다 — 자기 속성으로 덮는다. */
function withHistoryLength(length: number) {
  Object.defineProperty(window.history, "length", { value: length, configurable: true });
}

/** React 19는 루트 컨테이너에 리스너를 건다 — `document`에서 들어야 그 뒤에 실행된다. */
async function clickAndSeeIfPrevented(link: HTMLElement): Promise<boolean> {
  let prevented = false;
  const listen = (event: Event) => {
    prevented = event.defaultPrevented;
  };
  document.addEventListener("click", listen);
  await userEvent.click(link);
  document.removeEventListener("click", listen);
  return prevented;
}

afterEach(() => {
  Reflect.deleteProperty(window.history, "length");
  vi.restoreAllMocks();
});

describe("BackLink — 나가는 길", () => {
  it("history: 앞 기록이 있으면 온 길로 되돌아간다", async () => {
    withHistoryLength(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(
      <BackLink href="/" history>
        뒤로
      </BackLink>,
    );
    const prevented = await clickAndSeeIfPrevented(screen.getByRole("link", { name: "뒤로" }));

    expect(back).toHaveBeenCalledTimes(1);
    expect(prevented).toBe(true);
  });

  /**
   * ★ 이 테스트가 이 컴포넌트의 존재 이유다. 주소로 직접 열었거나 새 탭으로 연 사람에게는
   * 돌아갈 자리가 없다 — `history.back()`만 부르면 아무 일도 일어나지 않는 버튼이 된다.
   */
  it("★ history: 앞 기록이 없으면 링크가 그대로 동작한다", async () => {
    withHistoryLength(1);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(
      <BackLink href="/" history>
        뒤로
      </BackLink>,
    );
    const link = screen.getByRole("link", { name: "뒤로" });
    const prevented = await clickAndSeeIfPrevented(link);

    expect(back).not.toHaveBeenCalled();
    expect(prevented).toBe(false); // 기본 동작이 살아 있다 — `href`가 받는다
    expect(link).toHaveAttribute("href", "/");
  });

  it("history가 꺼져 있으면 앞 기록이 있어도 그 목적지로 간다", async () => {
    withHistoryLength(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(<BackLink href="/ranking">랭킹으로</BackLink>);
    const prevented = await clickAndSeeIfPrevented(screen.getByRole("link", { name: "랭킹으로" }));

    // S9·S5는 들어오는 문이 하나뿐이라 어디로 나가는지 이름으로 말한다.
    expect(back).not.toHaveBeenCalled();
    expect(prevented).toBe(false);
  });

  it("새 탭으로 여는 조작은 가로채지 않는다", async () => {
    withHistoryLength(3);
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

    render(
      <BackLink href="/" history>
        뒤로
      </BackLink>,
    );
    // 누른 키 상태는 **같은 인스턴스** 안에서만 이어진다 — `userEvent.click`을 그냥 부르면
    // 새 인스턴스가 만들어져 Ctrl이 풀린 채 눌린다(user-event v14).
    const user = userEvent.setup();
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "뒤로" }));
    await user.keyboard("{/Control}");

    // Ctrl-클릭은 "이 링크를 새 탭으로 열겠다"는 말이다 — 그 자리에서 뒤로 가면 안 된다.
    expect(back).not.toHaveBeenCalled();
  });

  it("아이콘은 이름을 만들지 않는다 — 링크 이름은 글자뿐이다", () => {
    render(<BackLink href="/stocks">목록으로</BackLink>);

    // 글자 `←`로 쓰면 스크린리더가 `leftwards arrow 목록으로`로 읽는다(AGENTS.md §6).
    expect(screen.getByRole("link", { name: "목록으로" })).toBeInTheDocument();
  });
});
