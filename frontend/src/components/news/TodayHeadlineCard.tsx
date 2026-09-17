import type { NewsHeadlines } from "@/api/news";
import { Sparkline } from "./Sparkline";
import { DirectionBadge, IndustryBadge } from "./badges";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";
import { CountryBadge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkRow } from "@/components/ui/Row";
import { formatSignedPct } from "@/lib/format";
import { topicHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

type Headline = NewsHeadlines["items"][number];

/**
 * 고른 날짜에 볼 뉴스가 없을 때 (2026-09-17 오너 요청).
 *
 * <p><b>화면 가운데 알약이던 것을 이 카드 안으로 옮겼다.</b> 그전에는 미생성 날짜에
 * `이 시기는 아직 준비되지 않았습니다`가 날짜 선택기 아래에 따로 섰는데, 오너가 그 문구를
 * 걷고 <b>헤드라인 카드가 직접 말하게</b> 해 달라고 요청했다. 없는 것이 뉴스이므로 뉴스를
 * 보여 주는 자리가 그 사실을 말하는 것이 맞다.
 */
export const NO_NEWS_FOR_DATE_MESSAGE = "해당 날짜의 뉴스가 존재하지 않습니다";

/**
 * 오늘의 헤드라인 — 첫 화면의 유일한 <b>기사 제목</b> (005 FR-037).
 *
 * <p><b>뉴스 서비스인데 첫 화면에 제목이 한 줄도 없었다.</b> 있던 것은 전부 집계값이다 —
 * 건수(`GlobalSummaryCard`), 업종 막대(`IndustryStatCard`), 거래량 배수(`OverlapCard`),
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
 *
 * <h2>행은 세 줄이다 (2026-09-11 오너 요청 · S15P21E103-230)</h2>
 * <b>배지 줄 · 제목 줄 · 숫자 줄</b>이 위에서 아래로 온다. 그전에는 방향 배지가 왼쪽에 서고 그
 * 옆에 두 줄 제목과 메타 한 줄(국가·업종·기사 수·등락률·스파크라인 다섯 가지)이 붙었는데, 좌측
 * 열이 300px이라 메타 줄이 접히고 제목은 한 줄이었다 두 줄이었다 해서 <b>행마다 높이와 모양이
 * 달랐다.</b> 세 줄로 나누면 세 행이 같은 자리에 같은 것을 두므로 표처럼 읽힌다.
 *
 * <ol>
 * <li><b>1행 — 국가 · 업종 · 방향 배지.</b> 읽는 순서다 — 어느 나라의, 어느 업종의, 좋은
 *   소식인가. 업종은 여기서도 배지지만 <b>링크가 아니다</b>(`IndustryBadge`의 `link={false}`) —
 *   줄 전체가 링크라 안에 링크를 또 두면 앵커 중첩이다(`ui/Row` · `AGENTS.md §8`).</li>
 * <li><b>2행 — 제목 한 줄.</b> 넘치면 말줄임표(`truncate`)다. 두 줄로 접던 것을 한 줄로 막은
 *   이유는 위와 같다 — 행 높이가 제목 길이를 따라가면 배지 줄과 숫자 줄의 자리가 행마다
 *   어긋난다. 전문은 누르면 열리는 레포트에 있고, 링크의 접근 가능한 이름에는 잘리지 않은
 *   제목이 그대로 들어간다(자르는 것은 CSS다).</li>
 * <li><b>3행 — 기사 수 · 등락률 · 스파크라인, 오른쪽 정렬.</b> 숫자를 오른쪽 끝에 모으면 세 행의
 *   숫자가 세로로 한 열이 되어 서로 비교가 된다.</li>
 * </ol>
 */
export function TodayHeadlineCard({ items }: { items: Headline[] }) {
  /*
   * 볼 것이 없는 날이면 그 사실을 이 카드가 말한다({@link NO_NEWS_FOR_DATE_MESSAGE}).
   *
   * **부르는 쪽이 빈 배열을 넘기는 것이 신호다.** 미생성 날짜에서는 훅이 직전에 보던 날짜의
   * 헤드라인을 그대로 내놓으므로(`useKeepPrepared`), 그 값을 그리면 **고른 날짜의 뉴스인 것처럼
   * 보인다.** 그래서 페이지가 그 경우에 빈 배열을 넘긴다.
   */
  if (items.length === 0) {
    return (
      <InsightCard>
        <InsightCardHeader title="오늘의 헤드라인" hint="오늘" />
        <EmptyState message={NO_NEWS_FOR_DATE_MESSAGE} />
      </InsightCard>
    );
  }

  return (
    <InsightCard>
      {/* 힌트는 그 카드가 **언제 것**인지만 말한다 — 다른 카드 셋과 같은 규칙이다. */}
      <InsightCardHeader title="오늘의 헤드라인" hint="오늘" />

      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const change = item.changePct;
          return (
            <li key={item.id}>
              <LinkRow href={topicHref(item.id)}>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  {/*
                    1행 — 배지 셋. 국가 배지가 이 카드에 필수다 — 국가를 넘나드는 목록이라 어느
                    나라 뉴스인지가 행에 없으면 읽는 사람이 전부 국내로 읽는다. 이름은 서버가 준
                    값을 그대로 쓴다(주인은 백엔드 `company/Countries`). 업종 배지는 링크가 아니다
                    — 줄 전체가 링크다(위 docblock).
                  */}
                  <span className="flex flex-wrap items-center gap-1.5">
                    <CountryBadge code={item.country.code} name={item.country.name} />
                    <IndustryBadge industry={item.industry} link={false} />
                    <DirectionBadge direction={item.direction} />
                  </span>

                  {/*
                    2행 — 제목 한 줄. `truncate`가 서려면 이 칸까지 `min-w-0`이 이어져야 한다 —
                    바깥 칸이 그것을 갖고, 이 span은 flex 자식이라 블록으로 선다. 폴백 제목(대표
                    키워드 나열)도 같은 크기로 둔다 — 작게 만들면 "덜 중요한 토픽"으로 읽히는데
                    사실은 배치가 제목을 못 만든 것뿐이다(`TopicCard`와 같은 판단).
                  */}
                  <span className="truncate text-sm leading-snug text-ink">{item.title}</span>

                  {/* 3행 — 숫자들. 오른쪽에 모아 세 행의 숫자가 세로로 한 열이 되게 한다. */}
                  <span className="flex items-center justify-end gap-1.5 text-xs text-ink-dim">
                    {/*
                      기사 수가 이 카드의 정렬 근거다. 보이지 않으면 왜 이 셋이 뽑혔는지
                      알 수 없고, 순서가 자의적으로 보인다.
                    */}
                    <span className="num">기사 {item.articleCount}건</span>
                    {/*
                      `changePct`가 null이면 **그 요소만 생략한다**(FR-010 · `screens.md §7`).
                      0이나 `—`로 채우지 않는다 — 표본이 없는 것과 안 움직인 것은 다르다.
                      스파크라인은 장식이고 정확한 값은 이 숫자가 말하므로(`Sparkline`) 그래프
                      옆에 남는다.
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
