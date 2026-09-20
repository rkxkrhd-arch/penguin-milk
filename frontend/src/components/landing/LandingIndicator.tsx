"use client";

import { useEffect, useState } from "react";
import { LANDING_PAGES } from "./landingPages";

/**
 * 지금 몇 번째 칸인지 알려 주는 인디케이터 (010 FR-017).
 *
 * <p><b>진짜 링크다.</b> 점만 그려 두면 어디쯤 왔는지는 알 수 있어도 그 칸으로 갈 수는 없고,
 * 키보드 사용자에게는 아무것도 아니다. `#id`로 가는 앵커라 자바스크립트가 없어도 동작하고
 * 새 탭·주소 복사도 그대로 산다(`AGENTS.md` — 목적지가 있는 것은 `<a>`다).
 *
 * <p><b>이름은 보조 기술에 항상 준다.</b> 눈에 보이는 것은 포인터나 포커스가 올라간 점의
 * 이름 하나뿐이다 — 열 개를 모두 펼치면 인디케이터가 목차가 되어 화면의 오른쪽을 통째로
 * 먹고, 지금 칸의 이름을 계속 띄워 두면 그 하나가 지구본을 가린 채 남는다. 이름을 `opacity`로
 * 숨기는 것은 그래서다. `display: none`이면 링크의 접근 가능한 이름까지 사라진다
 * (`AGENTS.md §6`).
 *
 * <p><b>현재 칸을 `aria-current`로도 알린다.</b> 강조가 크기와 색에만 실리면 그 정보가
 * 보조 기술에서 사라진다.
 *
 * <p>z는 내비 층(30)이다 — 랜딩에는 레일도 탭 바도 없으므로 그 층이 비어 있다
 * (`screens.md §3`). 상자는 포인터를 넘기고 점만 되살린다(§7).
 *
 * <p>⚠️ <b>관찰 대상을 id로 찾는다.</b> 절들이 서로 다른 컴포넌트에 흩어져 있어 ref를 모을
 * 자리가 없다. 목록(`LANDING_PAGES`)이 단일 출처이므로 id로 찾는 것이 그 목록을 두 번 적지
 * 않는 방법이다. 640px 미만에서는 그리지 않는다 — 좁은 폭에서 오른쪽 여백이 없다.
 */
export function LandingIndicator() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const indexOf = new Map<Element, number>();
    LANDING_PAGES.forEach((page, index) => {
      const el = document.getElementById(page.id);
      if (el) indexOf.set(el, index);
    });
    if (indexOf.size === 0) return;

    /** 지금 걸려 있는 칸들. 관찰자는 바뀐 것만 알려 주므로 우리가 들고 있어야 한다. */
    const visible = new Set<number>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = indexOf.get(entry.target);
          if (index === undefined) continue;
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        // 여럿이 걸리면 먼저 온 것을 고른다 — 스냅이 끝나면 하나만 남는다.
        if (visible.size > 0) setActive(Math.min(...visible));
      },
      { threshold: 0.5 },
    );
    for (const el of indexOf.keys()) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <nav
      aria-label="랜딩 절"
      className="pointer-events-none fixed right-0 top-0 z-30 hidden h-svh items-center pr-4 sm:flex sm:pr-6"
    >
      <ol className="pointer-events-auto flex flex-col items-end gap-3">
        {LANDING_PAGES.map((page, index) => {
          const here = active === index;
          return (
            <li key={page.id}>
              <a
                href={`#${page.id}`}
                aria-current={here ? "true" : undefined}
                className="group flex items-center justify-end gap-2"
              >
                {/*
                  이름은 호버·포커스에서만 눈에 보인다 — 지금 칸이라고 해서 계속 띄우지
                  않는다. 늘 떠 있는 이름표는 지구본을 가리고, 어디쯤 왔는지는 점의 크기와
                  색이 이미 말한다(FR-017). 표면을 갖는 이유는 지구본 위에 얹히기
                  때문이다(FR-014).

                  opacity로만 숨기므로 이름은 보조 기술에 그대로 남는다 — 링크의 접근 가능한
                  이름이 여기에서 나온다(`AGENTS.md §6`).
                */}
                <span className="glass rounded-full px-2.5 py-1 text-sm text-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  {page.label}
                </span>

                {/* 점 자체는 장식이다 — 이름이 링크의 접근 가능한 이름을 만든다. */}
                <span
                  aria-hidden
                  className={
                    "block rounded-full transition-all " +
                    (here ? "size-3 bg-neon-blue" : "size-2 bg-line-faint group-hover:bg-ink-dim")
                  }
                />
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
