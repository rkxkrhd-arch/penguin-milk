import Link from "next/link";
import type { components } from "@/api/schema";
import { CountryBadge } from "@/components/ui/Badge";
import { formatMonthDay } from "@/lib/format";
import { topicHref } from "@/lib/routes";
import { directionLabel, directionTextTone, impactLabel } from "@/lib/topicMeta";

type Topic = components["schemas"]["TopicRow"];

/**
 * 관련 뉴스 한 행 — 국가 배지 · 날짜 · **제목** · 방향 · 영향 (T035 · 002 FR-015 · `screens.md S5`).
 *
 * ```
 * 데스크톱  미국  8/31  AI 칩 수요 급증                    호재 · 직접
 *
 * 모바일    미국  8/31  호재 · 직접        ← §8: 배지·날짜·방향
 *           AI 칩 수요 급증                ← 제목 전폭 326
 * ```
 *
 * **제목이 1급이다**(`text-base`). 배지·날짜·방향은 메타라 `text-xs`로 눌러 둔다 — 다 같은
 * 크기면 무엇을 먼저 읽어야 하는지가 사라진다(헌법 II).
 *
 * ### 모바일 2줄의 순서가 정해져 있다
 *
 * §8: *"관련 뉴스 행은 모바일에서 **2줄**(배지·날짜·방향 / 제목 전폭 326). 한 줄이면 제목에
 * 110px밖에 안 남는다"*. 그래서 DOM 순서를 **메타 먼저, 제목 나중**으로 두고 데스크톱에서만
 * 제목을 가운데로 끌어온다(`sm:order-2` / `sm:order-3`).
 *
 * 제목을 DOM에서 먼저 두고 `basis-full`로 한 줄을 주면 모바일이 **3줄**이 된다 —
 * 제목이 한 줄, 방향·영향이 밀려 또 한 줄. 처음 구현이 그랬다.
 *
 * ### 필드는 다섯이다
 *
 * §5가 *"국가 배지 · 날짜 · 제목 · 방향 배지 · 영향 배지"*로 다섯을 정했다. 업종을 여섯 번째로
 * 넣었다가 뺐다 — §5·§8 어디에도 없고, 스펙에 없는 것을 조용히 더하지 않는다(헌법 I).
 * 관련 토픽은 이미 이 종목의 업종으로 걸러져 온 것이라(FR-017) 행마다 반복할 값도 아니다.
 */

export function TopicRow({ topic }: { topic: Topic }) {
  return (
    /*
      `data-saw-id`가 이 행에 있는 이유 (003 FR-007 · `lib/useSawWatch.ts`).

      확인 4항목은 **어느 영역을 만졌나**까지만 안다. 주문 목록에서 "이 기사를 보고 샀다"를
      보여 주려면(004 FR-024) 누른 항목의 정체가 필요하고, 그 정체는 행이 갖고 있다.

      판정은 이 속성이 `data-saw="news"` 안에 있을 때만 센다. 그래서 이 행이 다른 목록
      (토픽 카드·검색 결과)에 서도 그쪽이 뉴스 확인으로 새지 않는다.
    */
    <li data-saw-id={topic.id}>
      <Link
        href={topicHref(topic.id)}
        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg px-2 py-2 transition-colors hover:bg-void-2"
      >
        {/*
         * 국기 이모지를 쓰지 않는다 — 컬러 이모지는 색 폰트라 `currentColor`를 무시하고
         * OS마다 크기가 다르다(AGENTS.md §6). 국가명 글자 + 국가색 tint로 식별한다.
         */}
        <CountryBadge
          code={topic.country.code}
          name={topic.country.name}
          className="shrink-0 sm:order-1"
        />

        <span className="num shrink-0 text-xs text-ink-faint sm:order-1">
          {formatMonthDay(topic.date)}
        </span>

        {/*
         * 방향·영향 — 모바일에서는 첫 줄에 남고(§8), 데스크톱에서는 제목 뒤로 간다.
         * `ml-auto`가 데스크톱에서 오른쪽 끝으로 밀어 준다.
         */}
        <span className="shrink-0 text-xs sm:order-3 sm:ml-auto">
          <span className={directionTextTone(topic.direction)}>
            {directionLabel(topic.direction)}
          </span>
          <span className="text-ink-faint">
            {" · "}
            {impactLabel(topic.impact)}
          </span>
        </span>

        {/* 제목이 1급 — 모바일은 줄을 통째로 쓰고(§8), 데스크톱은 가운데서 폭을 갖는다 */}
        <span className="min-w-0 grow basis-full text-base text-ink sm:order-2 sm:basis-auto">
          {topicTitle(topic)}
        </span>
      </Link>
    </li>
  );
}

/**
 * 제목이 없으면 **대표 키워드 나열로 대체한다.**
 *
 * ⚠️ 계약은 `title: string`(non-null)인데 `schema.sql:136`은 `topic.title`을 NULL 허용으로 두고
 * 주석에 *"NULL = 폴백(대표 키워드 나열은 화면에서 파생)"*이라 적어 놨다(`:144`에
 * `CHECK ((title IS NULL) = (generated_at IS NULL))` — LLM 요약이 아직 안 생성된 토픽이 그렇다).
 * **둘이 어긋나 있고** 002가 이미 정정을 요청했다(`contracts/README.md §2-3` 요청 ⑤).
 *
 * 타입이 `string`이라 TypeScript는 이 분기를 요구하지 않는다. 그래서 **없으면 조용히
 * 빈 제목이 렌더된다** — 계약이 거짓말을 하는 자리라 런타임으로 막는다.
 * 계약이 nullable로 고쳐지면 이 함수가 타입상으로도 필요해진다.
 */
export function topicTitle(topic: {
  /** 계약은 `string`이지만 DB는 NULL을 허용한다 — 아래 ⚠️ 참고. */
  title: string | null;
  /** 없는 자리도 있다 — 주문 목록 펼침(004 FR-024)은 토픽 요약만 받아 키워드가 없다. */
  keywords?: Topic["keywords"];
  date: string;
}): string {
  if (topic.title) return topic.title;
  const terms = (topic.keywords ?? []).map((k) => k.term).filter(Boolean);
  // 키워드도 없으면 날짜만 남는다. 빈 줄보다 낫다.
  return terms.length > 0 ? terms.join(" · ") : `${formatMonthDay(topic.date)} 토픽`;
}
