"use client";

import { ArrowDown } from "lucide-react";
import { Surface } from "@/components/ui/Surface";
import { FLOW_SECTION } from "./copy";
import { SectionHead } from "./LandingSection";
import { StickySection } from "./StickySection";
import { revealState, useReveal } from "./useReveal";
import { revealStagger } from "./useSequence";

/**
 * 세 번째 절 — 뉴스에서 종목까지 이어지는 흐름 (010 US3 · FR-002·008).
 *
 * <p><b>왼쪽은 서비스 이름과 한 줄이고 오른쪽은 흐름 세 단계다.</b> 2026-09-10 오너 요청으로
 * 왼쪽의 <b>오늘 뉴스가 몰린 업종</b>(`IndustryBars`, 지웠다)과 오른쪽의 <b>오늘의 헤드라인</b>
 * (`TodayHeadlineCard`)을 걷어 냈다. 그전까지 이 칸은 "업종으로 묶는다"는 주장을 옆의 막대와
 * 실제 헤드라인으로 증명하는 자리였는데, 그 둘이 빠지면서 <b>이 칸은 조회를 하지 않는다</b> —
 * 랜딩이 부르는 공개 API는 나라 칸의 `/api/news/globe` 하나가 되었다(`LandingPage.test.tsx`가
 * 그 수를 단언한다).
 *
 * <p>⚠️ 헤드라인을 되살릴 일이 생기면 <b>`TodayHeadlineCard`를 그대로 쓴다.</b> 그 카드는
 * `items`만 받고 스스로 조회하지 않으므로(005 FR-037) 랜딩이 조회해 넘기면 뉴스 화면과
 * <b>같은 카드</b>가 선다. 새로 만들면 배지·등락률·스파크라인 규칙이 두 벌이 된다. 그리고
 * 조회가 실패하거나 오늘 것이 없으면 카드만 빠져야 한다(FR-008 · 001 FR-029) — 소개 화면에서
 * 재시도 상자는 서비스가 고장 난 것으로 읽힌다.
 *
 * <p><b>이 절에서도 지구본은 무대에 있다</b>(FR-003 · 2026-09-10 오너 요청 ㉑) — 이 컴포넌트가
 * `LandingGlobeStage` 안에 있는 것이 그 처리 전부다(`app/page.tsx`). 2026-09-09까지는 이 절부터
 * 흐린 배경으로 물러났는데, 밝은 하늘 위의 16% 지구본이 <b>지구본과 내용 사이에 낀 흰 막</b>으로
 * 읽혔다. 지금은 하늘이 문서 끝까지 검정 100%이고 여섯 칸이 다 무대다(2026-09-11 요청 ㉙).
 *
 * <p>그래서 <b>왼쪽의 맨몸 글자(`SectionHead`)는 밤의 사다리다</b> — 하늘이 검정 100%라 `ink`는
 * 1.1:1이다(`StickySection`의 주석). 오른쪽 세 단계는 전부 `Surface`(glass 표면) 위라 그 안의
 * `ink`는 그대로다.
 */
export function NewsToStock() {
  /*
   * 흐름 세 단계는 차례로 나타난다 — 한꺼번에 뜨면 순서가 있다는 사실이 드러나지 않는다.
   * 차례는 CSS가 만든다(`revealStagger` — 항목마다 `--reveal-delay`만 다르다). 2026-09-10까지는
   * `useSequence`로 타이머를 돌려 항목마다 `data-reveal`을 따로 바꿨는데, 여기서 단계를 따라
   * 바뀌는 것은 보이는지 여부뿐이라 리렌더 세 번이 하는 일이 전환 지연 하나와 같았다.
   */
  const { ref, shown } = useReveal<HTMLOListElement>({ threshold: 0.2 });

  return (
    <StickySection
      id="landing-flow"
      head={<SectionHead id="landing-flow" title={FLOW_SECTION.title} lead={FLOW_SECTION.lead} />}
    >
      {/*
        **22rem으로 묶는다**(2026-09-09 오너 요청 ⑬ — *"다이어그램 카드가 불필요하게 넓다"*).
        프레임을 1200px로 좁히면서(`frame.ts`) 이 열이 480px이 되었는데, 그 폭을 그대로 쓰면 세
        단계의 설명이 한 줄 반으로 끊겨 **카드가 담은 것보다 넓어 보인다.** 22rem에서 설명이 두
        줄로 고르게 앉는다.

        **열의 오른쪽 끝에 붙인다**(`lg:ml-auto`). 2026-09-10에는 위 칸의 나라 박스 **중심**에
        맞추려고 폭마다 여백을 실측해 `xl:ml-36`·`wide:ml-56`으로 두었는데, 2026-09-11 요청 ㉕로 그
        박스가 없어졌다(나라 칸의 내용은 지구본 옆 목록 하나다). 맞출 기준이 사라졌으므로 폭·글자
        크기·나라 이름이 바뀌어도 다시 재지 않는 단순한 규칙으로 둔다.

        **`ol`이다** — 순서가 내용의 일부이므로 보조 기술에도 순서로 전달된다. 화살표는
        `aria-hidden`이고 뜻은 목록의 순서가 갖는다(`AGENTS.md §6`).
      */}
      <ol ref={ref} className="flex w-full max-w-[22rem] flex-col gap-2 lg:ml-auto">
        {FLOW_SECTION.steps.map((flowStep, index) => (
          <li key={flowStep.title} className="flex flex-col gap-2">
            <Surface
              pad="lg"
              data-reveal={revealState(shown)}
              className={`flex flex-col gap-1.5 ${revealStagger(index)}`}
            >
              <p className="text-lg font-bold text-ink">{flowStep.title}</p>
              <p className="text-base leading-relaxed text-ink-dim">{flowStep.body}</p>
            </Surface>

            {index < FLOW_SECTION.steps.length - 1 && (
              <ArrowDown aria-hidden className="size-5 self-center text-line-faint" />
            )}
          </li>
        ))}
      </ol>
    </StickySection>
  );
}
