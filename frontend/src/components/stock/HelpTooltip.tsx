"use client";

import { Info } from "lucide-react";
import type { Ref } from "react";
import type { components } from "@/api/schema";
import { Tooltip } from "@/components/ui/Tooltip";

type Help = components["schemas"]["Metric"]["help"];

/**
 * ⓘ 하나 + `이게 뭔가 / 뭘 보면 되나 / 다만` **3줄 패널** — 이 화면의 설명 툴팁 <b>한 벌</b>.
 *
 * <p>참고 지표({@link ./MetricTooltip.MetricTooltip})와 차트 용어({@link ./TermTooltip.TermTooltip})가
 * 이것 하나를 쓴다. <b>두 번째 소비처가 생기는 순간이 올릴 때다</b>(`AGENTS.md §10`) — 002가
 * 지표 하나만 보고 만들어 둔 것을 차트 범례가 두 번째로 쓰게 되면서 여기로 모았다. 나뉜 채로
 * 두면 같은 화면에서 ⓘ의 크기·색·호버 색이 갈린다(§2-6이 정한 값은 하나다).
 *
 * <p><b>열림은 위가 갖는다.</b> `open`을 받고 스스로 열지 않는다 — 형제 중 하나만 열려야 하는
 * 자리(`MetricStrip`의 지표 7개)와 혼자 서 있는 자리(차트 범례)가 열기 규칙이 다르기 때문이다.
 * 규칙은 부르는 쪽에 있고, 여기는 <b>어떻게 생겼는지</b>만 안다.
 *
 * <h4>`aria-describedby`로 연결한다</h4>
 *
 * <p>`children`을 <b>함수로</b> 넘겨 `ui/Tooltip`의 배선을 켠다. 노드로 넘기면 패널이
 * `aria-hidden`이 되어 3줄이 통째로 사라진다 — `title` 속성을 거부한 이유가 이 내용을
 * 모두에게 주려는 것이었는데 정작 안 읽혔던 적이 있다(코드리뷰 2026-09-02).
 */
export function HelpTooltip({
  name,
  help,
  open,
  triggerRef,
  onHoverChange,
  onToggle,
}: {
  /** 무엇의 설명인가 — 보조 기술이 읽는 이름이 된다(`PER 설명`). */
  name: string;
  help: Help;
  /** 호버든 고정이든 보이는 상태. **부르는 쪽이 정한다.** */
  open: boolean;
  /** 바깥 클릭으로 닫아야 하는 쪽이 트리거를 잡을 때 쓴다({@link ./TermTooltip.TermTooltip}). */
  triggerRef?: Ref<HTMLButtonElement>;
  onHoverChange: (hovered: boolean) => void;
  onToggle: () => void;
}) {
  return (
    <Tooltip open={open} placement="top" variant="block" content={<HelpLines help={help} />}>
      {(describedBy) => (
        <button
          ref={triggerRef}
          type="button"
          /*
           * 아이콘만 있는 버튼이라 `aria-label`이 필수다(AGENTS.md §6).
           * 이름을 넣어야 스크린리더에서 여러 개의 ⓘ가 구분된다.
           */
          aria-label={`${name} 설명`}
          /* 열려 있을 때만 연결된다 — 닫힌 패널은 DOM에 없다(`ui/Tooltip`이 그때 `undefined`를 준다). */
          aria-describedby={describedBy}
          onClick={onToggle}
          onMouseEnter={() => onHoverChange(true)}
          onMouseLeave={() => onHoverChange(false)}
          onFocus={() => onHoverChange(true)}
          onBlur={() => onHoverChange(false)}
          className="text-ink-faint transition-colors hover:text-neon-blue"
        >
          {/* §2-6 — lucide `Info` · `size-3.5` · `ink-faint`, 호버 시 `neon-blue` */}
          <Info aria-hidden className="size-3.5" />
        </button>
      )}
    </Tooltip>
  );
}

/**
 * 3줄 그 자체.
 *
 * ```
 *  이게 뭔가     이익 대비 주가가 몇 배인지.
 *  뭘 보면 되나   업종 평균보다 낮으면 상대적으로 싸다.
 *  다만           이익이 줄어들 것 같아서 싼 경우도 있다.
 * ```
 *
 * <p><b>`다만` 줄은 생략할 수 없다</b>(FR-021 · SC-002). 그래서 세 줄을 <b>한 덩어리(`help`)로</b>
 * 받는다 — 따로 받으면 부르는 쪽이 `caveat`만 빼먹을 수 있고, 화면은 멀쩡한데 규칙이 조용히 깨진다.
 *
 * <p>라벨 폭을 고정해 세 문장의 시작점을 맞춘다(`screens.md S5`의 예시 정렬). `w-16`(64px)이다 —
 * 손으로 맞춘 `w-[68px]`이었는데 AGENTS.md §2가 임의 px를 금지한다.
 */
export function HelpLines({ help }: { help: Help }) {
  return (
    <>
      <HelpLine label="이게 뭔가" text={help.whatIs} />
      <HelpLine label="뭘 보면 되나" text={help.whatToLook} />
      {/* 생략 불가 — FR-021 · SC-002 */}
      <HelpLine label="다만" text={help.caveat} />
    </>
  );
}

function HelpLine({ label, text }: { label: string; text: string }) {
  return (
    <span className="mt-1 flex gap-2 text-xs first:mt-0">
      <span className="w-16 shrink-0 text-ink-faint">{label}</span>
      <span className="min-w-0 text-ink-dim">{text}</span>
    </span>
  );
}
