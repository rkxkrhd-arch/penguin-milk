"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * 가로로 미끄러지는 단계 묶음 (닉네임 화면 전용).
 *
 * <p><b>단계를 화면이 아니라 카드 안에서 넘긴다.</b> 닉네임 확정은 입력 → 판정 → 계정 생성이
 * 한 흐름인데, 중간을 다이얼로그로 띄우면 그 순간만 다른 층으로 올라갔다가 돌아온다. 같은
 * 카드 안에서 밀리면 사용자가 보고 있던 자리를 잃지 않는다.
 *
 * <p><b>지나간 단계와 올 단계를 함께 그린다.</b> 미끄러지는 동안 둘이 같이 보여야 하므로
 * 보이지 않는 단계도 DOM에 남는다. 대신 `inert`로 탭 순서와 보조 기술에서 함께 빼는데,
 * 그러지 않으면 화면에 없는 버튼에 포커스가 들어가고 스크린리더가 세 단계를 잇달아 읽는다.
 *
 * <p><b>상자 높이를 보이는 단계에 맞춘다.</b> 재지 않으면 상자가 가장 큰 단계의 높이로 굳어
 * 짧은 단계 아래가 통째로 빈다. 높이가 0으로 나오는 환경(jsdom 등 레이아웃이 없는 곳)에서는
 * 아예 걸지 않는다 — 0을 그대로 쓰면 `overflow-hidden`이 내용을 통째로 감춘다.
 */
export function StepDeck({
  steps,
  active,
}: {
  /** 왼쪽부터의 순서. 이 배열이 곧 미끄러지는 순서다 */
  steps: { key: string; label: string; node: ReactNode }[];
  /** 지금 보이는 단계의 `key` */
  active: string;
}) {
  const index = Math.max(
    0,
    steps.findIndex((step) => step.key === active),
  );
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState(0);
  const settled = useRef(false);

  // 단계가 바뀌면 **포커스를 그 단계로 옮긴다.** 방금 누른 버튼이 `inert`가 되어 포커스가
  // 통째로 사라지므로, 옮기지 않으면 키보드 사용자는 문서 맨 위에서 다시 내려와야 하고
  // 스크린리더는 화면이 바뀐 것을 알리지 못한다. 첫 렌더는 건너뛴다 — 들어오자마자 포커스를
  // 빼앗으면 부르는 쪽이 입력칸에 준 포커스를 덮는다.
  useEffect(() => {
    if (settled.current) panels.current[index]?.focus();
    settled.current = true;
  }, [index]);

  // 그리기 전에 재야 첫 프레임부터 높이가 맞는다. 같은 값이면 상태를 바꾸지 않으므로
  // 렌더가 되풀이되지 않는다.
  useLayoutEffect(() => {
    const panel = panels.current[index];
    if (!panel) return;

    const measure = () =>
      setHeight((previous) => (previous === panel.offsetHeight ? previous : panel.offsetHeight));
    measure();

    // 단계가 바뀔 때뿐 아니라 단계 **안에서** 문구가 늘고 줄 때도(판정 줄·오류 줄) 상자가
    // 따라와야 한다. 렌더마다 재는 방식으로도 되지만 그러면 의존성 없는 effect 안의 setState가
    // 되어 `react-hooks/exhaustive-deps`가 잡는다(AGENTS.md §8) — 크기 변화는 크기를 보는
    // 도구로 받는 것이 맞다.
    //
    // 레이아웃이 없는 환경(jsdom)에는 이 도구가 없다. 거기서는 높이가 0으로 나와 아래에서
    // 아예 걸지 않으므로 없어도 잃는 것이 없다.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [index]);

  return (
    <div
      className="overflow-hidden transition-[height] duration-300 ease-out-expo
                 motion-reduce:transition-none"
      // 데이터가 정하는 기하라 인라인 style이다(AGENTS.md §0 예외).
      style={height > 0 ? { height } : undefined}
    >
      <div
        className="flex transition-transform duration-300 ease-out-expo motion-reduce:transition-none"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {steps.map((step, i) => (
          <div
            key={step.key}
            ref={(el) => {
              panels.current[i] = el;
            }}
            role="group"
            aria-label={step.label}
            inert={i !== index}
            // `inert`와 함께 건다. 보조 기술에서 빼는 일은 `inert`만으로도 되지만, 그것을
            // 아직 반영하지 않은 구현이 있고 `aria-hidden`은 의도를 명시적으로 남긴다.
            // 안이 통째로 `inert`라 이 안의 것에 포커스가 들어갈 일이 없어 함께 걸어도 안전하다.
            aria-hidden={i !== index || undefined}
            // 프로그램으로만 포커스를 받는 자리라 탭 순서에는 넣지 않고 테두리도 그리지 않는다.
            tabIndex={-1}
            // `self-start`가 없으면 flex가 모든 단계를 가장 큰 것의 높이로 늘려 버려
            // 위에서 잰 높이가 항상 같은 값이 된다.
            className="w-full shrink-0 self-start outline-none"
          >
            {step.node}
          </div>
        ))}
      </div>
    </div>
  );
}
