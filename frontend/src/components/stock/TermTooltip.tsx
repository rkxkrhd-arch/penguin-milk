"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { STOCK_TERMS, type StockTermKey } from "@/lib/stockTerms";
import { HelpTooltip } from "./HelpTooltip";
import { useEscapeToClose } from "./MetricTooltip";

/**
 * 차트·헤더에 붙는 **용어 ⓘ** — `MA20` · `거래량` · `급증` · `등락률` · `52주 최고 대비`.
 *
 * <p>모양은 참고 지표 ⓘ와 같은 것을 쓴다({@link ./HelpTooltip.HelpTooltip}). 다른 것은
 * <b>열림을 누가 갖는가</b>뿐이다.
 *
 * <h4>왜 스스로 여는가 — 지표 ⓘ와 반대다</h4>
 *
 * <p>`MetricStrip`은 380px 안에 ⓘ가 일곱 개라 <b>하나만 열려야</b> 했고, 그래서 열림을 위로
 * 올렸다. 여기 ⓘ들은 차트 범례·거래량 라벨·헤더에 <b>흩어져 있고 공통 부모가 없다</b> —
 * 하나로 묶으려면 화면 전체에 상태를 올려야 하는데, 그건 툴팁 하나 때문에 `StockDetailBody`가
 * 툴팁의 존재를 알게 되는 뒤집힌 의존이다.
 *
 * <p>대신 <b>둘이 함께 열려 있지 못하게</b> 바깥 클릭으로 닫는다 — 다른 ⓘ를 누르면 그
 * `pointerdown`이 먼저 이것을 닫는다. 겹친 채 남는 것을 막자는 목적은 같고, 방법만 다르다.
 *
 * <h4>왜 호버만으로는 안 되나</h4>
 *
 * | 입력 | 결과 |
 * | --- | --- |
 * | 호버 | 뜬다. 벗어나면 사라진다 |
 * | 클릭 | **고정**된다 — 다시 누르면 풀린다 |
 * | 모바일 탭 | 호버가 없으니 고정만 동작한다 |
 * | 키보드 포커스 | 뜬다. `Tab`으로 벗어나면 사라진다 |
 *
 * <p>⚠️ 고정이 <b>모바일에서 유일한 경로다.</b> `ui/Tooltip`의 기본 동작(스스로 열기)은 터치에서
 * 열리지 않는다 — 누르면 `pointerdown`이 툴팁을 해제 상태로 만들고 뒤이은 `focus`가 막힌다
 * (WAI-ARIA가 요구하는 해제 수단이라 옳은 동작이다). `MetricTooltip`이 고정을 따로 만든 것도
 * 같은 이유다.
 *
 * <p>호버와 고정을 나눈 이유: 하나로 두면 클릭 한 번에 `mouseenter`(열기) → `click`(토글=닫기)가
 * 연달아 일어나 <b>마우스로는 열 수 없다.</b>
 */
export function TermTooltip({ term }: { term: StockTermKey }) {
  const { name, help } = STOCK_TERMS[term];
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);

  const unpin = useCallback(() => setPinned(false), []);
  useEscapeToClose(pinned, unpin);
  useCloseOnOutsidePointer(pinned, triggerRef, unpin);

  return (
    <HelpTooltip
      name={name}
      help={help}
      open={pinned || hovered}
      triggerRef={triggerRef}
      onHoverChange={setHovered}
      onToggle={() => setPinned((v) => !v)}
    />
  );
}

/**
 * 바깥을 누르면 **고정을 푼다.**
 *
 * <p>`pointerdown`을 듣는 것은 `click`보다 <b>먼저</b> 오기 때문이다: 다른 ⓘ를 눌렀을 때
 * 이것이 먼저 닫히고 그다음 저쪽의 `onClick`이 저쪽을 연다. `click`으로 두면 순서가 엇갈려
 * 방금 연 것이 다시 닫히는 경우가 생긴다.
 *
 * <p>트리거 자신을 누른 것은 지나친다 — 그건 토글이고, 여기서 먼저 닫아 버리면 `onClick`이
 * 다시 열어 <b>다시 누르면 풀린다</b>가 깨진다.
 *
 * <p>고정된 동안에만 등록한다. 평소에는 리스너가 없다.
 */
function useCloseOnOutsidePointer(
  active: boolean,
  triggerRef: React.RefObject<HTMLElement | null>,
  onOutside: () => void,
) {
  useEffect(() => {
    if (!active) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Node && triggerRef.current?.contains(target)) return;
      onOutside();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [active, triggerRef, onOutside]);
}
