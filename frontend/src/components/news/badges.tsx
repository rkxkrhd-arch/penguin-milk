import { Badge, BadgeLink } from "@/components/ui/Badge";
import { industryLabel } from "@/lib/industry";
import { industryTintClass } from "@/lib/industryColor";
import { replayIndustryHref, screenerHref, type ReplayLinkContext } from "@/lib/routes";
import { directionLabel, directionTone, impactLabel } from "@/lib/topicMeta";

/**
 * 토픽 배지 3종 (T044 · FR-009 · SC-003).
 *
 * ⚠️ **의미색과 국가색은 다른 축이고 섞지 않는다**(`AGENTS.md §1` · `screens.md §2-3`).
 * 방향(호재/악재)은 의미색, 국가는 국가색이다. 미국 토픽이 호재여도 국가 배지는 orange,
 * 방향 배지는 emerald다.
 *
 * 영향 배지는 **무채색**이다 — 분류일 뿐 좋고 나쁨이 아니다. 색을 주면 사용자가 의미를
 * 찾는다. **업종은 2026-09-16부터 자기 포인트 컬러를 쓴다**(`lib/industryColor.ts`) —
 * 그 색은 세 번째 축이라 좋고 나쁨을 말하지 않고, 업종이 무엇인지만 말한다.
 *
 * <p><b>모양은 `ui/Badge`가, 말과 색은 `lib/industry`·`lib/topicMeta`가 소유한다.</b>
 * 이 파일이 라벨 맵을 들고 있던 동안 업종은 `lib/industry.ts`와, 방향·영향은 002 `TopicRow`·
 * 006 `SearchResults`와 각각 두 벌이었다.
 */

/**
 * 업종 — **업종 포인트 컬러 tint 10%.** 농도는 국가 배지와 같다(`ui/Badge`의 `CountryBadge`).
 * **누르면 그 업종의 스크리너(S6)로 간다**(2026-09-08).
 *
 * <p><b>2026-09-16까지 무채색이었다</b>(사용자 요청으로 바뀜). 그때의 근거는 *"분류에 색을
 * 주면 사용자가 의미를 찾는다"*였고 그 걱정은 여전히 맞다 — 그래서 <b>업종색은 의미색 셋과
 * ΔE 30 이상 떨어진 값들</b>이다(`globals.css`). 같은 줄에 국가·업종·방향 배지 셋이 서므로
 * (`TodayHeadlineCard` 1행) 업종색이 에메랄드·진홍을 닮으면 분류가 판단으로 읽힌다.
 *
 * <p><b>`tone="none"`인 이유.</b> 색이 업종마다 다르니 `ui/Badge`의 톤 표에 담을 수 없다.
 * 톤을 주면서 `className`으로 덮으면 같은 특이도의 클래스가 둘이 되어 출력 순서가 승자를
 * 정한다 — `none`은 색 클래스를 아예 내지 않는다.
 *
 * <p>방향·영향과 달리 업종만 목적지를 갖는다. 셋 중 <b>업종만 다른 화면의 조건</b>으로
 * 그대로 쓰이기 때문이다 — S6은 업종으로 종목을 좁히지만 호재·악재로 좁히는 화면은 없다.
 * 그래서 셋을 한 줄에 두고도 하나만 링크인 것이 어긋나 보이지 않는다.
 *
 * <p>주소를 만드는 것은 `lib/routes`의 `screenerHref` 하나다(AGENTS.md §10 — 목적지는 한
 * 곳에서만 만든다). S1 업종별 토픽 행이 쓰던 것과 같은 함수다.
 *
 * <p><b>줄 전체가 링크인 자리에서는 `link={false}`다</b>(`TodayHeadlineCard` · 2026-09-11).
 * `ui/Row`의 `LinkRow` 안에 링크를 또 두면 앵커 중첩이라 HTML 파서가 갈라 놓아 서버 렌더와
 * 클라이언트 렌더의 트리가 어긋난다(`AGENTS.md §8`). 모양·색·말은 같고 `<Link>`가 `<span>`이
 * 될 뿐이라, 업종 배지가 두 벌이 되지 않게 여기서 가른다.
 */
export function IndustryBadge({
  industry,
  link = true,
  replay = null,
}: {
  industry: string;
  link?: boolean;
  /**
   * 세션 안에서 열렸으면 그 주차의 같은 업종 목록으로 간다(009 FR-051).
   *
   * <p>`link={false}`면 쓰이지 않는다 — 링크가 아닌 자리에는 목적지 자체가 없다.
   */
  replay?: ReplayLinkContext | null;
}) {
  const label = industryLabel(industry);
  const tint = industryTintClass(industry);
  if (!link)
    return (
      <Badge tone="none" className={tint}>
        {label}
      </Badge>
    );

  // `pointer-events-auto` — 토픽 카드의 배지 줄이 클릭을 통과시키므로(`TopicCard`, -211) 링크인
  // 이 배지만 다시 받는다. 다른 자리(레포트 헤더)에서는 부모가 통과시키지 않아 아무 효과가 없다.
  return (
    <BadgeLink
      href={replay ? replayIndustryHref(replay, industry) : screenerHref(industry)}
      tone="none"
      className={`pointer-events-auto ${tint}`}
    >
      {label}
    </BadgeLink>
  );
}

/** 방향 — **의미색**. 호재 emerald · 악재 pink · 혼조는 판단 불가라 중립. */
export function DirectionBadge({ direction }: { direction: string }) {
  return <Badge tone={directionTone(direction)}>{directionLabel(direction)}</Badge>;
}

/** 영향 — 분류다. 무채색. 직접/간접은 좋고 나쁨이 아니다. */
export function ImpactBadge({ impact }: { impact: string }) {
  return <Badge tone="outline">{impactLabel(impact)}</Badge>;
}
