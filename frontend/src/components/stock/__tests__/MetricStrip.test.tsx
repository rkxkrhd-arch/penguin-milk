import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({
  items: [] as unknown[],
  called: [] as string[],
  fail: false,
}));

/**
 * 확인 4항목 통로를 가로챈다 (003 FR-007). 실제 판정은 `lib/__tests__/useSawWatch.test.tsx`와
 * `features/trade/__tests__/SawScope.test.tsx`가 검사하고, 여기서는 <b>이 컴포넌트가 알리는지</b>만 본다.
 */
const saw = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@/features/trade/SawScope", () => ({
  useSawReport: () => (item: string) => saw.calls.push(item),
}));
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable: boolean;
    constructor(retryable: boolean) {
      super("api error");
      this.retryable = retryable;
    }
  }
  return {
    ApiError,
    api: {
      get: async (path: string) => {
        routes.called.push(path);
        // 목이 **실패할 수 있어야** RetryCard 분기가 검증된다(AGENTS.md §9)
        if (routes.fail) throw new ApiError(true);
        return { items: routes.items };
      },
    },
  };
});

import type { components } from "@/api/schema";
import { MetricStrip } from "../MetricStrip";

type Metric = components["schemas"]["Metric"];

const HELP = {
  whatIs: "이익 대비 주가가 몇 배인지",
  whatToLook: "업종 평균보다 낮으면 상대적으로 싸다",
  caveat: "이익이 줄어들 것 같아서 싼 경우도 있다",
};

function metric(over: Partial<Metric> & Pick<Metric, "metric">): Metric {
  return {
    value: 18.4,
    industryAvg: 22.1,
    industryCount: 4,
    verdict: "good",
    help: HELP,
    ...over,
  } as Metric;
}

/** 일곱 개 전부 정상인 기본 세트 — 계약 순서. */
const ALL: Metric[] = [
  metric({ metric: "per", value: 18.4, industryAvg: 22.1, verdict: "good" }),
  metric({ metric: "pbr", value: 4.2, industryAvg: 3.8, verdict: "bad" }),
  metric({ metric: "revenue_yoy", value: 0.22, industryAvg: 0.09, verdict: "good" }),
  metric({ metric: "op_yoy", value: 0.31, industryAvg: 0.12, verdict: "good" }),
  metric({ metric: "op_margin", value: 0.28, industryAvg: 0.19, verdict: "good" }),
  metric({ metric: "debt_ratio", value: 0.41, industryAvg: 0.58, verdict: "good" }),
  metric({ metric: "ocf_sign", value: 1, industryAvg: 0.8, industryCount: 5, verdict: "good" }),
];

function renderStrip() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MetricStrip companyId={1} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.called.length = 0;
  routes.items = ALL;
  routes.fail = false;
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

describe("MetricStrip — 표시 규칙", () => {
  it("지표 일곱 개가 계약 순서로 그려진다", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());
    for (const label of ["PER", "PBR", "매출", "영익", "영익률", "부채", "현금흐름"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  /**
   * ★ **FR-023a — 업종 평균이 없으면 자리는 남기되 숫자는 감춘다.**
   *
   * 헌법 II가 *"3급 숫자는 업종 평균 없이 표시하지 않는다"*를 요구한다 — 비교 기준 없는
   * `PER 18.4`는 사용자가 판단할 수 없는 숫자다. **`18.4`가 새어 나오면 SC-002**
   * (*"업종 평균 없이 표시된 지표 0건"*)가 조용히 깨진다.
   *
   * 동시에 라벨과 ⓘ는 남아야 한다 — 2026-09-07 전에는 칸을 통째로 지워서 재무 수집 전
   * 업종의 스트립이 제목만 남은 빈 상자였다.
   */
  it("★ 업종 평균이 없으면 값이 있어도 숫자를 감추고 `—`를 둔다 (FR-023a)", async () => {
    routes.items = [
      metric({ metric: "per", value: 18.4, industryAvg: null, industryCount: 0 }),
      metric({ metric: "pbr", value: 4.2, industryAvg: 3.8 }),
    ];
    renderStrip();

    await waitFor(() => expect(screen.getByText("PBR")).toBeInTheDocument());
    // 자리는 남는다 — 라벨과 없음 표시
    expect(screen.getByText("PER")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    // ★ 숫자는 새지 않는다 (헌법 II · SC-002)
    expect(screen.queryByText("18.4")).toBeNull();
    // 왜 없는지 말해 준다 — `screens.md §7`의 문구
    expect(screen.getByText("업종 비교 불가")).toBeInTheDocument();
  });

  /**
   * ★ 값만 없는 경우도 같은 `—`다(FR-023). 예전에는 `공시 자료 없음` 일곱 글자였고
   * 3열 380px에서 두 줄로 접혀 옆 칸과 기준선이 어긋났다.
   */
  it("★ 값만 없고 업종 평균은 있으면 `—`로 그리고 업종 평균은 남긴다 (FR-023)", async () => {
    routes.items = [metric({ metric: "per", value: null, industryAvg: 22.1 })];
    renderStrip();

    expect(await screen.findByText("—")).toBeInTheDocument();
    expect(screen.getByText("PER")).toBeInTheDocument();
    expect(screen.getByText("업종 22.1")).toBeInTheDocument();
    // 0으로 때우지 않는다 — `—`는 "없다"이고 `0`은 "0이다"라는 거짓말이다
    expect(screen.queryByText("0.0")).toBeNull();
    expect(screen.queryByText("공시 자료 없음")).toBeNull();
  });

  /**
   * ★ 이 테스트가 "빈 상자" 회귀를 붙잡는다.
   *
   * 일곱 개가 전부 업종 평균이 없는 상태(재무 수집 전 업종)에서, 예전 코드는 `<dl>`을
   * 비워 제목만 남겼다. 지표 이름도 ⓘ 설명도 볼 방법이 없었다.
   */
  it("★ 일곱 개가 전부 업종 평균이 없어도 카드가 비지 않는다", async () => {
    routes.items = ALL.map((m) => ({ ...m, industryAvg: null, industryCount: 0 }));
    renderStrip();

    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());
    for (const label of ["PER", "PBR", "매출", "영익", "영익률", "부채", "현금흐름"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    // ⓘ 일곱 개가 살아 있어야 설명을 읽을 수 있다 (FR-021)
    expect(screen.getAllByRole("button", { name: /설명/ })).toHaveLength(7);
  });

  /** `—`는 값이 아니다 — 보조 기술에는 "대시"가 아니라 없다는 사실이 가야 한다. */
  it("★ `—` 자리에 보조 기술용 `자료 없음`이 함께 있다", async () => {
    routes.items = [metric({ metric: "per", value: null, industryAvg: 22.1 })];
    renderStrip();

    expect(await screen.findByText("자료 없음")).toBeInTheDocument();
  });

  it("★ PER 음수는 `적자`다 — 낮은 값으로 그리지 않는다", async () => {
    routes.items = [metric({ metric: "per", value: -5, industryAvg: 22.1, verdict: "na" })];
    renderStrip();

    expect(await screen.findByText("적자")).toBeInTheDocument();
    expect(screen.queryByText("-5.0")).toBeNull();
  });

  it("업종 평균이 모든 지표에 병기된다 (헌법 II · SC-002)", async () => {
    const { container } = renderStrip();

    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());
    // 그려진 지표 수 = 업종 평균 문구 수
    const cells = container.querySelectorAll("dt");
    const averages = [...container.querySelectorAll("dd")].filter((d) =>
      d.textContent?.startsWith("업종"),
    );
    expect(averages).toHaveLength(cells.length);
  });
});

describe("MetricStrip — 표기", () => {
  it("배수 지표는 소수 1자리, 비율 지표는 퍼센트다", async () => {
    renderStrip();

    expect(await screen.findByText("18.4")).toBeInTheDocument();   // PER
    expect(screen.getByText("4.2")).toBeInTheDocument();           // PBR
    expect(screen.getByText("+22%")).toBeInTheDocument();          // 매출 YoY
    expect(screen.getByText("28%")).toBeInTheDocument();           // 영익률 — 수준 지표라 부호 없음
    expect(screen.getByText("41%")).toBeInTheDocument();           // 부채비율
  });

  /**
   * 성장률에는 부호를 붙이고 **수준 지표에는 붙이지 않는다** — `영익률 +28%`는
   * "28%p 올랐다"로 읽히고 그건 다른 말이다.
   */
  it("★ 성장률만 부호를 붙인다 — 영익률·부채비율에는 안 붙인다", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByText("+22%")).toBeInTheDocument());
    expect(screen.queryByText("+28%")).toBeNull();
    expect(screen.queryByText("+41%")).toBeNull();
  });

  /**
   * ★ §2-5 — ocf_sign 업종 평균은 **`업종 4/5 +` 분수**다. 평균이 양수 비율(0~1)이라
   * `round(avg × count)`로 분자를 되돌린다. `업종 0.8`로 그리면 무슨 뜻인지 알 수 없다.
   */
  it("★ 영업현금흐름은 부호와 업종 분수로 그린다", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByText("현금흐름")).toBeInTheDocument());
    expect(screen.getByText("+")).toBeInTheDocument();
    expect(screen.getByText("업종 4/5 +")).toBeInTheDocument();
    expect(screen.queryByText(/업종 0\.8/)).toBeNull();
  });

  it("영업현금흐름 음수는 −로 그린다", async () => {
    routes.items = [
      metric({ metric: "ocf_sign", value: -1, industryAvg: 0.8, industryCount: 5, verdict: "bad" }),
    ];
    renderStrip();

    expect(await screen.findByText("−")).toBeInTheDocument();
  });
});

describe("MetricStrip — 색 판정 (FR-022)", () => {
  it("유리는 초록, 불리는 분홍", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByText("18.4")).toBeInTheDocument());
    expect(screen.getByText("18.4").className).toContain("text-neon-emerald");
    expect(screen.getByText("4.2").className).toContain("text-neon-pink");
  });

  /** ★ 모르는 값에 의미색을 칠하지 않는다 — 초록으로 칠하면 사용자가 이익으로 읽는다. */
  it("★ na는 의미색을 쓰지 않는다", async () => {
    routes.items = [metric({ metric: "per", value: null, industryAvg: 22.1, verdict: "na" })];
    renderStrip();

    // `—`는 `aria-hidden` span 안이고 색은 그 위 `<dd>`에 있다
    const cell = (await screen.findByText("—")).closest("dd")!;
    expect(cell.className).toContain("text-ink-dim");
    expect(cell.className).not.toContain("neon");
  });

  /**
   * ★ **서버가 `good`을 줘도 `—`는 초록이 아니다.**
   *
   * 업종 평균이 없어 화면이 숫자를 감춘 경우, 서버는 그 종목의 값만 보고 판정을 보낼 수 있다.
   * 그 색을 그대로 쓰면 **값도 기준도 안 보이는 자리가 초록으로 물든다** — 사용자는 근거 없이
   * 유리하다고 읽는다. 이 가드를 지우면 이 테스트만 빨개진다.
   */
  it("★ 업종 평균이 없어 감춘 자리는 서버 판정과 무관하게 흐림이다", async () => {
    routes.items = [
      metric({ metric: "per", value: 18.4, industryAvg: null, industryCount: 0, verdict: "good" }),
    ];
    renderStrip();

    const cell = (await screen.findByText("—")).closest("dd")!;
    expect(cell.className).toContain("text-ink-dim");
    expect(cell.className).not.toContain("neon");
  });
});

describe("MetricStrip — 접기/펼치기 (FR-018)", () => {
  /**
   * **데스크톱 펼침 · 모바일 접힘.** 상태는 하나인데 브레이크포인트마다 기본이 다르다 —
   * `window.matchMedia`로 초기값을 정하면 서버 렌더와 첫 클라이언트 렌더가 어긋난다
   * (AGENTS.md §8). 그래서 `collapsed`를 `true`로 두고 `xl:` 이상에서 CSS가 무시한다.
   */
  it("접기 토글은 좁은 화면에만 있다 — 데스크톱은 늘 펼침이라 버튼이 거짓이 된다", async () => {
    renderStrip();

    const toggle = screen.getByRole("button", { name: /참고 지표/ });
    expect(toggle.className).toContain("xl:hidden");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("토글을 누르면 펼쳐진다", async () => {
    renderStrip();

    const toggle = screen.getByRole("button", { name: /참고 지표/ });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  /** 데스크톱 제목은 토글이 아니다 — 늘 펼침이므로 누를 것이 없다. */
  it("데스크톱 제목은 버튼이 아니다", async () => {
    const { container } = renderStrip();
    const desktopTitle = [...container.querySelectorAll("p")].find(
      (p) => p.textContent === "참고 지표",
    );

    expect(desktopTitle).toBeDefined();
    expect(desktopTitle!.className).toContain("xl:block");
  });
});

describe("MetricStrip — 툴팁 (FR-021 · SC-002)", () => {
  /**
   * ★ **`다만` 줄은 생략할 수 없다.** SC-002가 *"툴팁 7개의 100%에 `다만` 줄"*을 요구한다.
   * 헌법 II의 정신이 여기 있다 — 3급 숫자를 줄 때 **믿으면 안 되는 이유까지** 함께 준다.
   */
  it("★ 툴팁 3줄이 라벨과 함께 나온다 — `다만`이 있다", async () => {
    renderStrip();

    await userEvent.click(await screen.findByRole("button", { name: "PER 설명" }));

    const tooltip = screen.getByRole("tooltip");
    expect(within(tooltip).getByText("이게 뭔가")).toBeInTheDocument();
    expect(within(tooltip).getByText("뭘 보면 되나")).toBeInTheDocument();
    expect(within(tooltip).getByText("다만")).toBeInTheDocument();
    expect(within(tooltip).getByText(HELP.caveat)).toBeInTheDocument();
  });

  /**
   * ★ **스크린리더가 3줄을 읽으려면 `aria-describedby`가 필요하다.**
   * 처음엔 `aria-expanded` + `aria-controls`(disclosure 패턴)를 썼는데, 그러면 툴팁 내용이
   * 버튼을 **설명하지 않아** 읽히지 않는다 — `title`을 거부한 이유가 무의미해진다
   * (코드리뷰 2026-09-02).
   */
  it("★ 열리면 aria-describedby가 툴팁을 가리킨다", async () => {
    renderStrip();
    const button = await screen.findByRole("button", { name: "PER 설명" });

    expect(button).not.toHaveAttribute("aria-describedby");

    await userEvent.click(button);
    const id = button.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(screen.getByRole("tooltip")).toHaveAttribute("id", id!);
  });

  /**
   * ★ **하나만 열린다.** 툴팁마다 자기 상태를 들고 있으면 380px 컨테이너에 240px 패널이
   * 겹친 채 남는다(코드리뷰 2026-09-02).
   */
  it("★ 다른 ⓘ를 누르면 앞의 것이 닫힌다 — 동시에 하나만", async () => {
    renderStrip();

    await userEvent.click(await screen.findByRole("button", { name: "PER 설명" }));
    await userEvent.click(screen.getByRole("button", { name: "PBR 설명" }));

    expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "PBR 설명" })).toHaveAttribute("aria-describedby");
  });

  /** ★ WAI-ARIA가 Escape 해제를 요구한다. 없으면 모바일에서 값이 영구히 가려진다. */
  it("★ Escape로 닫힌다", async () => {
    renderStrip();

    const button = await screen.findByRole("button", { name: "PER 설명" });
    await userEvent.click(button);
    await userEvent.unhover(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /** 아이콘만 있는 버튼은 `aria-label`이 필수다 — 일곱 개가 구분되어야 한다(AGENTS.md §6). */
  it("툴팁 버튼 이름에 지표가 들어간다 — 일곱 개가 구분된다", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByRole("button", { name: "PER 설명" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "PBR 설명" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "현금흐름 설명" })).toBeInTheDocument();
  });

  it("닫혀 있으면 툴팁이 DOM에 없다", async () => {
    renderStrip();
    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());

    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /**
   * ★ 마우스로 열 수 있어야 한다. 호버와 클릭을 한 상태에 걸면 클릭 한 번에
   * `mouseenter`(열기) → `click`(토글=닫기)가 연달아 일어나 **결과가 닫힘**이 된다.
   */
  it("★ 클릭하면 고정되어 남는다 — 호버·클릭이 서로를 취소하지 않는다", async () => {
    renderStrip();
    const button = await screen.findByRole("button", { name: "PER 설명" });

    await userEvent.click(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await userEvent.unhover(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await userEvent.click(button);
    await userEvent.unhover(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("호버만 하면 뜨고, 벗어나면 사라진다 — 고정되지 않는다", async () => {
    renderStrip();
    const button = await screen.findByRole("button", { name: "PBR 설명" });

    await userEvent.hover(button);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    await userEvent.unhover(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /**
   * ★ **패널은 스트립 밖에 그려진다.**
   *
   * 예전에는 스트립 안에 `absolute`로 붙었고, 그래서 3열 그리드의 칸 번호를 받아 정렬을
   * 골라야 했다(전부 `left-0`이던 시절 3번째 칸 패널이 컨테이너를 ~160px 넘어갔다 —
   * 코드리뷰 2026-09-02). 이제 `#tooltip-root`로 포털하므로 **컨테이너가 무엇을 하든**
   * 잘리지 않고, 넘칠 자리는 `placeTooltip()`이 뷰포트를 보고 정한다.
   *
   * 이 단언이 지키는 것: 누군가 포털을 걷어내고 다시 `absolute`로 되돌리면 깨진다.
   * 정렬 클래스를 단언하던 예전 테스트는 그 메커니즘이 사라져 여기로 대체했다.
   */
  it("★ 툴팁 패널이 스트립 컨테이너 밖에 그려진다 — overflow로 잘리지 않는다", async () => {
    renderStrip();

    await userEvent.click(await screen.findByRole("button", { name: "PER 설명" }));

    const strip = screen.getByRole("region", { name: "참고 지표" });
    const tooltip = screen.getByRole("tooltip");
    expect(strip.contains(tooltip)).toBe(false);
    expect(document.getElementById("tooltip-root")!.contains(tooltip)).toBe(true);
  });
});

describe("MetricStrip — 실패와 빈 상태 (FR-028)", () => {
  /**
   * ★ 이 영역이 `AreaState`를 감싼 이유가 이것이다 — 지표 조회가 죽어도 **그 영역만** 죽는다.
   * 목이 절대 실패하지 않으면 이 분기가 한 번도 안 돈다(AGENTS.md §9).
   */
  it("★ 조회가 실패하면 그 영역에 RetryCard가 뜬다", async () => {
    routes.fail = true;
    renderStrip();

    expect(await screen.findByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("PER")).toBeNull();
  });

  /**
   * ★ 일곱 개가 전부 업종 평균이 없어도 **일곱 칸이 그대로 있다**(2026-09-07 FR-023a 정정).
   *
   * 예전에는 여기서 `<dt>`가 0개인 빈 컨테이너가 됐다. `AreaState`의 `empty`에 빈 문자열을
   * 넘기면 `py-6` 패딩이 붙은 빈 `<p>`가 그려져 3rem 죽은 공간이 생기는 것도 그때 문제였고
   * (코드리뷰 2026-09-02), 지금은 `empty` 자체를 쓰지 않는다.
   */
  it("★ 하나도 값을 못 그려도 일곱 칸과 빈 문단 없음을 지킨다", async () => {
    routes.items = ALL.map((m) => ({ ...m, industryAvg: null, industryCount: 0 }));
    const { container } = renderStrip();

    await waitFor(() => expect(container.querySelector("dl")).toBeInTheDocument());
    expect(container.querySelectorAll("dt")).toHaveLength(7);
    // 빈 <p> + py-6 패딩이 없다
    expect(container.querySelector("p.py-6")).toBeNull();
  });

  /** 조회 경로가 계약과 같은지 — `실제로 일어난 일`을 단언한다(AGENTS.md §9). */
  it("계약 경로로 한 번 조회한다", async () => {
    renderStrip();

    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());
    expect(routes.called.filter((p) => p === "/api/companies/1/metrics")).toHaveLength(1);
  });
});

/**
 * 확인 4항목 중 재무는 <b>이 컴포넌트가 직접 알린다</b> (003 FR-007 · S15P21E103-177).
 *
 * <p>나머지 셋은 `data-saw` 영역을 만지는 것으로 판정되는데, 재무의 기준만
 * `참고 지표 툴팁 1개 이상 열람`이다. 이 카드에 `data-saw`를 붙이면 지표 위를 지나가는
 * 것만으로 켜져 스펙보다 느슨해진다 — 그래서 열림 상태를 가진 이곳이 알린다.
 *
 * <p><b>사슬이 끊어져도 화면은 멀쩡해 보인다.</b> 툴팁은 그대로 열리고 확인율만 조용히
 * 재무를 빼먹는다. 그 침묵을 막는 단언이다.
 */
describe("MetricStrip — 확인 판정(재무) 알림", () => {
  beforeEach(() => {
    saw.calls.length = 0;
  });

  it("툴팁을 눌러 열면 재무를 확인했다고 알린다", async () => {
    renderStrip();
    await userEvent.click(await screen.findByRole("button", { name: "PER 설명" }));
    expect(saw.calls).toContain("fin");
  });

  it("툴팁에 마우스를 올려 열어도 알린다 — 눌러 고정하는 것만이 열람은 아니다", async () => {
    renderStrip();
    await userEvent.hover(await screen.findByRole("button", { name: "PER 설명" }));
    expect(saw.calls).toContain("fin");
  });

  it("아무것도 열지 않으면 알리지 않는다", async () => {
    renderStrip();
    await waitFor(() => expect(screen.getByText("PER")).toBeInTheDocument());
    expect(saw.calls).toHaveLength(0);
  });
});
