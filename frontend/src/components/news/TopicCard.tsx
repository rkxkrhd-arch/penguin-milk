import Link from "next/link";
import type { CountryTopics } from "@/api/news";
import { DirectionBadge, ImpactBadge, IndustryBadge } from "./badges";
import { KeywordChip } from "./KeywordChip";
import { Sparkline } from "./Sparkline";
import { formatSignedPct } from "@/lib/format";
import { SummaryPendingBadge } from "@/components/shell/SummaryPending";
import { Surface } from "@/components/ui/Surface";
import { topicHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

type Card = CountryTopics["items"][number];

/**
 * 브리핑 패널의 토픽 카드 (T044 · FR-009).
 *
 * **제목이 카드에서 가장 크다**(`text-base`) — 카드의 1급 정보다. 배지·변동률·키워드는
 * 그 아래 위계다. 폴백 제목(대표 키워드 나열)도 같은 크기로 둔다: 작게 만들면
 * "덜 중요한 토픽"으로 읽히는데 사실은 배치가 제목을 못 만든 것뿐이다.
 *
 * 다만 **그 사실은 말한다** — `fallback`이면 배지 줄 끝에 `요약 준비 중`을 붙인다. 이유와
 * 문구는 `shell/SummaryPending`이 갖는다(S15P21E103-184).
 *
 * ⚠️ **카드 전체를 `<Link>`로 감싸지 않는다.** 안에 키워드 칩이라는 또 다른 링크가 있고,
 * 앵커 중첩은 HTML상 불법이라 하이드레이션이 깨지고 키워드를 눌러도 카드 이동이 같이 걸린다.
 * 대신 제목 링크를 카드 전체로 늘린다(`after:absolute after:inset-0`) — 카드 아무 데나 눌러도
 * 레포트로 가되, 키워드 칩만 `relative z-10`으로 그 위에 올려 자기 목적지를 지킨다.
 */
export function TopicCard({ card }: { card: Card }) {
  const change = card.changePct;

  return (
    <Surface as="article" className="relative flex flex-col gap-2 transition-colors hover:border-neon-blue">
      {/*
        키워드 칩과 같은 이유로 `relative z-10`이다 — 업종 뱃지가 링크(S6)가 되면서 늘어난
        제목 링크(`after:inset-0`) 아래에 깔리면 눌러도 레포트로만 간다. 제목 링크가 DOM에서
        뒤라 그냥 두면 배지 줄 위를 덮는다.

        **줄 자체는 클릭을 통과시킨다**(`pointer-events-none`, S15P21E103-211). z-10으로 올린
        것은 이 줄 전체라, 방향·영향 배지와 배지 사이 여백을 눌러도 레포트로 가지 않았다 —
        누를 수 있는 것은 업종 배지 하나인데 줄 전체가 클릭을 먹었다. 그래서 줄은 통과시키고
        링크인 업종 배지만 `pointer-events-auto`로 되살린다(`IndustryBadge`). 새 배지에만
        `none`을 주는 것은 소용없다 — 부모가 받는다(-184 코드리뷰).
      */}
      <div className="pointer-events-none relative z-10 flex flex-wrap items-center gap-1.5">
        <IndustryBadge industry={card.industry} />
        <DirectionBadge direction={card.direction} />
        <ImpactBadge impact={card.impact} />
        {card.fallback && <SummaryPendingBadge className="ml-auto" />}
      </div>

      <h3 className="font-display text-base leading-snug font-bold text-ink">
        <Link href={topicHref(card.id)} className="after:absolute after:inset-0">
          {card.title}
        </Link>
      </h3>

      {/*
        `changePct`가 null이면 **그 요소만 생략한다**(FR-010 · screens.md §7).
        0이나 `-`로 채우지 않는다 — 표본이 없는 것과 안 움직인 것은 다르다.
      */}
      {change !== null && change !== undefined && (
        <div className="flex items-center gap-2">
          <span className={`num text-sm ${pctTone(change)}`}>
            업종 평균 {formatSignedPct(change)}
          </span>
          <Sparkline values={card.sparkline} />
        </div>
      )}

      {card.summaryFirstLine && (
        <p className="line-clamp-2 text-sm leading-relaxed text-ink-dim">{card.summaryFirstLine}</p>
      )}

      {/*
        z-10으로 늘어난 제목 링크 위에 올린다 — 칩은 자기 목적지(006 검색)로 가야 한다.
        배지 줄과 같은 이유로 줄은 통과시키고 칩만 받는다(`KeywordChip`) — 칩 사이 여백을
        누른 사용자는 카드를 누른 것이다.
      */}
      {card.keywords.length > 0 && (
        <div className="pointer-events-none relative z-10 flex flex-wrap gap-1">
          {card.keywords.slice(0, 5).map((k) => (
            <KeywordChip key={k.id} term={k.term} />
          ))}
        </div>
      )}
    </Surface>
  );
}
