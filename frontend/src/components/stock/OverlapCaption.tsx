import Link from "next/link";
import { Star } from "lucide-react";
import type { components } from "@/api/schema";
import { formatMonthDay, formatMultiple, formatSignedPct } from "@/lib/format";
import { Skeleton } from "@/components/ui/Skeleton";
import { topicHref } from "@/lib/routes";

type Caption = components["schemas"]["Caption"];

/**
 * 겹침 캡션 — **1차 데모 무기** (T036 · 002 FR-016 · SC-005 · `screens.md S5`).
 *
 * ```
 * ★ 8/24  유가 반등 · 거래량 4.5× · 주가 +1.5%
 * ```
 *
 * 토픽 발생일과 거래량 급증일이 같은 날일 때 한 줄이 뜬다. 이 서비스가 하려는 말 — *"뉴스가
 * 시장에 이렇게 나타난다"* — 을 한 줄로 증명하는 자리라 **눈에 띄어야 한다**(accent 색).
 *
 * ### 판정을 화면이 하지 않는다
 *
 * 겹침 여부·어느 토픽인지·배수·등락률을 서버가 계산해 `caption`으로 내려준다
 * (`OverlapCaption.java`, 002 T031 — 겹침 0건이면 `null`, 여러 건이면 최근 1건,
 * 같은 날이면 `direct` 우선, 그래도 같으면 id 큰 것).
 *
 * 화면에서 토픽 날짜와 `spike` 봉을 다시 맞춰 보면 **그 우선순위 규칙을 두 벌로 만들게 되고**,
 * 캡션이 가리키는 날과 차트가 강조하는 막대가 어긋날 수 있다(SC-005). 여기서는 표기만 한다.
 *
 * ### 겹침이 없으면 줄째 없다
 *
 * `caption === null`이면 아무것도 그리지 않는다(FR-016: *"겹침이 없으면 캡션이 없다"*).
 * `겹침 없음` 같은 문구를 두지 않는다 — 그건 §7에 없는 말이고, 없는 것을 굳이 말하면
 * 있는 종목의 캡션이 덜 특별해진다.
 *
 * ### 조회 중에는 자리를 잡아 둔다
 *
 * 도착 전에 아무것도 안 그리면 **캡션이 있는 종목에서 아래 뉴스·지표 행이 밀린다.**
 * `isPending` 동안 같은 높이의 스켈레톤을 둔다 — 차트 스켈레톤이 범례 자리까지 잡아 두는 것과
 * 같은 이유다(FR-028 · `screens.md §7`).
 *
 * 도착해서 `null`이면 그때 줄이 사라진다. 48종목 중 겹침이 있는 건 소수라 **없을 때 빈 띠를
 * 남기지 않는 쪽**이 맞다 — 늘 비워 두면 대부분의 종목에 이유 없는 36px 여백이 생긴다.
 */
export function OverlapCaption({
  caption,
  isPending = false,
}: {
  caption: Caption | null | undefined;
  isPending?: boolean;
}) {
  if (isPending) {
    return (
      <div className="mt-3">
        <span className="sr-only">불러오는 중</span>
        <Skeleton className="h-5 w-80" />
      </div>
    );
  }

  if (!caption) return null;

  return (
    <Link
      href={topicHref(caption.topicId)}
      className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2 py-1 text-sm text-neon-blue transition-colors hover:bg-void-2"
    >
      {/*
       * ★ 는 이모지가 아니라 lucide다(AGENTS.md §6) — 컬러 이모지는 `currentColor`를 무시해
       * accent 색이 안 물들고 OS마다 크기가 다르다.
       */}
      <Star aria-hidden className="size-4 shrink-0 fill-current" />

      <span className="num shrink-0">{formatMonthDay(caption.date)}</span>

      {/* 제목이 이 줄의 주어다 */}
      <span className="min-w-0 font-bold">{captionTitle(caption)}</span>

      {/*
       * 배수는 소수 1자리 — `screens.md S5`가 `거래량 3.2×`로 못박았다.
       * 서버는 `4.527836885637298`처럼 내려주므로 자르는 것은 화면의 일이다.
       */}
      <span className="num shrink-0">거래량 {formatMultiple(caption.volumeRatio)}</span>

      {/*
       * 주가는 부호를 붙인다. 여기서 **의미색을 따로 칠하지 않는다** — 줄 전체가 이미 accent
       * 색이고, 그 안에서 초록·분홍을 섞으면 무엇이 강조인지가 흐려진다. 부호가 방향을 말한다
       * (AGENTS.md §6 — 색이 아니라 부호).
       *
       * 소수 1자리로 자르는데, **부호도 자른 값으로 정한다**(`formatSignedPct`) —
       * 원본으로 하면 `-0.04`가 `-0.0%`로 쓰인다. `PriceHeader` 등락률과 같은 함수다.
       */}
      <span className="num shrink-0">주가 {formatSignedPct(caption.changePct, 1)}</span>
    </Link>
  );
}

/**
 * 제목이 없으면 날짜로 대체한다.
 *
 * `TopicRow`와 같은 이유다 — 계약은 `Caption.title: string`(non-null)인데 `schema.sql:136`이
 * `topic.title`을 NULL 허용으로 두고, `CompanyTopicService`가 그 값을 그대로 `Caption`에 담는다.
 * LLM 요약이 아직 생성되지 않은 토픽이 그렇다(`:144` `CHECK ((title IS NULL) = (generated_at IS NULL))`).
 *
 * 막지 않으면 **데모 대표 한 줄이 `★ 8/24  · 거래량 4.5× · 주가 +1.5%`로 주어 없이 나간다.**
 *
 * ⚠️ `TopicRow`는 키워드 나열로 대체하지만 **`Caption`에는 `keywords`가 없다** — 계약이 그 다섯
 * 필드만 준다. 그래서 날짜까지만 쓴다. 계약 정정 요청 ⑤에 `Caption.title`도 함께 들어 있다.
 */
function captionTitle(caption: Caption): string {
  return caption.title || `${formatMonthDay(caption.date)} 토픽`;
}
