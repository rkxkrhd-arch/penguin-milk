"use client";

import { useEffect } from "react";
import type { components } from "@/api/schema";
import { HelpTooltip } from "./HelpTooltip";

type Help = components["schemas"]["Metric"]["help"];

/**
 * 지표 ⓘ 툴팁 — `이게 뭔가 / 뭘 보면 되나 / 다만` **3줄** (T053 · 002 FR-021 · `screens.md S5`).
 *
 * ```
 *  이게 뭔가     이익 대비 주가가 몇 배인지.
 *  뭘 보면 되나   업종 평균보다 낮으면 상대적으로 싸다.
 *  다만           이익이 줄어들 것 같아서 싼 경우도 있다.
 * ```
 *
 * <p><b>이 파일에는 이제 계약과 이유만 남아 있다.</b> 뜨는 일은 `ui/Tooltip`이, ⓘ와 3줄의
 * 모양은 {@link ./HelpTooltip.HelpTooltip}이 한다 — 차트 용어 ⓘ({@link ./TermTooltip.TermTooltip})가
 * 두 번째 소비자가 되면서 그리로 올렸다(`AGENTS.md §10` — *"두 번째 소비처가 생기는 순간이
 * 올릴 때다"*). 그전에는 포털·좌표·호버 처리까지 이 파일에 있었고, 좌측 레일이 두 번째
 * 소비자가 되었을 때 `ui/Tooltip`을 올린 것과 같은 순서다.
 *
 * <p><b>파일을 지우지 않고 남긴 이유</b>: 아래 세 절이 이 툴팁이 <b>왜 이렇게 동작하는지</b>를
 * 들고 있고, 그 이유는 `MetricStrip`과 이 툴팁 사이에만 있는 것이라 공용 컴포넌트로 옮기면
 * 맥락을 잃는다. `useEscapeToClose`도 여기에 있다.
 *
 * ### `다만` 줄은 생략할 수 없다
 *
 * FR-021이 못박고 SC-002가 *"툴팁 7개의 100%에 `다만` 줄"*을 요구한다. 헌법 II의 정신이
 * 여기 있다 — 3급 숫자를 보여줄 때 **그 숫자를 믿으면 안 되는 이유까지** 같이 준다.
 * 그래서 문구를 **세 줄 한 덩어리(`help`)로** 받는다: 따로 받으면 호출부가 `caveat`만
 * 빼먹을 수 있고, 그러면 화면은 멀쩡한데 SC-002가 조용히 깨진다.
 *
 * ### 열림 상태는 위(`MetricStrip`)가 갖는다
 *
 * ⚠️ 처음에는 각 툴팁이 자기 `pinned`를 들고 있었다. 그래서 **여러 패널이 동시에 열린 채
 * 남았다** — 380px 컨테이너 안에 280px 상자 둘이 겹쳤고, Escape·바깥 클릭으로 닫히지도
 * 않아 모바일에서 잘못 누르면 값이 영구히 가려졌다(코드리뷰 2026-09-02).
 *
 * 이제 스트립이 **어느 하나만** 열어 준다(그래서 `ui/Tooltip`에 `open`을 넘긴다 — 스스로
 * 여는 기본 동작을 끄고 위에 맡긴다). 열기 규칙 자체는 여기 남는다:
 *
 * | 입력 | 결과 |
 * | --- | --- |
 * | 호버 | 뜬다. 벗어나면 사라진다(고정 아님) |
 * | 클릭 | **고정**된다 — 마우스를 떼도 남고, 다시 누르면 풀린다 |
 * | 모바일 탭 | 호버가 없으니 고정만 동작한다 |
 * | 키보드 포커스 | 뜬다. `Tab`으로 벗어나면 사라진다 |
 *
 * 호버와 고정을 나눈 이유: 하나로 두면 클릭 한 번에 `mouseenter`(열기) → `click`(토글=닫기)가
 * 연달아 일어나 **마우스로는 열 수 없었다.** 테스트가 그걸 먼저 잡았다.
 *
 * ### `aria-describedby`로 연결한다
 *
 * ⚠️ 처음엔 `aria-expanded` + `aria-controls`(disclosure 패턴)를 `role="tooltip"` 패널에
 * 걸었다. **그러면 스크린리더가 3줄을 읽지 않는다** — 툴팁 내용은 그것을 설명하는 요소의
 * `aria-describedby`로 전달된다. `title` 속성을 거부한 이유가 이 내용을 모두에게 주려는
 * 것이었는데 정작 안 읽혔다(SC-002, 코드리뷰 2026-09-02).
 *
 * 그래서 `children`을 **함수로** 넘긴다 — `ui/Tooltip`은 그 모양을 보고 배선을 켠다.
 * 노드로 넘기면 패널이 `aria-hidden`이 되어 3줄이 통째로 사라진다.
 *
 * ### 정렬을 더 이상 호출부가 정하지 않는다
 *
 * ⚠️ 예전에는 `align`(3열 그리드의 몇 번째 칸인가)을 받아 `left-0`/`-translate-x-1/2`/`right-0`
 * 중 하나를 골랐다. 전부 `left-0`이던 시절 **3번째 칸 패널이 컨테이너를 ~160px 넘어갔고**
 * 모바일(326px)에서는 화면 밖이었기 때문이다(코드리뷰 2026-09-02).
 *
 * 이제 `ui/Tooltip`이 **뷰포트를 직접 보고** 넘칠 것 같으면 뒤집고 그래도 넘치면 민다.
 * 그래서 `MetricStrip`이 칸 번호를 세어 넘겨 줄 필요가 없어졌다 — 툴팁이 컨테이너가 3열이라는
 * 사실을 알아야 했던 것 자체가 뒤집힌 의존이었다.
 */
export function MetricTooltip({
  label,
  help,
  open,
  onHoverChange,
  onToggle,
}: {
  label: string;
  help: Help;
  /** 호버든 고정이든 보이는 상태. **스트립이 정한다** — 하나만 열린다. */
  open: boolean;
  onHoverChange: (hovered: boolean) => void;
  onToggle: () => void;
}) {
  return (
    <HelpTooltip
      name={label}
      help={help}
      open={open}
      onHoverChange={onHoverChange}
      onToggle={onToggle}
    />
  );
}

/**
 * `Escape`로 **고정을** 푼다 — WAI-ARIA가 툴팁 해제 수단으로 요구한다.
 *
 * <p>`ui/Tooltip`도 같은 키를 듣지만 그건 **스스로 연 것**에만 해당한다. 여기서는 열림의 주인이
 * `MetricStrip`이라 푸는 것도 그쪽이어야 한다.
 *
 * <p>창 전역에 건다: 패널 안에는 포커스 가능한 것이 없어 요소 단위 `onKeyDown`으로는
 * 키가 오지 않는다. 고정된 것이 있을 때만 등록해 평소에는 리스너가 없다.
 */
export function useEscapeToClose(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, onEscape]);
}
