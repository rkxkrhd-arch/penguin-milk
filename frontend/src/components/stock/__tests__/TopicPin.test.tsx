import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { components } from "@/api/schema";
import { groupTopicsByBar, TopicPinLane } from "../TopicPin";

type Bar = components["schemas"]["Bar"];
type Topic = components["schemas"]["TopicRow"];

function bar(date: string): Bar {
  return {
    date,
    close: 100,
    volume: 1,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
  };
}

type CountryCode = components["schemas"]["CountryCode"];

function topic(
  id: number,
  date: string,
  title: string,
  code: CountryCode = "us",
  name = "미국",
): Topic {
  return {
    id,
    date,
    country: { code, name, viewOnly: false },
    industry: "semiconductor",
    title,
    direction: "up",
    impact: "direct",
    keywords: [],
  };
}

/** 봉 5개 — 주말이 빠진 실제 거래일 모양. */
const BARS = [
  bar("2026-08-03"),
  bar("2026-08-04"),
  bar("2026-08-05"),
  bar("2026-08-06"),
  bar("2026-08-07"),
];

describe("groupTopicsByBar", () => {
  /**
   * ★ FR-014 — **같은 날 여러 건이면 핀 1개 + 건수.**
   * 그룹핑을 빼면 핀 3개가 같은 자리에 겹쳐 그려져 1건처럼 보이고, 클릭도 맨 위 하나만 먹는다.
   */
  it("같은 봉에 걸린 토픽은 핀 하나로 묶인다", () => {
    const groups = groupTopicsByBar(
      [
        topic(1, "2026-08-05", "가"),
        topic(2, "2026-08-05", "나"),
        topic(3, "2026-08-07", "다"),
      ],
      BARS,
    );

    expect(groups).toHaveLength(2);
    expect(groups[0].barDate).toBe("2026-08-05");
    expect(groups[0].topics).toHaveLength(2);
    expect(groups[1].topics).toHaveLength(1);
  });

  /**
   * ★ 토픽 날짜가 거래일이 아닐 수 있다 — 백엔드가 구간을 정할 때 시세가 없으면 달력으로
   * 폴백하기 때문이다. **뒤(다음 거래일)로 민다**: 일요일 뉴스는 월요일 장에 반영된다.
   * 앞으로 밀면 아직 나오지도 않은 뉴스가 그 전날 봉에 붙는다.
   */
  it("거래일이 아닌 토픽은 다음 거래일 봉에 붙는다", () => {
    // 08-04와 08-05 사이에는 봉이 없다고 치고, 존재하지 않는 날짜를 준다
    const groups = groupTopicsByBar([topic(1, "2026-08-02", "주말 뉴스")], BARS);

    expect(groups).toHaveLength(1);
    expect(groups[0].barDate).toBe("2026-08-03"); // 앞(없음)이 아니라 뒤 첫 거래일
  });

  it("마지막 봉보다 뒤인 토픽은 마지막 봉에 붙는다 — 화면 밖으로 나가지 않는다", () => {
    const groups = groupTopicsByBar([topic(1, "2026-12-31", "미래")], BARS);

    expect(groups).toHaveLength(1);
    expect(groups[0].barDate).toBe("2026-08-07");
    expect(groups[0].leftPct).toBe(100);
  });

  it("x 백분율은 봉 개수로 균등 분할한다 — 차트의 xAt과 같은 계산이다", () => {
    const groups = groupTopicsByBar(
      [topic(1, "2026-08-03", "첫"), topic(2, "2026-08-05", "가운데")],
      BARS,
    );

    expect(groups[0].leftPct).toBe(0);
    expect(groups[1].leftPct).toBe(50);
  });

  it("봉이 없으면 핀도 없다 — 거래 정지 종목에서 좌표를 만들지 않는다", () => {
    expect(groupTopicsByBar([topic(1, "2026-08-05", "가")], [])).toEqual([]);
  });
});

beforeEach(() => {
  // 핀 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

describe("TopicPinLane", () => {
  it("같은 날 여러 건이면 건수를 함께 보여준다", () => {
    const groups = groupTopicsByBar(
      [topic(1, "2026-08-05", "가"), topic(2, "2026-08-05", "나")],
      BARS,
    );
    render(<TopicPinLane groups={groups} />);

    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /8\/5 미국 토픽 2건/ })).toBeInTheDocument();
  });

  it("한 건이면 건수 없이 제목을 접근 가능한 이름에 담는다", () => {
    render(<TopicPinLane groups={groupTopicsByBar([topic(1, "2026-08-05", "가")], BARS)} />);

    expect(screen.getByRole("link", { name: "8/5 미국 · 가" })).toBeInTheDocument();
  });

  /**
   * ★ 국가색은 클래스 맵에서 온다. `bg-country-${code}`로 조립하면 Tailwind가 빌드 때 못 보고
   * **핀이 색 없이 나온다** — 화면은 뜨는데 국가 구분이 사라진다.
   */
  it("국가색 클래스가 실제로 붙는다", () => {
    const { container } = render(
      <TopicPinLane groups={groupTopicsByBar([topic(1, "2026-08-05", "가", "cn", "중국")], BARS)} />,
    );

    expect(container.innerHTML).toContain("bg-country-cn");
  });

  /**
   * ★ 레인이 차트 전체를 덮으므로 `pointer-events-none`이 아니면 **차트 영역의 클릭·텍스트
   * 선택을 전부 막는다**(AGENTS.md §7 — 헤더에서 실제로 겪은 문제).
   */
  it("레인은 클릭을 통과시키고 핀만 받는다", () => {
    const { container } = render(
      <TopicPinLane groups={groupTopicsByBar([topic(1, "2026-08-05", "가")], BARS)} />,
    );

    const lane = container.firstElementChild!;
    expect(lane.className).toContain("pointer-events-none");
    // 클릭을 되살리는 것은 **자리를 잡는 상자**다. 링크는 그 안에 흐름으로 들어 있다.
    const pin = lane.firstElementChild!;
    expect(pin.className).toContain("pointer-events-auto");
    expect(pin.contains(screen.getByRole("link"))).toBe(true);
  });

  /**
   * ★ **자리를 잡는 것은 바깥 상자여야 한다.**
   *
   * `Tooltip`은 감싼 상자를 재서 붙을 자리를 정한다. 예전처럼 `<Link>`가 직접 `absolute`면
   * 감싼 상자가 흐름에서 빠져 **0×0**이 되고, 핀은 제자리에 보이는데 툴팁만 레인 왼쪽 끝에
   * 뜬다. 누군가 `absolute`를 링크로 되돌리면 여기서 깨진다.
   */
  it("★ 핀 위치가 바깥 상자에 있다 — 툴팁이 잴 수 있는 상자여야 한다", () => {
    const { container } = render(
      <TopicPinLane groups={groupTopicsByBar([topic(1, "2026-08-05", "가")], BARS)} />,
    );

    const pin = container.firstElementChild!.firstElementChild as HTMLElement;
    expect(pin.style.left).toBe("50%");
    expect(pin.className).toContain("absolute");
    expect(screen.getByRole("link").className).not.toContain("absolute");
  });

  it("핀이 없으면 레인 자체를 그리지 않는다", () => {
    const { container } = render(<TopicPinLane groups={[]} />);
    expect(container.firstElementChild).toBeNull();
  });

  /**
   * ★ **라벨은 토픽 자기 날짜다.** 위치는 다음 거래일로 스냅되지만 날짜까지 스냅하면
   * 같은 토픽이 핀에서는 `8/3`, 아래 관련 뉴스 행에서는 `8/2`로 나온다 — 한 화면에 두 날짜다.
   */
  it("★ 스냅된 토픽의 라벨은 봉 날짜가 아니라 토픽 날짜를 쓴다", () => {
    const groups = groupTopicsByBar([topic(1, "2026-08-02", "주말 뉴스")], BARS);
    expect(groups[0].barDate).toBe("2026-08-03"); // 위치는 스냅

    render(<TopicPinLane groups={groups} />);
    // 라벨은 8/2 — 8/3이면 데이터에 없는 날짜를 말하는 것이다
    expect(screen.getByRole("link", { name: "8/2 미국 · 주말 뉴스" })).toBeInTheDocument();
  });

  /**
   * ★ **국가가 섞이면 한 국가를 주장하지 않는다.** §2-3이 국가색을 식별 축으로 정했으므로
   * `topics[0]`의 색을 쓰면 핀이 "이 날은 미국 뉴스"라고 거짓을 말한다.
   */
  it("★ 국가가 섞인 핀은 국가색을 쓰지 않고 라벨이 국가를 다 말한다", () => {
    const groups = groupTopicsByBar(
      [topic(1, "2026-08-05", "가", "us", "미국"), topic(2, "2026-08-05", "나", "cn", "중국")],
      BARS,
    );
    const { container } = render(<TopicPinLane groups={groups} />);

    expect(container.innerHTML).not.toContain("bg-country-us");
    expect(container.innerHTML).not.toContain("bg-country-cn");
    expect(container.innerHTML).toContain("bg-ink-dim");
    expect(screen.getByRole("link", { name: /미국·중국 토픽 2건/ })).toBeInTheDocument();
  });

  it("국가가 같으면 그 국가색을 쓴다", () => {
    const groups = groupTopicsByBar(
      [topic(1, "2026-08-05", "가", "cn", "중국"), topic(2, "2026-08-05", "나", "cn", "중국")],
      BARS,
    );
    const { container } = render(<TopicPinLane groups={groups} />);

    expect(container.innerHTML).toContain("bg-country-cn");
  });

  /**
   * ★ 키프레임을 **컴포넌트가 삽입하지 않는다.** `globals.css`의 `animate-pulse-ring`을 쓴다
   * (`screens.md §2-8`이 이름까지 정한 공용 애니메이션이다).
   *
   * <p>예전에는 레인이 `<style>`로 직접 정의했고, 그 전에는 핀마다 갖고 있어서 토픽 30건짜리
   * `1Y`에서 같은 `<style>`이 30개 삽입되고 기간을 바꿀 때마다 전부 다시 파싱됐다
   * (React 19는 `precedence` 없는 `<style>`을 dedupe하지 않는다). 전역 파일에 한 번 두면
   * 삽입 자체가 없고 키프레임 이름 충돌도 사라진다.
   *
   * <p>`<style>`이 0개인 것만 보면 애니메이션을 **빼 버려도** 초록불이므로, 공용 유틸을
   * 실제로 걸었는지도 함께 단언한다(`AGENTS.md §9`).
   */
  it("★ 키프레임을 삽입하지 않고 globals.css의 공용 유틸을 쓴다", () => {
    const groups = groupTopicsByBar(
      [topic(1, "2026-08-03", "가"), topic(2, "2026-08-05", "나"), topic(3, "2026-08-07", "다")],
      BARS,
    );
    const { container } = render(<TopicPinLane groups={groups} />);

    expect(container.querySelectorAll("style")).toHaveLength(0);
    expect(container.querySelectorAll(".animate-pulse-ring")).toHaveLength(3);
    expect(container.querySelectorAll("a")).toHaveLength(3);
  });
});

/**
 * 핀 툴팁 (2026-09-04). 예전에는 네이티브 `title`이 하던 일이다 — 브라우저가 약 1초 뒤에야
 * 띄우고 모양을 정할 수 없었다. `MetricTooltip`이 `title`을 거부한 것과 같은 이유다.
 */
describe("TopicPinLane — 핀 툴팁", () => {
  const oneTopic = () => groupTopicsByBar([topic(1, "2026-08-05", "가")], BARS);
  const root = () => document.getElementById("tooltip-root")!;

  it("★ 네이티브 title을 쓰지 않는다", () => {
    render(<TopicPinLane groups={oneTopic()} />);
    expect(screen.getByRole("link")).not.toHaveAttribute("title");
  });

  it("호버하면 라벨이 뜨고 벗어나면 사라진다", async () => {
    render(<TopicPinLane groups={oneTopic()} />);
    const pin = screen.getByRole("link");

    await userEvent.hover(pin);
    expect(root()).toHaveTextContent("8/5 미국 · 가");

    await userEvent.unhover(pin);
    expect(root()).toBeEmptyDOMElement();
  });

  /**
   * ★ 레인은 `overflow`가 없지만 차트 상단에 얹혀 있어 패널이 차트 위로 나가야 한다.
   * 포털이라 레인 밖에 그려진다 — 나중에 차트를 자르는 상자에 넣어도 안전하다.
   */
  it("★ 패널이 레인 밖에 그려진다", async () => {
    const { container } = render(<TopicPinLane groups={oneTopic()} />);

    await userEvent.hover(screen.getByRole("link"));

    const panel = root().querySelector("[role=tooltip]")!;
    expect(container.firstElementChild!.contains(panel)).toBe(false);
  });

  /**
   * ★ 툴팁 내용이 링크의 접근 가능한 이름과 **같은 문자열**이다. 이으면 스크린리더가
   * 같은 문장을 두 번 읽는다 — 그래서 패널을 접근성 트리에서 뺀다.
   */
  it("★ 이름을 두 번 읽히게 하지 않는다", async () => {
    render(<TopicPinLane groups={oneTopic()} />);

    await userEvent.hover(screen.getByRole("link"));

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(root().querySelector("[role=tooltip]")).toHaveAttribute("aria-hidden", "true");
    // 이름은 링크가 계속 갖는다.
    expect(screen.getByRole("link", { name: "8/5 미국 · 가" })).toBeInTheDocument();
  });

  /** 긴 토픽 제목이 들어가므로 줄바꿈되는 `block`이어야 한다 — `line`은 화면 폭을 넘는다. */
  it("★ 폭이 묶인 block 패널이다 — 제목이 길어도 화면을 넘지 않는다", async () => {
    render(<TopicPinLane groups={oneTopic()} />);

    await userEvent.hover(screen.getByRole("link"));

    const panel = root().querySelector("[role=tooltip]")!;
    expect(panel.className).toContain("max-w-[280px]");
    expect(panel.className).not.toContain("whitespace-nowrap");
  });
});
