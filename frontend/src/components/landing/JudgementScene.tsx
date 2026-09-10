"use client";

import { DirectionBadge } from "@/components/news/badges";
import { Badge } from "@/components/ui/Badge";
import { Meter } from "@/components/ui/Meter";
import { SawChecklist } from "@/components/ui/SawChecklist";
import { Surface } from "@/components/ui/Surface";
import { FeeBreakdown } from "@/features/trade/FeeBreakdown";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { SAW_ITEMS, type Saw } from "@/lib/saw";
import { pctTone } from "@/lib/tone";
import { DEMO_BADGE, JUDGEMENT_SECTION } from "./copy";
import {
  DEMO_COMPANY,
  DEMO_COSTS,
  DEMO_ORDER,
  DEMO_RESULT,
  DEMO_SAW,
  DEMO_SAW_RATE_PCT,
  DEMO_TOPIC,
} from "./demoScenario";
import { SectionHead, StickySection } from "./StickySection";
import { useCountUp } from "./useCountUp";
import { useReveal } from "./useReveal";
import { useSequence } from "./useSequence";

/**
 * 네 번째 절 — 투자 습관을 교정하세요: 무엇을 보고 샀는지가 주문 옆에 남는다
 * (010 US4 · FR-002·009·010). 제목과 설명은 2026-09-10 오너 요청으로 권유형이 되었다(`copy.ts`).
 *
 * <p><b>확인 항목이 하나씩 켜지는 것이 이 절의 연출 전부다.</b> 넷이 다 켜지면 비용 내역과
 * 확인율이 이어서 나타난다 — 순서가 곧 이 서비스가 주장하는 순서다(보고, 사고, 남는다).
 *
 * <p><b>비용 줄은 `features/trade/FeeBreakdown`을 재사용한다.</b> 예상·확인·결과 세 자리가
 * 이미 그것을 공유하므로(003 T006 · SC-011), 랜딩이 따로 그리면 네 번째 사본이 생긴다.
 * 계약 타입 `Costs`를 그대로 쓰므로 계약이 바뀌면 이 예시가 컴파일에서 먼저 걸린다.
 *
 * <p><b>숫자는 전부 예시이고 그 사실이 화면에 있다</b>(FR-009). `예시` 배지를 헤더에 고정하고,
 * 종목 이름 자체가 가상임을 드러낸다 — 실제 상장사 이름에 지어낸 가격을 붙이면 사실이 아닌
 * 시세를 그 회사의 것으로 보이게 만든다.
 *
 * <p>카드 셋을 두 열로 두는 것이 의도다. 한 열로 쌓으면 세로가 세 화면이 되고 그 대부분이 빈다.
 */
export function JudgementScene() {
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.2 });

  const step = useSequence(SAW_ITEMS.length, shown);
  const sawDone = step >= SAW_ITEMS.length;

  /** 아직 차례가 오지 않은 항목은 미확인으로 둔다 — `SawChecklist`가 그대로 그린다. */
  const saw: Saw = SAW_ITEMS.reduce<Saw>(
    (acc, item, index) => ({ ...acc, [item.key]: index < step ? DEMO_SAW[item.key] : false }),
    { news: false, chart: false, volume: false, fin: false },
  );

  // 확인율은 항목이 다 켜진 뒤에 자란다. 세는 중에 막대가 흔들리면 값이 아니라 애니메이션이 읽힌다.
  const sawRate = useCountUp(DEMO_SAW_RATE_PCT, sawDone);

  return (
    <StickySection
      id="landing-judgement"
      head={
        <>
          <SectionHead
            id="landing-judgement"
            title={JUDGEMENT_SECTION.title}
            lead={JUDGEMENT_SECTION.lead}
          />
          {/* 표면 없이 검정 하늘 위에 놓이는 글자라 밤의 사다리다(`SectionHead`와 같은 이유). */}
          <p className="text-sm text-night-ink-faint">{JUDGEMENT_SECTION.note}</p>
        </>
      }
    >
      <div ref={ref} className="grid gap-3 sm:grid-cols-2">
        {/* ① 무엇을 보고 판단했나 */}
        <Surface radius="lg" pad="lg" className="flex flex-col gap-4 sm:row-span-2">
          <header className="flex items-baseline gap-2">
            <h3 className="text-base font-bold text-ink">{JUDGEMENT_SECTION.orderHeading}</h3>
            {/* 예시임을 알리는 표시는 헤더에 고정이다(FR-009). */}
            <Badge tone="outline" size="sm">
              {DEMO_BADGE}
            </Badge>
          </header>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/*
                업종은 분류라 무채색이고, 방향은 의미색이다 — 둘은 다른 축이라 섞지 않는다
                (`AGENTS.md §1`). `news/badges`의 `IndustryBadge`는 스크리너로 가는 링크라
                여기서 쓰지 않는다: 이 종목은 가상이므로 목록에 존재하지 않는다.
              */}
              <Badge tone="outline">{industryLabel(DEMO_COMPANY.industry)}</Badge>
              <DirectionBadge direction={DEMO_TOPIC.direction} />
            </div>

            <p className="text-base font-semibold text-ink">{DEMO_TOPIC.title}</p>

            <p className="num text-sm text-ink-faint">
              {DEMO_COMPANY.name} · {DEMO_COMPANY.code} · {DEMO_ORDER.qty}주 ×{" "}
              {formatKrw(DEMO_ORDER.priceKrw)}
            </p>
          </div>

          <div data-reveal={sawDone ? "shown" : "pending"}>
            <FeeBreakdown costs={DEMO_COSTS} side="buy" currency="KRW" />
          </div>
        </Surface>

        {/* ② 무엇을 확인했나 */}
        <Surface radius="lg" pad="lg" className="flex flex-col gap-4">
          <h3 className="text-base font-bold text-ink">{JUDGEMENT_SECTION.sawHeading}</h3>

          <SawChecklist saw={saw} />

          <div className="flex flex-col gap-1.5">
            <p className="flex items-baseline justify-between">
              <span className="text-sm text-ink-faint">{JUDGEMENT_SECTION.sawRateLabel}</span>
              {/*
                확인율에는 의미색을 쓰지 않는다 — 방향이 없는 값이다(`lib/tone` 주석).
                오른 것이 아니라 그냥 값이라 `text-ink`다.
              */}
              <span className="num text-2xl font-bold text-ink">
                {sawRate === null ? "—" : formatPct(sawRate, 0)}
              </span>
            </p>
            <Meter percent={sawRate ?? 0} label={`확인율 ${DEMO_SAW_RATE_PCT}%`} size="md" />
          </div>
        </Surface>

        {/* ③ 하루 뒤 */}
        <Surface
          radius="lg"
          pad="lg"
          data-reveal={sawDone ? "shown" : "pending"}
          className="flex flex-col gap-3 [--reveal-delay:200ms]"
        >
          <header className="flex items-baseline gap-2">
            <h3 className="text-base font-bold text-ink">{JUDGEMENT_SECTION.resultHeading}</h3>
            <Badge tone="outline" size="sm">
              {DEMO_BADGE}
            </Badge>
          </header>

          <dl className="flex flex-col gap-2 text-base">
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-dim">종가</dt>
              <dd className="num text-ink">{formatKrw(DEMO_RESULT.closeKrw)}</dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-dim">평가액</dt>
              <dd className="num font-bold text-ink">{formatKrw(DEMO_RESULT.valueKrw)}</dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-dim">주가</dt>
              {/* 색과 부호를 같은 숫자 하나에서 낸다(`lib/tone.pctTone`). */}
              <dd className={`num font-bold ${pctTone(DEMO_RESULT.changePct)}`}>
                {formatSignedPct(DEMO_RESULT.changePct)}
              </dd>
            </div>
          </dl>
        </Surface>
      </div>
    </StickySection>
  );
}
