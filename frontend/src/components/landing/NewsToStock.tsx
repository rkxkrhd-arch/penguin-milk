"use client";

import { ArrowDown } from "lucide-react";
import { TodayHeadlineCard } from "@/components/news/TodayHeadlineCard";
import { Surface } from "@/components/ui/Surface";
import { useNewsGlobe, useNewsHeadlines } from "@/lib/news";
import { FLOW_SECTION } from "./copy";
import { IndustryBars } from "./IndustryBars";
import { SectionHead, StickySection } from "./StickySection";
import { useReveal } from "./useReveal";
import { useSequence } from "./useSequence";

/** 오늘의 헤드라인을 몇 줄까지 받을지. 흐름 설명 옆에 서는 카드라 세로로 길어지면 안 된다. */
const HEADLINE_LIMIT = 4;

/**
 * 세 번째 절 — 뉴스에서 종목까지 이어지는 흐름 (010 US3 · FR-002·008).
 *
 * <p><b>왼쪽에 붙는 것은 주장이고 오른쪽에 흐르는 것은 증거다.</b> 왼쪽에는 제목·설명과 함께
 * <b>오늘 뉴스가 몰린 업종</b>이 실제 값으로 서 있고(`IndustryBars`), 오른쪽에는 오늘의 실제
 * 헤드라인과 흐름 세 단계가 흐른다. "업종으로 묶는다"는 말을 옆에 있는 막대가 증명한다.
 *
 * <p><b>헤드라인 카드는 `TodayHeadlineCard`를 그대로 쓴다.</b> 그 카드는 `items`만 받고 스스로
 * 조회하지 않으므로(005 FR-037) 랜딩이 조회해 넘기면 뉴스 화면과 <b>같은 카드</b>가 선다.
 * 새로 만들면 배지·등락률·스파크라인 규칙이 두 벌이 된다.
 *
 * <p><b>조회가 실패하거나 오늘 것이 없으면 카드만 빠진다</b>(FR-008 · 001 FR-029). 재시도
 * 상자를 세우지 않는다 — 소개 화면에서 오류 상자는 서비스가 고장 난 것으로 읽힌다.
 *
 * <p><b>이 절에서도 지구본은 무대에 있다</b>(FR-003 · 2026-09-10 오너 요청 ㉑) — 이 컴포넌트가
 * `LandingGlobeStage` 안에 있는 것이 그 처리 전부다. 2026-09-09까지는 이 절부터 흐린 배경으로
 * 물러났는데, 밝은 하늘 위의 16% 지구본이 <b>지구본과 내용 사이에 낀 흰 막</b>으로 읽혔다.
 *
 * <p>그래서 <b>왼쪽의 맨몸 글자는 밤의 사다리다</b>(`SectionHead`·업종 제목·`IndustryBars`). 하늘이
 * 검정 100%라 `ink`는 1.1:1이다. 오른쪽은 전부 `glass` 표면 위라(`TodayHeadlineCard`의
 * `InsightCard`·흐름 세 단계의 `Surface`) 그 안의 `ink`는 그대로다.
 */
export function NewsToStock() {
  const headlines = useNewsHeadlines(HEADLINE_LIMIT);
  const globe = useNewsGlobe();
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.2 });

  // 흐름 세 단계는 차례로 나타난다 — 한꺼번에 뜨면 순서가 있다는 사실이 드러나지 않는다.
  const step = useSequence(FLOW_SECTION.steps.length, shown);

  const items = headlines.data?.items ?? [];
  const industries = globe.data?.industries ?? [];

  return (
    <StickySection
      id="landing-flow"
      head={
        <>
          <SectionHead
            id="landing-flow"
            title={FLOW_SECTION.title}
            lead={FLOW_SECTION.lead}
          />

          {industries.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-night-ink-dim">
                {FLOW_SECTION.industryHeading}
              </p>
              <IndustryBars industries={industries} />
            </div>
          )}
        </>
      }
    >
      {/*
        **위아래로 쌓는다**(2026-09-09). 예전에는 `lg`부터 좌우로 세웠는데, 상자를 1200px로
        좁히면서(`frame.ts`) 이 열이 480px이 되었다. 그 폭에서 좌우로 세우면 **헤드라인 카드가
        112px까지 줄어 글자가 네 줄로 끊긴다** — 좌우 배치는 26rem + 22rem + 간격, 곧 784px을
        요구한다.

        **쌓은 뒤에는 22rem으로 묶는다**(오너 요청 ⑬ — *"다이어그램 카드가 불필요하게 넓다"*).
        열 폭을 그대로 쓰면 480px인데, 세 단계의 설명이 한 줄 반으로 끊겨 **카드가 담은 것보다
        넓어 보인다.** 22rem은 좌우로 세우던 시절 이 목록이 쓰던 폭이고, 그 폭에서 설명이 두
        줄로 고르게 앉는다. 헤드라인 카드도 같은 폭이라 위아래가 한 덩어리로 읽힌다.
      */}
      <div ref={ref} className="flex max-w-[22rem] flex-col gap-4">
        {/* 실제 헤드라인. 없으면 이 자리에 문구 한 줄만 남는다. */}
        <div data-reveal={shown ? "shown" : "pending"} className="w-full">
          {items.length > 0 ? (
            <TodayHeadlineCard items={items} />
          ) : (
            <Surface pad="lg">
              <p className="text-base text-ink-dim">{FLOW_SECTION.headlineFallback}</p>
            </Surface>
          )}
        </div>

        {/*
          흐름 세 단계. **`ol`이다** — 순서가 내용의 일부이므로 보조 기술에도 순서로 전달된다.
          화살표는 `aria-hidden`이고 뜻은 목록의 순서가 갖는다(`AGENTS.md §6`).
        */}
        <ol className="flex w-full flex-col gap-2">
          {FLOW_SECTION.steps.map((flowStep, index) => (
            <li key={flowStep.title} className="flex flex-col gap-2">
              <Surface
                pad="lg"
                data-reveal={index < step ? "shown" : "pending"}
                className="flex flex-col gap-1.5"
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
      </div>
    </StickySection>
  );
}
