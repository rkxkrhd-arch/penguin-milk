import type { NewsHeadlines } from "@/api/news";
import { Sparkline } from "./Sparkline";
import { DirectionBadge } from "./badges";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";
import { CountryBadge } from "@/components/ui/Badge";
import { LinkRow } from "@/components/ui/Row";
import { formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { topicHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

type Headline = NewsHeadlines["items"][number];

/**
 * 오늘의 헤드라인 — 첫 화면의 유일한 <b>기사 제목</b> (005 FR-037).
 *
 * <p><b>뉴스 서비스인데 첫 화면에 제목이 한 줄도 없었다.</b> 있던 것은 전부 집계값이다 —
 * 건수(`TodaySummaryRow`), 업종 막대(`IndustryStatCard`), 거래량 배수(`OverlapCard`),
 * 키워드 칩(`TrendingKeywordCard`). 실제 토픽은 지구본에서 나라를 눌러 브리핑 패널을 열어야
 * 처음 만났다.
 *
 * <p><b>고르는 기준은 기사 수다</b>(`/api/news/headlines`) — 여러 매체가 같은 사건을 얼마나
 * 물었는지가 곧 "오늘 제일 큰 뉴스"다. 국가로 좁히지 않으므로 <b>행마다 국가 배지가 붙는다.</b>
 * 예전에는 "토픽이 가장 많은 나라"를 먼저 고르고 그 나라 뉴스를 보였는데, 그러면 국가 동점
 * 규칙이 화면에 드러나 사용자가 <b>왜 늘 같은 나라인지</b>를 묻게 됐다.
 *
 * <p><b>같은 카드 껍데기·같은 헤더를 쓴다.</b> 지구본이 1급이라는 규칙(FR-027)은 이 카드에도
 * 그대로 적용된다 — 제목이 `text-sm`을 넘지 않는 것도, 카드 안에 카드를 두지 않는 것도 좌측
 * 세 장과 같다. 이 카드가 하는 일은 <b>위계를 올리는 것이 아니라 빈 자리를 채우는 것</b>이다.
 *
 * <p><b>행 모양은 브리핑 패널의 `TopicCard`와 같은 계약을 쓴다</b>(`Headline` = `TopicCard` +
 * 국가 + 기사 수). 배지·등락률·스파크라인 규칙이 두 벌이 되지 않는다.
 */
export function TodayHeadlineCard({ items }: { items: Headline[] }) {
  return (
    <InsightCard>
      {/* 힌트는 그 카드가 **언제 것**인지만 말한다 — 다른 카드 셋과 같은 규칙이다. */}
      <InsightCardHeader title="오늘의 헤드라인" hint="오늘" />

      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const change = item.changePct;
          return (
            <li key={item.id}>
              <LinkRow href={topicHref(item.id)} align="start">
                <DirectionBadge direction={item.direction} />

                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  {/*
                    두 줄에서 자른다. 좌측 열은 300px이라 긴 제목은 넉 줄이 되는데, 그러면
                    카드 넷이 세로로 밀려 지구본이 화면에서 사라진다. 폴백 제목(대표 키워드
                    나열)도 같은 크기로 둔다 — 작게 만들면 "덜 중요한 토픽"으로 읽히는데
                    사실은 배치가 제목을 못 만든 것뿐이다(`TopicCard`와 같은 판단).
                  */}
                  <span className="line-clamp-2 text-sm leading-snug text-ink">{item.title}</span>

                  <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-dim">
                    {/*
                      국가 배지가 이 카드에 필수다 — 국가를 넘나드는 목록이라 어느 나라
                      뉴스인지가 행에 없으면 읽는 사람이 전부 국내로 읽는다.
                      이름은 서버가 준 값을 그대로 쓴다(주인은 백엔드 `company/Countries`).
                    */}
                    <CountryBadge code={item.country.code} name={item.country.name} />
                    <span>{industryLabel(item.industry)}</span>
                    {/*
                      기사 수가 이 카드의 정렬 근거다. 보이지 않으면 왜 이 셋이 뽑혔는지
                      알 수 없고, 순서가 자의적으로 보인다.
                    */}
                    <span className="num">기사 {item.articleCount}건</span>
                    {/*
                      `changePct`가 null이면 **그 요소만 생략한다**(FR-010 · `screens.md §7`).
                      0이나 `—`로 채우지 않는다 — 표본이 없는 것과 안 움직인 것은 다르다.
                    */}
                    {change !== null && change !== undefined && (
                      <span className={`num ${pctTone(change)}`}>{formatSignedPct(change)}</span>
                    )}
                    {/* 표본이 둘 미만이면 스스로 아무것도 그리지 않는다. */}
                    <Sparkline values={item.sparkline} />
                  </span>
                </span>
              </LinkRow>
            </li>
          );
        })}
      </ul>
    </InsightCard>
  );
}
