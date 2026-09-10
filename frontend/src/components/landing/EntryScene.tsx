"use client";

import { ENTRY_SECTION } from "./copy";
import { LANDING_BLOCK } from "./frame";
import { LandingCta } from "./LandingCta";
import { SectionHead, LandingSection } from "./LandingSection";
import { revealState, useReveal } from "./useReveal";

/**
 * 마지막 칸 — 들어가는 길 (010 FR-011·011a · 2026-09-09 오너 요청).
 *
 * <p><b>이 칸도 밤 사다리를 쓴다</b>(2026-09-10 요청 ㉓). 그전까지는 하늘이 이 칸 앞에서
 * 밝아져 `text-ink`였는데, 이제 하늘이 문서 끝까지 검정이라(`landing.css`의 `landing-sky`)
 * 다른 다섯 칸과 같은 `SectionHead`를 그대로 쓴다 — 색도 크기도 같고, 배치만 가운데다.
 *
 * <p><b>랭킹 칸에서 떼어 냈다.</b> 그전에는 랭킹 표 왼쪽에 마무리 문구와 버튼 두 개가 함께
 * 서 있었다. 그러면 표를 읽는 내내 버튼이 시야 안에 있어서 <b>그 칸이 읽으라는 것인지 누르라는
 * 것인지가 흐려진다.</b> 읽는 칸과 누르는 칸을 나누면 마지막 칸의 할 일이 하나가 된다.
 *
 * <p><b>두 열이 아니라 가운데 한 덩어리다</b>(`StickySection`을 쓰지 않는다). 그 껍데기는
 * 왼쪽에 말, 오른쪽에 내용을 두는 칸을 위한 것인데 이 칸에는 오른쪽에 둘 내용이 없다 —
 * 억지로 맞추면 오른쪽 절반이 빈 채로 지나간다(FR-002a가 막으려는 바로 그 모양이다).
 * <b>히어로와 같은 꼴</b>이고, 그것이 의도다: 처음과 끝이 같은 자리에서 같은 것을 권한다.
 * 덩어리의 상자도 히어로와 같은 것을 쓴다(`frame.ts`의 `LANDING_BLOCK`).
 *
 * <p><b>관찰자로 재생한다</b>(`useReveal`). 히어로는 `animate-rise-in`으로 스스로 올라오는데,
 * 그 방식은 <b>마운트하는 순간 재생</b>되므로 다섯 칸을 지나 여기 도착했을 때는 이미 끝나
 * 있다. 마지막 칸은 화면에 들어올 때 한 번 재생되어야 한다(FR-006).
 *
 * <p>숨김은 `data-reveal-ready` 안쪽에서만 걸리므로(`landing.css`) 자바스크립트가 실행되지
 * 않아도 내용이 사라지지 않는다.
 *
 * <p><b>지구본 스크림도 3~5번 칸과 같은 형식으로 둔다</b>(2026-09-10 오너 요청 — "배경과
 * overlay 형식을 일관되게"). `LandingSection`의 `scrim`이 그것이다.
 *
 * <p><b>2026-09-11 요청 ㉘부터 그 스크림이 실제로 일을 한다.</b> 그전에는 이 칸만 지구본이 무대 밖
 * (`backdrop` — 흐림 5px·16%)이라 스크림이 가릴 것이 거의 없었고, 그래서 <b>검정 하늘 위에서
 * 지구본이 사라져 배경보다 뒤에 있는 것처럼 읽혔다</b>(오너 지적 · `LandingGlobeStage`에 경위가
 * 있다). 이제 이 칸도 다른 다섯 칸과 같이 무대이므로, 스크림이 가리는 대상이 3~5번 칸과 같다.
 */
export function EntryScene() {
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.3 });

  return (
    <LandingSection id="landing-entry" scrim padded>
      <div ref={ref} data-reveal={revealState(shown)} className={LANDING_BLOCK}>
        {/*
          ⚠️ **제목이 설명으로 이어지는 토막이라 읽히는 이름을 따로 준다**(요청 ㉚ ·
          `SectionHead`의 `titleLabel` 문단). 여기서 이어 만드는 이유는 같은 문장을 `copy.ts`에
          한 번 더 적지 않기 위해서다 — 문구의 주인은 `title`과 `lead` 둘이다.

          제목 끝에 마침표가 없어서 공백 하나로 잇는다. 마침표를 넣게 되면 이 자리를 함께 본다.
        */}
        <SectionHead
          id="landing-entry"
          title={ENTRY_SECTION.title}
          lead={ENTRY_SECTION.lead}
          titleLabel={`${ENTRY_SECTION.title} ${ENTRY_SECTION.lead}`}
        />

        <LandingCta className="justify-center" />
      </div>
    </LandingSection>
  );
}
