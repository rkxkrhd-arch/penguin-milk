import Link from "next/link";
import type { components } from "@/api/schema";
import { formatMonthDay } from "@/lib/format";
import { lookup } from "@/lib/lookup";
import { topicHref } from "./topicLink";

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

/**
 * 국가 배지 tint — §2-8 라이트 규칙이 **10%**다(다크는 18%).
 * 클래스를 문자열로 조립하지 않는다 — Tailwind가 빌드 때 못 본다.
 */
const COUNTRY_BADGE: Record<string, string> = {
  kr: "bg-country-kr/10 text-country-kr",
  us: "bg-country-us/10 text-country-us",
  cn: "bg-country-cn/10 text-country-cn",
  jp: "bg-country-jp/10 text-country-jp",
  de: "bg-country-de/10 text-country-de",
};

/**
 * 방향 — **의미색이다**(§2-2). 국가색과 다른 축이라 섞지 않는다:
 * 미국 토픽이 호재면 국가 배지는 orange, 방향 배지는 emerald다.
 *
 * `mixed`(혼조)에 의미색을 쓰지 않는다 — 오른 것도 내린 것도 아니다(AGENTS.md §1).
 */
const DIRECTION_LABEL: Record<string, string> = { up: "호재", down: "악재", mixed: "혼조" };
const DIRECTION_TONE: Record<string, string> = {
  up: "text-neon-emerald",
  down: "text-neon-pink",
  mixed: "text-ink-dim",
};

const IMPACT_LABEL: Record<string, string> = { direct: "직접", indirect: "간접" };

export function TopicRow({ topic }: { topic: Topic }) {
  return (
    <li>
      <Link
        href={topicHref(topic.id)}
        className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg px-2 py-2 transition-colors hover:bg-void-2"
      >
        {/*
         * 국기 이모지를 쓰지 않는다 — 컬러 이모지는 색 폰트라 `currentColor`를 무시하고
         * OS마다 크기가 다르다(AGENTS.md §6). 국가명 글자 + 국가색 tint로 식별한다.
         */}
        <span
          className={`shrink-0 rounded-md px-2 py-0.5 text-xs sm:order-1 ${lookup(
            COUNTRY_BADGE,
            topic.country.code,
            "bg-void-2 text-ink-dim",
          )}`}
        >
          {topic.country.name}
        </span>

        <span className="num shrink-0 text-xs text-ink-faint sm:order-1">
          {formatMonthDay(topic.date)}
        </span>

        {/*
         * 방향·영향 — 모바일에서는 첫 줄에 남고(§8), 데스크톱에서는 제목 뒤로 간다.
         * `ml-auto`가 데스크톱에서 오른쪽 끝으로 밀어 준다.
         */}
        <span className="shrink-0 text-xs sm:order-3 sm:ml-auto">
          <span className={lookup(DIRECTION_TONE, topic.direction, "text-ink-dim")}>
            {lookup(DIRECTION_LABEL, topic.direction, topic.direction)}
          </span>
          <span className="text-ink-faint">
            {" · "}
            {lookup(IMPACT_LABEL, topic.impact, topic.impact)}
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
export function topicTitle(topic: Pick<Topic, "title" | "keywords" | "date">): string {
  if (topic.title) return topic.title;
  const terms = topic.keywords.map((k) => k.term).filter(Boolean);
  // 키워드도 없으면 날짜만 남는다. 빈 줄보다 낫다.
  return terms.length > 0 ? terms.join(" · ") : `${formatMonthDay(topic.date)} 토픽`;
}
