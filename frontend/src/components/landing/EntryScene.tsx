"use client";

import { ENTRY_SECTION } from "./copy";
import { LANDING_FRAME } from "./frame";
import { LandingCta } from "./LandingCta";
import { useReveal } from "./useReveal";

/**
 * 마지막 칸 — 들어가는 길 (010 FR-011·011a · 2026-09-09 오너 요청).
 *
 * <p><b>이 칸도 밤 사다리를 쓴다</b>(2026-09-10 요청 ㉓). 그전까지는 하늘이 이 칸 앞에서
 * 밝아져 `text-ink`·`tone="day"`였는데, 이제 하늘이 문서 끝까지 검정이라(`globals.css`의
 * `landing-sky`) 다른 다섯 칸과 같은 `text-night-ink`·`tone="night"`를 쓴다.
 *
 * <p><b>랭킹 칸에서 떼어 냈다.</b> 그전에는 랭킹 표 왼쪽에 마무리 문구와 버튼 두 개가 함께
 * 서 있었다. 그러면 표를 읽는 내내 버튼이 시야 안에 있어서 <b>그 칸이 읽으라는 것인지 누르라는
 * 것인지가 흐려진다.</b> 읽는 칸과 누르는 칸을 나누면 마지막 칸의 할 일이 하나가 된다.
 *
 * <p><b>두 열이 아니라 가운데 한 덩어리다</b>(`StickySection`을 쓰지 않는다). 그 껍데기는
 * 왼쪽에 말, 오른쪽에 내용을 두는 칸을 위한 것인데 이 칸에는 오른쪽에 둘 내용이 없다 —
 * 억지로 맞추면 오른쪽 절반이 빈 채로 지나간다(FR-002a가 막으려는 바로 그 모양이다).
 * <b>히어로와 같은 꼴</b>이고, 그것이 의도다: 처음과 끝이 같은 자리에서 같은 것을 권한다.
 *
 * <p><b>상자는 다른 칸과 같은 것을 쓴다</b>(`frame.ts`의 `LANDING_FRAME`). 인디케이터 자리를
 * 비우는 여백도 거기에 들어 있다 — 칸마다 자기 폭을 적으면 넘길 때 내용의 중심이 흔들린다.
 * 그 안에서 덩어리를 `max-w-[42rem]`으로 다시 묶는 것은 히어로와 같다: 문장 두 줄과 버튼 둘이
 * 880px을 다 쓰면 글줄이 길어진다.
 *
 * <p><b>관찰자로 재생한다</b>(`useReveal`). 히어로는 `animate-rise-in`으로 스스로 올라오는데,
 * 그 방식은 <b>마운트하는 순간 재생</b>되므로 다섯 칸을 지나 여기 도착했을 때는 이미 끝나
 * 있다. 마지막 칸은 화면에 들어올 때 한 번 재생되어야 한다(FR-006).
 *
 * <p>숨김은 `data-reveal-ready` 안쪽에서만 걸리므로(`globals.css`) 자바스크립트가 실행되지
 * 않아도 내용이 사라지지 않는다.
 *
 * <p><b>지구본 스크림도 3~5번 칸과 같은 형식으로 둔다</b>(2026-09-10 오너 요청 — "배경과
 * overlay 형식을 일관되게"). `StickySection`을 쓰지 않으므로 그 컴포넌트의 스크림을 물려받지
 * 못한다 — 같은 `landing-globe-scrim` 클래스를 여기서 직접 얹는다. 이 칸의 지구본은 무대
 * 밖(backdrop, 16%)이라 이미 흐린 편이지만, **형식을 맞추는 것**이 목적이므로 밝기가 이미
 * 낮다고 생략하지 않는다. `relative`가 콘텐츠 상자에도 필요한 이유는 `StickySection`의
 * 주석과 같다 — 없으면 스크림(`absolute`)이 보통 흐름인 콘텐츠보다 나중에 그려져 위로
 * 올라온다.
 */
export function EntryScene() {
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.3 });

  return (
    <section
      id="landing-entry"
      aria-labelledby="landing-entry-title"
      className="relative flex min-h-svh snap-start flex-col justify-center py-10"
    >
      <div aria-hidden className="landing-globe-scrim pointer-events-none absolute inset-0" />

      <div className={`relative ${LANDING_FRAME}`}>
        <div
          ref={ref}
          data-reveal={shown ? "shown" : "pending"}
          className="mx-auto flex w-full max-w-[42rem] flex-col items-center gap-6 text-center"
        >
          <h2
            id="landing-entry-title"
            className="text-2xl font-bold leading-snug text-night-ink sm:text-3xl"
          >
            {ENTRY_SECTION.title}
          </h2>

          <p className="text-base leading-relaxed text-night-ink-dim sm:text-lg">
            {ENTRY_SECTION.lead}
          </p>

          <LandingCta className="justify-center" tone="night" />
        </div>
      </div>
    </section>
  );
}
