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
 * 읽혔다. 지금은 하늘이 마지막 칸 앞까지 검정 100%이므로 그 막이 생기지 않는다.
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
        상자를 1200px로 좁히면서(`frame.ts`) 이 열이 480px이 되었는데, 그 폭을 그대로 쓰면 세
        단계의 설명이 한 줄 반으로 끊겨 **카드가 담은 것보다 넓어 보인다.** 22rem에서 설명이 두
        줄로 고르게 앉는다.

        ★ **중심을 위 칸의 나라 박스에 맞춘다**(2026-09-10 오너 요청). 나라 칸의 `CountryPanel`은
        오른쪽 열(뷰포트 중앙 + 24px)에서 시작해 **자기 폭만큼 오른쪽으로 물러나므로** 그 중심은
        `중앙 + 24px + 1.5 × 박스 폭`이다. 이 열은 중앙 − 40px에서 시작하고(`xl`부터. 22rem +
        gap 3rem) 이 목록은 22rem이므로, 목록의 왼쪽 여백은 `1.5 × 박스 폭 − 112px`이어야 한다.

        박스 폭은 **첫 나라(대한민국)** 기준으로 헤드리스 Chrome에서 실측했다(2026-09-10,
        `h2`가 가장 넓다 — 국기 + `gap-3` + 네 글자):

          text-4xl(`lg`~`wide` 미만) 170.7px → 여백 144px = `xl:ml-36`
          text-5xl(`wide` 이상)      223.6px → 여백 223.4px ≈ `wide:ml-56`(224px)

        ⚠️ **나라를 바꾸면 박스 폭이 달라져 중심도 옮겨 간다**(다른 네 나라는 버튼 폭 151.3px이
        정해 중심이 대한민국보다 29~108px 왼쪽이다). 이 목록은 스크롤을 내리며 처음 보는 상태,
        곧 첫 나라에 맞춘다. 나라 이름·국기·버튼 문구나 그 글자 크기를 바꾸면 위 값을 다시 잰다.

        ⚠️ **`lg`(1024~1279)에서는 맞추지 못해 오른쪽 끝까지만 민다**(`ml-auto`). 그 폭에서
        같은 식을 쓰면 목록의 오른쪽 끝이 인디케이터 자리(160px)를 100px 넘게 침범한다. 열의
        오른쪽 끝에 붙이면 1024에서 112px, 1279에서 16px 모자란 채로 가장 가까이 간다.
        `xl`부터는 목록이 열의 오른쪽 끝을 96px 넘어가지만, 인디케이터 자리(160px) 앞 16.5px에서
        멈추고 라벨과는 50px 떨어져 있으며 가로 스크롤도 생기지 않는다(1280·1440·1920·2560 실측) —
        나라 박스가 같은 자리에서 같은 일을 하고 있다(`CountryPanel`의 `translate-x-full` 문단).

        ⚠️ **세 구간을 `max-*`로 잘라 서로 겹치지 않게 둔다.** `lg:ml-auto xl:ml-36 wide:ml-56`
        으로 쌓으면 **1440 이상에서 `xl:ml-36`이 이긴다** — `wide`만 px이고 나머지 단계는 rem이라
        Tailwind가 크기순으로 정렬하지 못해 `wide` 규칙이 `xl` 규칙보다 **앞에** 나온다
        (2026-09-10 컴파일 결과로 확인 · `globals.css`의 `--breakpoint-wide` 주석). 구간이 겹치지
        않으면 CSS 순서가 어떻든 한 규칙만 맞는다.

        **`ol`이다** — 순서가 내용의 일부이므로 보조 기술에도 순서로 전달된다. 화살표는
        `aria-hidden`이고 뜻은 목록의 순서가 갖는다(`AGENTS.md §6`).
      */}
      <ol
        ref={ref}
        className="flex w-full max-w-[22rem] flex-col gap-2 lg:max-xl:ml-auto xl:max-wide:ml-36 wide:ml-56"
      >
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
