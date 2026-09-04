"use client";

import { useEffect } from "react";
import { Info } from "lucide-react";
import type { components } from "@/api/schema";
import { Tooltip } from "@/components/ui/Tooltip";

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
 * <p><b>뜨는 일 자체는 `ui/Tooltip`이 한다.</b> 여기 남은 것은 <b>이 툴팁만 아는 것</b>뿐이다 —
 * ⓘ 버튼의 모양(§2-6), 3줄의 구성, 그리고 그 3줄을 통째로 받는다는 계약. 예전에는 포털·좌표·
 * 호버 처리까지 이 파일에 있었고, 좌측 레일이 두 번째 소비자가 되면서 올렸다
 * (`AGENTS.md §10` — *"두 번째 소비처가 생기는 순간이 올릴 때다"*). `screens.md §6` 인벤토리도
 * `Tooltip`을 처음부터 **공통**으로 적어 두고 *"`MetricTooltip`이 유일한 사용처"*라는 이유로만
 * 만들지 않고 있었다.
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
    <Tooltip
      open={open}
      placement="top"
      variant="block"
      content={
        <>
          <HelpLine label="이게 뭔가" text={help.whatIs} />
          <HelpLine label="뭘 보면 되나" text={help.whatToLook} />
          {/* 생략 불가 — FR-021 · SC-002 */}
          <HelpLine label="다만" text={help.caveat} />
        </>
      }
    >
      {(describedBy) => (
        <button
          type="button"
          /*
           * 아이콘만 있는 버튼이라 `aria-label`이 필수다(AGENTS.md §6).
           * 지표 이름을 넣어야 스크린리더에서 "설명 보기" 일곱 개가 구분된다.
           */
          aria-label={`${label} 설명`}
          /* 열려 있을 때만 연결된다 — 닫힌 패널은 DOM에 없다(`ui/Tooltip`이 그때 `undefined`를 준다). */
          aria-describedby={describedBy}
          onClick={onToggle}
          onMouseEnter={() => onHoverChange(true)}
          onMouseLeave={() => onHoverChange(false)}
          onFocus={() => onHoverChange(true)}
          onBlur={() => onHoverChange(false)}
          className="text-ink-faint transition-colors hover:text-neon-blue"
        >
          <Info aria-hidden className="size-3.5" />
        </button>
      )}
    </Tooltip>
  );
}

/**
 * 한 줄 = 라벨 + 문장. 라벨 폭을 고정해 세 줄의 문장 시작점이 맞는다 —
 * `screens.md S5`의 툴팁 예시가 그렇게 정렬돼 있다.
 *
 * `w-16`(64px)이다. 처음엔 손으로 맞춘 `w-[68px]`이었는데 AGENTS.md §2가 임의 px를
 * 금지한다 — 280px 패널 폭은 §2-6이 정한 값이라 근거가 있지만 이 라벨 폭은 없었다.
 */
function HelpLine({ label, text }: { label: string; text: string }) {
  return (
    <span className="mt-1 flex gap-2 text-xs first:mt-0">
      <span className="w-16 shrink-0 text-ink-faint">{label}</span>
      <span className="min-w-0 text-ink-dim">{text}</span>
    </span>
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
