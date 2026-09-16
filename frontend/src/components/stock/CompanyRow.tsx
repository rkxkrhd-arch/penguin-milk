"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import type { components } from "@/api/schema";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { Badge } from "@/components/ui/Badge";
import { countryFlag, countryLabel, marketCountry } from "@/lib/country";
import { formatMetricValue, formatMultiple, formatSignedPct } from "@/lib/format";
import { krwOfQuote, type FxRate } from "@/lib/fx";
import { useQuote } from "@/lib/quotes/useQuote";
import { pctTone } from "@/lib/tone";

type Card = components["schemas"]["CompanyCard"];

/** §2-4 · 계약 `CompanyCard.volumeRatio` 설명 — `≥2면 강조`. */
const SPIKE_MULTIPLE = 2;

/**
 * 종목 목록의 한 줄 — **이 서비스의 유일한 종목 목록 표현이다** (`ScreenerRail`).
 *
 * ```
 * ┌──────────────────────────────┐
 * │ 엔비디아            🇺🇸 NVDA │
 * │ ₩284,916 $205.83     +2.40% │
 * │ 거래량 3.2× ⚡  토픽 2건      │
 * └──────────────────────────────┘
 * ```
 *
 * ### 카드 그리드를 대신한다 (2026-09-16)
 *
 * 예전에는 `/stocks`가 카드 그리드(`CompanyCard`, 5줄·`p-5`)였고 상세는 다른 화면이었다.
 * 둘을 HTS처럼 한 화면으로 합치면서 **목록은 옆에 서는 열**이 되었고, 그 폭(280px)에 카드를
 * 세울 수 없어 줄로 바뀌었다. 카드가 지고 있던 FR-004·005는 **전부 여기로 옮겨 왔다** —
 * 거래량 배수, 토픽 칩, 정렬 뱃지. 목록 표현이 하나뿐이므로 폭이 달라도 같은 것을 본다.
 *
 * **행마다 표면을 주지 않는다** — `glass`를 행에 얹으면 헌법 II의 카드형 금지에 걸리고 카드
 * 안에 카드를 두는 꼴이 된다(005 FR-027). 표면은 레일 바깥 껍데기 하나뿐이고, 여기는
 * `hover:bg-void-2` 하나로 말한다(`ui/Row`의 `DataRow`·`LinkRow`가 쓰는 값과 같다).
 *
 * ⚠️ 카드의 `hover:scale-[1.02]`를 가져오지 않았다. 그리드에서는 카드 하나가 떠오르는 것으로
 * 보이지만 **세로로 붙은 줄에서는 이웃 줄을 밀어 보이게 한다.**
 *
 * ### 버튼이 아니라 링크다
 *
 * 행을 누르는 것은 **진짜 주소 이동**이다(`/stocks?company=42`). 그래서 선택 상태를
 * `aria-current="page"`로 말하고 `aria-pressed`를 쓰지 않는다 — `Chip`의 주석이
 * *"링크에 `aria-pressed`를 걸면 눌러서 켜고 끄는 것으로 읽힌다"*고 적어 둔 그 갈림길이다.
 * 링크라서 새 탭으로 열기와 주소 복사가 그대로 산다.
 *
 * **왼쪽 막대와 바닥색을 함께 쓴다** — 색 하나로만 말하지 않는다(AGENTS.md §6). 막대는
 * 안 켜졌을 때도 `border-transparent`로 자리를 차지한다. 없으면 선택된 줄만 2px 밀린다.
 */
export function CompanyRow({
  card,
  href,
  selected,
  fx,
}: {
  card: Card;
  href: string;
  selected: boolean;
  /**
   * 선택된 줄이 현재가를 다시 환산할 때 쓰는 환율 — 상세 응답이 함께 실어 준 것이다.
   * 선택되지 않은 줄은 쓰지 않는다.
   */
  fx: FxRate | null | undefined;
}) {
  // 훅은 조건부로 부를 수 없으므로 **컴포넌트를 갈라** 선택된 줄에서만 시세를 구독한다(아래).
  return selected ? (
    <SelectedRow card={card} href={href} fx={fx} />
  ) : (
    <RowBody card={card} href={href} selected={false} />
  );
}

/**
 * 선택된 줄 — **현재가의 소유자는 시세 스토어다**(`AGENTS.md §4`).
 *
 * <h3>왜 이 줄만인가</h3>
 *
 * 목록 값은 스크리너 응답에서, 바로 옆 상세 헤더 값은 `useQuote()`에서 온다. 지금까지는 목록과
 * 상세가 다른 화면이라 안 보이던 불일치가 **같은 뷰포트에 나란히 서게 됐다** — 한 화면에
 * 현재가가 둘이었던 사고(`runbook/troubleshooting.md` MR !336)가 정확히 이 형태다.
 *
 * <b>그렇다고 여덟 줄을 전부 구독시키면 안 된다.</b> 시세 전송은 id마다 `GET /api/quotes/{id}`를
 * 따로 쏘고 5초마다 돈다(`lib/quotes/transport.ts`) — 여덟 줄이면 5초당 여덟 요청이다.
 *
 * <b>선택된 종목은 `PriceHeader`가 이미 구독하고 있다.</b> 스토어가 참조 수를 세므로
 * (`quoteStore.retainQuote`) 여기서 하나 더 부르는 것으로 **요청은 한 건도 늘지 않는다.**
 * 그리고 헤더와 나란히 서서 비교당하는 줄은 이 줄뿐이다.
 *
 * <p>환산을 직접 하지 않고 `krwOfQuote`를 지나는 것은 헌법 III다 — 헤더와 같은 함수를 써야
 * 두 자리의 원화가 원 단위로 어긋나지 않는다.
 */
function SelectedRow({
  card,
  href,
  fx,
}: {
  card: Card;
  href: string;
  fx: FxRate | null | undefined;
}) {
  const live = useQuote(card.company.id);

  /*
   * 스토어가 아직 비어 있으면 스크리너 응답 값을 그대로 쓴다 — 첫 프레임과 쿼리 캐시 적중이
   * 그 자리다(`useQuote`의 `quote` 주석). 그때는 헤더도 같은 처지라 둘이 어긋나지 않는다.
   */
  const quote = live.quote;
  if (quote === undefined) return <RowBody card={card} href={href} selected />;

  return (
    <RowBody
      card={card}
      href={href}
      selected
      priceKrw={krwOfQuote(quote, fx)}
      price={quote.price}
      changePct={quote.changePct}
    />
  );
}

function RowBody({
  card,
  href,
  selected,
  priceKrw = card.priceKrw,
  price = card.price,
  changePct = card.changePct,
}: {
  card: Card;
  href: string;
  selected: boolean;
  priceKrw?: number | null;
  price?: number;
  changePct?: number;
}) {
  const { company, volumeRatio, newsCount, badge } = card;

  return (
    <li>
      <Link
        href={href}
        aria-current={selected ? "page" : undefined}
        className={`block border-l-2 py-2 pl-2.5 pr-2 transition-colors ${
          selected ? "border-neon-blue bg-void-2" : "border-transparent hover:bg-void-2"
        }`}
      >
        <NameRow market={company.market} code={company.code} name={company.name} />

        {/*
          원화 주 · 달러 보조는 자리마다 같은 규칙을 쓴다(FR-026). `inline` variant는 모바일
          주문 바가 쓰는 것과 같다 — 한 줄에 눕히고 보조가 12px이라 좁은 열에 맞는다.
          여기에 맞는 variant를 새로 만들지 않는다(AGENTS.md §10).
        */}
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <DualCurrency
            krw={priceKrw}
            usd={company.currency === "USD" ? price : null}
            variant="inline"
            className="min-w-0"
          />
          {/* 등락률은 헤더와 같은 규칙이다 — 반올림한 값으로 색을 정하고 0%에는 칠하지 않는다 */}
          <span className={`num shrink-0 text-sm font-bold ${pctTone(changePct)}`}>
            {formatSignedPct(changePct)}
          </span>
        </div>

        <ChipRow volumeRatio={volumeRatio} newsCount={newsCount} badge={badge} />
      </Link>
    </li>
  );
}

/**
 * 종목을 부르는 줄 — **이름이 왼쪽, 국기 + 코드가 오른쪽**이다 (2026-09-07 오너 결정).
 *
 * ### 코드와 이름을 맞바꾼 이유
 *
 * 원래는 코드가 왼쪽 1급(`font-bold text-ink`)이고 이름이 오른쪽 보조였다. 2026-09-07에 시장
 * 탭을 걷어 **두 시장을 한 목록에 섞으면서**(`ScreenerFilters`) 훑어 찾는 단위가 코드에서
 * 이름으로 바뀌었다 — `005930`과 `NVDA`가 나란히 서면 어느 쪽이 무슨 회사인지는 이름만 말해
 * 준다. **자리만 바꾸지 않고 강조도 함께 옮긴 것**이 의도다. 왼쪽에 흐린 이름, 오른쪽에 굵은
 * 코드를 두면 눈이 오른쪽으로 끌리면서 읽는 순서가 어긋난다.
 *
 * ### 국기는 이모지 금지 규칙의 예외다 (AGENTS.md §6)
 *
 * `lib/country`의 {@link countryFlag}를 쓴다 — 맵을 새로 만들지 않는다(005에서 네 벌이었다).
 * 시장(`KR`·`US`)을 국가 코드로 옮기는 것은 {@link marketCountry}가 한다.
 *
 * ⚠️ **§6은 국기에 국가명을 병기하라고 요구하는데 여기서는 이름이 눈에 보이지 않는다.**
 * 그 조항의 근거는 §2-3의 **국가 식별색** 대비가 AA 경계라 색이 못 하는 구분을 국기가 맡는
 * 구조였고, 이 줄에는 국가색이 없다. 국기는 여기서 보조가 아니라 **유일한 시각 채널**이다 —
 * 시장을 알려 주는 다른 요소는 통화 기호(`$`)뿐이고 그건 국내 종목에는 없다.
 *
 * 그래서 국가명을 `sr-only`로 남긴다. **스크린리더는 국기 이모지를 읽지 않으므로**
 * (`aria-hidden`을 걸지 않아도 읽히지 않는 플랫폼이 있다) 이름을 텍스트로 두지 않으면
 * 그 사용자에게는 시장 정보가 통째로 사라진다. 읽히는 순서는 `엔비디아 · 미국 · NVDA`다.
 *
 * 국가명을 눈에 보이게 넣지 않은 것은 오너가 **국기만**을 요청했기 때문이고(줄이 세 토막이
 * 되면 이름 쪽이 먼저 잘린다), 조항 자체는 국가색을 전제로 쓰여 있어 이 자리를 덮지 않는다.
 * **`screens.md §10`의 "국기 이모지 ↔ 국가색 배지가 충돌한다" 항목에 이 자리를 세 번째
 * 경우로 올려 두었다** — 조용히 다르게 짜지 않는다(AGENTS.md).
 */
function NameRow({ market, code, name }: { market: string; code: string; name: string }) {
  const country = marketCountry(market);

  return (
    <div className="flex items-baseline justify-between gap-2">
      {/* 이름이 길면 여기서 잘린다 — 코드는 여섯 자 이하라 `shrink-0`으로 지킨다 */}
      <span className="min-w-0 truncate text-sm font-bold text-ink">{name}</span>
      <span className="flex shrink-0 items-baseline gap-1 text-sm text-ink-dim">
        <span aria-hidden>{countryFlag(country)}</span>
        <span className="sr-only">{countryLabel(country)}</span>
        <span className="num">{code}</span>
      </span>
    </div>
  );
}

/**
 * 거래량 배수 · 토픽 칩 · 정렬 뱃지 (FR-004 · FR-005).
 *
 * - **배수 2배 이상은 강조**(§2-4 급증 색) — 차트 급증 막대와 같은 `neon-blue`다.
 *
 *   ⚠️ **차트와 판정 주체가 다르다.** `Bar`에는 서버가 계산한 `spike`가 오지만(FR-011)
 *   `CompanyCard`에는 그 필드가 없고, 계약이 설명에 *"≥2면 강조"*로 **임계값을 화면 쪽에**
 *   적어 뒀다. 그래서 여기서만 비교한다. 두 화면의 기준이 같은 2배로 유지되는 것은
 *   서버 `VolumeRatio.SPIKE_MULTIPLE`이 그 값이기 때문이고, **연결해 두는 장치는 없다** —
 *   계약에 `spike`를 추가하는 정정을 요청했다(`contracts/README.md §2-6` 요청 ⑭).
 *
 *   ⚠️ **표기는 버림이다**(`formatMultiple`). `toFixed(1)`로 반올림하면 `1.9987`이 `2.0×`로
 *   쓰이면서 강조는 안 붙어, 같은 화면에 `2.0×` 강조된 줄과 안 된 줄이 나란히 선다
 *   (코드리뷰 2026-09-02). 판정을 반올림값으로 바꾸면 차트와 갈리므로 표기를 낮췄다.
 * - **토픽 0건이면 칩을 숨긴다**(FR-004). `토픽 0건`은 정보가 아니라 잡음이다.
 * - 배수가 `null`(거래일 21일 미만)이면 배수 칩만 없다 — `0×`로 때우지 않는다(FR-023).
 *
 * ### 셋 다 없으면 줄 자체가 없다 — 카드와 달라진 점이다
 *
 * 카드에서는 비어도 `h-4`로 줄을 남겼다. **그리드에서 카드 높이를 맞추려던 것**이고, 세로
 * 목록에는 그 이유가 없다. 줄마다 높이가 달라도 목록은 어긋나 보이지 않는다.
 *
 * ### 정렬 뱃지 (FR-005)
 *
 * `이익 대비 싼 순`·`잘 크고 있는 순`에서만 `badge`가 오고, **업종 평균을 병기한다**
 * (절대값 단독 금지 — 헌법 II). 평균이 없으면 그 사실을 말한다 — 그 값이 지금 정렬 기준이라
 * 감추면 왜 이 순서인지가 사라진다.
 */
function ChipRow({
  volumeRatio,
  newsCount,
  badge,
}: {
  volumeRatio: number | null;
  newsCount: number;
  badge: Card["badge"];
}) {
  const spike = volumeRatio !== null && volumeRatio >= SPIKE_MULTIPLE;
  if (volumeRatio === null && newsCount === 0 && badge === null) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {volumeRatio !== null && (
        <span
          className={`num inline-flex items-center gap-1 ${
            spike ? "font-bold text-neon-blue" : "text-ink-faint"
          }`}
        >
          거래량 {formatMultiple(volumeRatio)}
          {/* 색만으로 강조하지 않는다 — 아이콘을 함께 붙인다(AGENTS.md §6) */}
          {spike && <Zap aria-hidden className="size-3.5 fill-current" />}
          {spike && <span className="sr-only">평소보다 많이 거래됨</span>}
        </span>
      )}
      {newsCount > 0 && (
        <Badge shape="rounded" className="num">
          토픽 {newsCount}건
        </Badge>
      )}
      {badge && <SortBadge badge={badge} />}
    </div>
  );
}

function SortBadge({ badge }: { badge: NonNullable<Card["badge"]> }) {
  const label = badge.metric === "per" ? "PER" : "매출 YoY";
  const isRatio = badge.metric === "revenue_yoy";

  return (
    <span>
      <span className="text-ink-faint">{label} </span>
      {badge.value === null ? (
        <span className="text-ink-dim">공시 자료 없음</span>
      ) : (
        <span className="num font-bold text-ink">{formatMetric(badge.value, isRatio)}</span>
      )}
      {badge.industryAvg !== null && (
        <span className="num text-ink-faint">
          {" · 업종 "}
          {formatMetric(badge.industryAvg, isRatio)}
        </span>
      )}
    </span>
  );
}

/**
 * PER은 배수(`17.4`), 매출 YoY는 비율(`+22%`)이다 — 서버가 `revenue_yoy`를 0~1 소수로 준다
 * (`financial_snapshot.revenue_yoy NUMERIC(10,6)`).
 *
 * 비율에 부호를 붙이는 이유: 매출이 줄어든 것과 늘어난 것을 구분해야 하고,
 * 색으로 말하지 않는다(뱃지는 정렬 기준 표시라 의미색을 쓰지 않는다).
 */
function formatMetric(value: number, isRatio: boolean): string {
  if (!isRatio) return formatMetricValue(value);
  return formatSignedPct(value * 100, 0);
}
