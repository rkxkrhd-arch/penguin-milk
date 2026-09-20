"use client";

import { DirectionBadge } from "@/components/news/badges";
import { Badge } from "@/components/ui/Badge";
import { Meter } from "@/components/ui/Meter";
import { SawChecklist } from "@/components/ui/SawChecklist";
import { AmountRow } from "@/components/ui/Stat";
import { Surface } from "@/components/ui/Surface";
import { FeeBreakdown } from "@/features/trade/FeeBreakdown";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { industryTintClass } from "@/lib/industryColor";
import { SAW_ITEMS, type Saw } from "@/lib/saw";
import { pctTone } from "@/lib/tone";
import { CardHead } from "./CardHead";
import { JUDGEMENT_SECTION } from "./copy";
import {
  DEMO_COMPANY,
  DEMO_COSTS,
  DEMO_ORDER,
  DEMO_RESULT,
  DEMO_SAW,
  DEMO_SAW_RATE_PCT,
  DEMO_TOPIC,
} from "./demoScenario";
import { SectionHead } from "./LandingSection";
import { StickySection } from "./StickySection";
import { useCountUp } from "./useCountUp";
import { revealState, useReveal } from "./useReveal";
import { revealStagger, useSequence } from "./useSequence";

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
 *
 * <p><b>이 칸은 `useSequence`를 그대로 쓴다.</b> 흐름·랭킹 칸은 2026-09-10에 CSS 지연
 * (`revealStagger`)으로 바꿨지만, 여기서는 단계마다 <b>확인 항목의 체크 상태(데이터)</b>가 바뀌고
 * 넷이 끝난 사실이 비용 내역·확인율의 시작 신호다 — 보이는지 여부만 바뀌는 곳이 아니다.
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
          {/* 예시임을 알리는 표시는 헤더에 고정이다(FR-009 · `CardHead`). */}
          <CardHead demo>{JUDGEMENT_SECTION.orderHeading}</CardHead>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/*
                업종은 자기 포인트 컬러, 방향은 의미색이다 — 둘은 다른 축이라 섞지 않는다
                (`AGENTS.md §1`). `news/badges`의 `IndustryBadge`는 스크리너로 가는 링크라
                여기서 쓰지 않는다: 이 종목은 가상이므로 목록에 존재하지 않는다. 색만 그쪽과
                같은 표에서 받아 **랜딩의 예시 배지와 서비스의 배지가 갈리지 않게** 한다.
              */}
              <Badge tone="none" className={industryTintClass(DEMO_COMPANY.industry)}>
                {industryLabel(DEMO_COMPANY.industry)}
              </Badge>
              <DirectionBadge direction={DEMO_TOPIC.direction} />
            </div>

            <p className="text-base font-semibold text-ink">{DEMO_TOPIC.title}</p>

            <p className="num text-sm text-ink-faint">
              {DEMO_COMPANY.name} · {DEMO_COMPANY.code} · {DEMO_ORDER.qty}주 ×{" "}
              {formatKrw(DEMO_ORDER.priceKrw)}
            </p>
          </div>

          <div data-reveal={revealState(sawDone)}>
            <FeeBreakdown costs={DEMO_COSTS} side="buy" currency="KRW" />
          </div>
        </Surface>

        {/* ② 무엇을 확인했나 */}
        <Surface radius="lg" pad="lg" className="flex flex-col gap-4">
          <CardHead>{JUDGEMENT_SECTION.sawHeading}</CardHead>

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
            <Meter percent={sawRate ?? 0} label={`${JUDGEMENT_SECTION.sawRateLabel} ${DEMO_SAW_RATE_PCT}%`} size="md" />
          </div>
        </Surface>

        {/* ③ 하루 뒤 */}
        <Surface
          radius="lg"
          pad="lg"
          data-reveal={revealState(sawDone)}
          /* 비용 내역이 먼저, 이 카드가 한 박자 뒤다 — 간격은 확인 항목이 켜지던 것과 같다. */
          className={`flex flex-col gap-3 ${revealStagger(1)}`}
        >
          <CardHead demo>{JUDGEMENT_SECTION.resultHeading}</CardHead>

          {/*
            **줄은 `AmountRow`다**(`AGENTS.md` 인벤토리 — 왼쪽 라벨 · 오른쪽 금액). 바로 옆
            카드의 비용 내역(`FeeBreakdown`)이 같은 줄을 쓰므로, 여기서 따로 조립하면 같은 칸
            안에서 라벨 색이 두 가지가 된다(2026-09-10까지 그랬다). 평가액이 이 카드의 합계
            줄이라 `emphasis`다.
          */}
          <dl className="flex flex-col gap-2 text-base">
            <AmountRow
              label={JUDGEMENT_SECTION.resultLabels.close}
              value={formatKrw(DEMO_RESULT.closeKrw)}
            />
            <AmountRow
              label={JUDGEMENT_SECTION.resultLabels.value}
              value={formatKrw(DEMO_RESULT.valueKrw)}
              emphasis
            />
            <AmountRow
              label={JUDGEMENT_SECTION.resultLabels.change}
              /* 색과 부호를 같은 숫자 하나에서 낸다(`lib/tone.pctTone`). */
              value={
                <span className={pctTone(DEMO_RESULT.changePct)}>
                  {formatSignedPct(DEMO_RESULT.changePct)}
                </span>
              }
            />
          </dl>
        </Surface>
      </div>
    </StickySection>
  );
}
