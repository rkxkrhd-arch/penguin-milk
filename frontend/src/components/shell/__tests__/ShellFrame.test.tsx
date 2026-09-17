import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 셸의 골격 (001 FR-030~034 · 010 FR-016).
 *
 * ⚠️ **지켜야 할 것은 "예외가 랜딩 하나뿐"이다.** 001 FR-030은 내비와 콘텐츠의 분할을 라우트에
 * 따라 켜고 끄지 않는다고 정했고, 랜딩만 그 예외다(010 FR-016 · `hidesGlobalNav`). 예외가
 * 접두사 판정으로 새면 **모든 화면에서 내비가 사라진다.**
 *
 * ⚠️ **내비를 "그리지 않는 것"과 "렌더하지 않는 것"은 다르다.** 랜딩에서 레일 컴포넌트가
 * 마운트되면 훅은 그대로 돌아 환율 조회(`useFx`)가 나간다 — 랜딩이 쓰지 않는 값이다.
 * 그래서 호출된 경로 목록도 함께 본다(`AGENTS.md §9` — 실제로 일어난 일을 단언한다).
 */

const pathname = vi.hoisted(() => ({ current: "/news" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  // 하단 탭 바가 `?company=`를 읽는다(`navItems.hidesTabBar`) — 여기서는 늘 비어 있다.
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => undefined,
    delete: async () => undefined,
  },
}));

import { ShellFrame } from "../ShellFrame";
import { RAIL_TOGGLE_LABEL } from "../navItems";
import { useSideNavStore } from "@/lib/sidenav";

const FX = { rate: 1384.2, asOf: "2026-09-01T00:30:00Z", stale: false };

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShellFrame>
        <p>화면 내용</p>
      </ShellFrame>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  pathname.current = "/news";
  routes.map.set("/api/fx/usdkrw", FX);
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄" },
  });
  document.body.innerHTML = '<div id="tooltip-root"></div>';
  // 스토어는 모듈 싱글턴이라 앞 테스트의 펼침이 다음으로 샌다(`AGENTS.md §9`의 캐시 규칙과 같다).
  useSideNavStore.setState({ open: false });
  window.localStorage.clear();
});

describe("ShellFrame — 앱 화면", () => {
  it("내비와 배경 슬롯이 함께 있다 (001 FR-030)", async () => {
    renderShell();

    /*
     * ⚠️ **`전역` 내비는 트리에 둘이다.** 레일과 탭 바가 같은 이름을 갖고 폭으로 갈리는데
     * (`sm:flex` · `sm:hidden`), jsdom은 Tailwind를 적용하지 않으므로 둘 다 남는다. 브라우저에서는
     * 한쪽이 `display:none`이라 접근성 트리에서 빠진다. 그래서 레일이 있는지는 **레일만 갖는
     * 것**으로 본다 — 접고 펴는 토글이다(2026-09-14까지는 브랜드 마크였다).
     */
    expect(
      await screen.findByRole("button", { name: RAIL_TOGGLE_LABEL.closed }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("navigation", { name: "전역" })).toHaveLength(2);
    expect(document.getElementById("globe-backdrop")).not.toBeNull();
    expect(screen.getByText("화면 내용")).toBeInTheDocument();
  });

  /*
   * ★ **앱 화면도 같은 밤하늘을 쓴다** (2026-09-14). 2026-09-11에 바닥이 전부 밤이 되면서
   * "랜딩만 하늘을 깐다"는 구분이 사라졌다(오너: *"랜딩 배경을 그대로 가져오되 메인에서는
   * 오로라만 없애라"*). 나뉘는 것은 **노을빛 구름 한 겹**뿐이다.
   */
  it("★ 앱 화면도 같은 밤하늘을 갖는다 — 랜딩에서 들어와도 바닥이 바뀌지 않는다", () => {
    const { container } = renderShell();

    const sky = container.querySelector("[data-app-background]");
    expect(sky?.getAttribute("data-app-background")).toBe("app");
    expect(sky?.querySelector(".app-sky")).not.toBeNull();
  });

  /*
   * ★ **은하도 두 쪽이 함께 쓴다** (2026-09-17 오너 요청). 밤 배경색만 같고 은하가 랜딩에만
   * 있으면 랜딩에서 앱으로 들어오는 순간 바닥이 바뀌어 다른 서비스로 읽힌다.
   *
   * ⚠️ **여기서 재는 것은 "자리를 잡았는가"까지다.** 실제로 별무리가 그려졌는지는 WebGL이
   * 있어야 알 수 있고 jsdom에는 없다 — `GalaxyBackground`가 `WebGLRenderingContext`가 없으면
   * 상자만 남기고 물러난다. 그 물러남 자체도 이 단언이 지킨다: 상자가 없으면 WebGL이 있는
   * 환경에서도 캔버스가 붙을 곳이 없다.
   */
  it("★ 앱 화면도 은하를 갖는다 — 랜딩과 같은 바닥이어야 한다", () => {
    const { container } = renderShell();

    const sky = container.querySelector("[data-app-background]");
    // 배경이므로 낭독에서 빠지고 클릭도 가져가지 않는다(`screens.md §3`).
    const galaxy = sky?.querySelector("[aria-hidden].fixed.inset-0");
    expect(galaxy).not.toBeNull();
    expect(galaxy?.className).toContain("pointer-events-none");
  });

  it("★ 앱 화면에는 노을빛 구름이 없다 — 색 있는 빛 위에서 맨몸 2·3급 글자가 미달한다", () => {
    // 구름이 가장 진한 자리에서 `ink-dim` 4.05:1 · `ink-faint` 2.92:1이다(`AppBackground` 주석).
    const { container } = renderShell();

    expect(container.querySelector(".landing-glow")).toBeNull();
  });

  it("★ 랜딩에는 노을빛 구름이 있다 — 첫인상을 위한 장식이고 그 화면의 맨몸 글자는 1급뿐이다", () => {
    pathname.current = "/";

    const { container } = renderShell();

    expect(container.querySelector("[data-app-background]")?.getAttribute("data-app-background")).toBe("landing");
    expect(container.querySelector(".landing-glow")).not.toBeNull();
  });

  it("★ 가림막을 그리지 않는다 — 앱 화면의 지구본은 흐린 배경이라 늦게 와도 티가 없다", () => {
    renderShell();

    // 여기 그리면 22개 화면이 지형을 기다리는 검은 화면으로 시작한다(010 FR-020).
    expect(document.querySelector("[data-landing-loader]")).toBeNull();
  });

  it("배경 슬롯이 레일만큼 비켜선다 — 슬롯과 레일이 같은 상자여야 지구본 좌표가 맞는다", () => {
    renderShell();

    expect(document.getElementById("globe-backdrop")?.className).toContain("sm:left-16");
    expect(document.querySelector("main")?.parentElement?.className).toContain("sm:pl-16");
  });

  /**
   * ★ **레일을 펼치면 비우는 자리와 지구본 경계가 함께 따라간다** (2026-09-14).
   *
   * <p>셋 중 하나만 따라가지 않으면 화면은 멀쩡해 보이면서 어긋난다 — 콘텐츠가 레일 밑으로
   * 들어가거나(`pad`), 지구본이 화면 중앙에서 밀린다(`inset` · `screens.md §3` 배경 지구본).
   * 그래서 세 값을 `lib/sidenav`의 `RAIL` 한 줄에 두었고, 이 테스트가 그 줄을 지킨다.
   */
  it("★ 레일을 펼치면 콘텐츠와 지구본 슬롯이 같은 폭으로 비켜선다", async () => {
    renderShell();

    await userEvent.click(
      await screen.findByRole("button", { name: RAIL_TOGGLE_LABEL.closed }),
    );

    expect(document.getElementById("globe-backdrop")?.className).toContain("sm:left-56");
    expect(document.querySelector("main")?.parentElement?.className).toContain("sm:pl-56");
    // 접힌 값이 남아 있으면 두 클래스가 함께 서서 뒤에 선언된 쪽이 이긴다.
    expect(document.getElementById("globe-backdrop")?.className).not.toContain("sm:left-16");
  });
});

describe("ShellFrame — 랜딩 (010 FR-016)", () => {
  beforeEach(() => {
    pathname.current = "/";
  });

  it("★ 전역 내비를 렌더하지 않는다 — 레일도 탭 바도 없다", async () => {
    renderShell();

    await screen.findByText("화면 내용");
    expect(screen.queryAllByRole("navigation", { name: "전역" })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: RAIL_TOGGLE_LABEL.closed })).toBeNull();
  });

  it("★ 레일이 없으므로 환율을 부르지 않는다 — 이른 반환으로는 이 조건을 만족하지 못한다", async () => {
    renderShell();

    await screen.findByText("화면 내용");
    // 레일이 마운트되면 `useFx()`가 돌아 이 경로가 호출된다. 랜딩이 쓰지 않는 값이다.
    await waitFor(() => expect(routes.called).not.toContain("/api/fx/usdkrw"));
  });

  it("★ 배경 슬롯이 비켜서지 않는다 — 비켜서면 지구본이 화면 중앙에서 32px 밀린다", () => {
    renderShell();

    expect(document.getElementById("globe-backdrop")?.className).not.toContain("sm:left-16");
  });

  it("★ 밤하늘이 지구본 슬롯보다 **먼저** 온다 — 순서가 뒤집히면 지구본이 검정에 덮인다", () => {
    const { container } = renderShell();

    const night = container.querySelector("[data-app-background]");
    const globe = document.getElementById("globe-backdrop");
    expect(night).not.toBeNull();
    expect(globe).not.toBeNull();

    /*
     * ⚠️ **z가 아니라 순서로 가른다.** 둘 다 배경(`screens.md §3`의 0)이라 새 z를 만들 수
     * 없고, 같은 z에서는 문서 순서가 나중인 쪽이 위에 그려진다. 그래서 밤이 앞이어야 한다 —
     * 뒤집히면 잠긴 지구본이 검정에 덮여 배경 뒤에 있는 것처럼 보인다(2026-09-09에 겪었다).
     */
    expect(night!.compareDocumentPosition(globe!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(night!.className).toContain("z-0");
    expect(globe!.className).toContain("z-0");
  });

  it("★ 밤하늘은 스크롤과 함께 올라간다 — `fixed`면 여섯 칸 내내 따라다닌다", () => {
    const { container } = renderShell();

    const night = container.querySelector("[data-app-background]")!;
    // 지구본은 화면에 붙어 있고(`fixed`) 밤은 첫 칸의 것이다.
    expect(night.className).toContain("absolute");
    expect(night.className).not.toContain("fixed");
  });

  it("★ 밤하늘이 문서 전체를 덮는다 — `칸 수 × 100svh`로 적으면 칸이 길어지는 화면에서 하늘이 모자란다", () => {
    const { container } = renderShell();

    const night = container.querySelector<HTMLElement>("[data-app-background]")!;

    /*
     * ⚠️ **높이를 스스로 적지 않는다**(2026-09-10). 2026-09-09까지 `LANDING_PAGES.length × 100svh`를
     * 인라인 `style`로 적었는데, 세로가 짧거나 폭이 좁아 어느 칸이 뷰포트보다 길어지면 문서가
     * 그보다 길어져 **맨 아래 칸의 하늘이 사라지고** 새벽의 자리도 어긋났다. 셋째~다섯째 칸이
     * 밤 위의 흰 글자가 된 뒤로는 그 어긋남이 글자가 사라지는 것으로 나타난다.
     */
    expect(night.className).toContain("inset-0");
    expect(night.style.height).toBe("");

    // `inset-0`이 문서를 덮으려면 조상이 자리를 가져야 한다 — 없으면 뷰포트 한 장에 그친다.
    expect(night.parentElement?.className).toContain("relative");
    // 그 조상이 층을 만들면 안의 z-50 가림막이 다이얼로그(40) 아래로 들어간다(`screens.md §3`).
    expect(night.parentElement?.className).not.toMatch(/\bz-/);
  });

  it("★ 가림막이 `main` 밖에 선다 — 안에 두면 z-50이 쌓임 문맥에 갇힌다 (010 FR-020)", () => {
    const { container } = renderShell();

    const loader = document.querySelector("[data-landing-loader]");
    const main = container.querySelector("main");
    expect(loader).not.toBeNull();

    /*
     * ⚠️ **`main`은 `relative z-20`이라 쌓임 문맥을 만든다.** 그 안의 `z-50`은 밖으로 나오지
     * 못하고 다이얼로그·툴팁(z-40)보다 아래에 그려진다 — 가림막이 가리지 못하는 것이 생긴다.
     * 층을 실제로 갖는 자리는 `main`의 형제뿐이므로 셸이 놓는다.
     */
    expect(main!.contains(loader!)).toBe(false);
    expect(loader!.className).toContain("z-50");
  });

  it("콘텐츠 영역에 셸의 최대 폭과 여백을 걸지 않는다 — 랜딩이 폭을 자기가 정한다", () => {
    const { container } = renderShell();

    const main = container.querySelector("main");
    expect(main?.className).not.toContain("max-w-[1024px]");
    expect(main?.className).not.toContain("px-4");
  });
});

describe("ShellFrame — 예외는 랜딩 하나다", () => {
  it("★ 접두사로 새지 않는다 — `/news`·`/stocks`에서는 내비가 그대로 있다", async () => {
    for (const path of ["/news", "/stocks", "/ranking", "/search"]) {
      pathname.current = path;
      const { unmount } = renderShell();

      expect(
        await screen.findByRole("button", { name: RAIL_TOGGLE_LABEL.closed }),
      ).toBeInTheDocument();
      unmount();
    }
  });
});
