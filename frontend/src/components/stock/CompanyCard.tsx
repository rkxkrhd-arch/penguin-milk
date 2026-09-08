import Link from "next/link";
import { Zap } from "lucide-react";
import type { components } from "@/api/schema";
import { formatMetricValue, formatMultiple, formatSignedPct } from "@/lib/format";
import { DualCurrency } from "@/components/shell/DualCurrency";
import { Badge } from "@/components/ui/Badge";
import { Surface } from "@/components/ui/Surface";
import { countryFlag, countryLabel, marketCountry } from "@/lib/country";
import { companyHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";


type Card = components["schemas"]["CompanyCard"];

/** §2-4 · 계약 `CompanyCard.volumeRatio` 설명 — `≥2면 강조`. */
const SPIKE_MULTIPLE = 2;

/**
 * 종목 카드 — S6 스크리너 (T045 · 002 FR-004·FR-005·FR-006 · `screens.md S6`).
 *
 * ```
 * ┌────────────────────────┐
 * │ 엔비디아     🇺🇸 NVDA   │
 * │ ₩284,916  $205.83      │  ← 원화 주 · 달러 보조(미국만)를 한 줄에
 * │ +2.40%          ▲      │
 * │ 거래량 3.2× ⚡  뉴스 2건 │
 * └────────────────────────┘
 * ```
 *
 * ### 카드에 재무 지표를 넣지 않는다 (FR-004 · SC-003)
 *
 * 3급 정보는 상세 화면에만 둔다(헌법 II). 계약 `CompanyCard`에 `per` 같은 필드가 **아예 없는
 * 것이 그 규칙의 형태**다 — 서버가 안 주므로 여기서 그릴 수도 없다.
 *
 * 예외는 **정렬 뱃지** 하나다(FR-005). `이익 대비 싼 순`·`잘 크고 있는 순`에서만 `badge`가
 * 오고, **업종 평균을 병기**한다(절대값 단독 금지 — 헌법 II).
 *
 * ### 통화 규칙은 상세와 같은 컴포넌트를 쓴다
 *
 * FR-026이 *"통화 표시는 단일 규칙을 모든 위치에서"*를 요구한다. `DualCurrency`(T023)를
 * `size="card"`로 재사용한다 — 카드가 제 나름으로 조립하면 같은 종목의 달러가 목록과 상세에서
 * 다른 자리·다른 크기로 나온다.
 *
 * ### 카드에서는 병기가 한 줄이다 (2026-09-07 오너 결정)
 *
 * 달러 줄은 미국 종목에만 붙는데, 시장 탭을 걷은 뒤로 이 그리드에는 두 시장이 **섞여** 있다.
 * 병기를 두 줄로 쌓으면 미국 카드만 한 줄 길어져 같은 행의 국내 카드 아래가 비고, 카드
 * 테두리가 행마다 어긋난다. 그래서 `card` variant가 원화·달러를 한 줄에 눕힌다 —
 * **이 카드가 높이를 맞추려고 무언가를 더 얹지 않는다는 뜻이다.** 규칙은 그쪽 한 곳에 있다
 * (`DualCurrency` §카드만 한 줄인 이유). 여기서 `min-h-*`나 빈 줄로 메우면 같은 문제를 두
 * 군데에서 다르게 풀게 된다 — `ChipRow`의 `h-4`와 같은 계열의 판단이다.
 */
export function CompanyCard({ card }: { card: Card }) {
  const { company, price, priceKrw, changePct, volumeRatio, newsCount, badge } = card;

  return (
    <li>
      {/*
        호버 `border-neon-blue` + `scale-[1.02]` — `screens.md S6`.
        `glass`는 4단 그림자 램프를 이미 품고 있어 `shadow-*`를 더 얹지 않는다(§2-8).
      */}
      <Surface
        as={Link}
        pad="md"
        href={companyHref(company.id)}
        className="block transition-transform hover:scale-[1.02] hover:border-neon-blue"
      >
        <NameRow market={company.market} code={company.code} name={company.name} />

        <div className="mt-3">
          <DualCurrency
            krw={priceKrw}
            usd={company.currency === "USD" ? price : null}
            variant="card"
          />
        </div>

        <ChangePct changePct={changePct} />

        {/* 칩 줄 — 거래량 배수 · 뉴스 건수. 둘 다 없어도 높이는 남는다 */}
        <ChipRow volumeRatio={volumeRatio} newsCount={newsCount} />

        {badge && <SortBadge badge={badge} />}
      </Surface>
    </li>
  );
}

/**
 * 첫 줄 — **이름이 왼쪽, 국기 + 코드가 오른쪽**이다 (2026-09-07 오너 결정).
 *
 * ### 코드와 이름을 맞바꾼 이유
 *
 * 원래는 코드가 왼쪽 1급(`font-bold text-ink`)이고 이름이 오른쪽 보조였다. 같은 날 시장 탭을
 * 걷어 **두 시장을 한 목록에 섞으면서**(`ScreenerFilters`) 카드를 훑어 찾는 단위가 코드에서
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
 * 구조였고, 이 카드에는 국가색이 없다. 국기는 여기서 보조가 아니라 **유일한 시각 채널**이다 —
 * 시장을 알려 주는 다른 요소는 통화 기호(`$`)뿐이고 그건 국내 종목에는 없다.
 *
 * 그래서 국가명을 `sr-only`로 남긴다. **스크린리더는 국기 이모지를 읽지 않으므로**
 * (`aria-hidden`을 걸지 않아도 읽히지 않는 플랫폼이 있다) 이름을 텍스트로 두지 않으면
 * 그 사용자에게는 시장 정보가 통째로 사라진다. 읽히는 순서는 `엔비디아 · 미국 · NVDA`다.
 *
 * 국가명을 눈에 보이게 넣지 않은 것은 오너가 **국기만**을 요청했기 때문이고(첫 줄이 세
 * 토막이 되면 이름 쪽이 먼저 잘린다), 조항 자체는 국가색을 전제로 쓰여 있어 이 자리를 덮지
 * 않는다. **`screens.md §10`의 "국기 이모지 ↔ 국가색 배지가 충돌한다" 항목에 이 자리를 세
 * 번째 경우로 올려 두었다** — 조용히 다르게 짜지 않는다(AGENTS.md).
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
 * FR-004 — 등락률. 상세 헤더(`PriceHeader`)와 **같은 규칙**이다:
 * 반올림한 값으로 색·부호를 정하고, 0%에는 의미색을 칠하지 않는다.
 *
 * 포맷은 `lib/format`의 `formatSignedPct`를 지난다 — 화면마다 자릿수가 달라지지 않게.
 */
function ChangePct({ changePct }: { changePct: number }) {
  return (
    <p className={`num mt-2 text-sm font-bold ${pctTone(changePct)}`}>
      {formatSignedPct(changePct)}
    </p>
  );
}

/**
 * 거래량 배수 + 뉴스 칩.
 *
 * - **배수 2배 이상은 강조**(FR-004 · §2-4 급증 색) — 차트 급증 막대와 같은 `neon-blue`다.
 *
 *   ⚠️ **차트와 판정 주체가 다르다.** `Bar`에는 서버가 계산한 `spike`가 오지만(FR-011)
 *   `CompanyCard`에는 그 필드가 없고, 계약이 설명에 *"≥2면 강조"*로 **임계값을 화면 쪽에**
 *   적어 뒀다. 그래서 여기서만 비교한다. 두 화면의 기준이 같은 2배로 유지되는 것은
 *   서버 `VolumeRatio.SPIKE_MULTIPLE`이 그 값이기 때문이고, **연결해 두는 장치는 없다** —
 *   계약에 `spike`를 추가하는 정정을 요청했다(`contracts/README.md §2-6` 요청 ⑭).
 *
 *   ⚠️ **표기는 버림이다**(`formatMultiple`). `toFixed(1)`로 반올림하면 `1.9987`이 `2.0×`로
 *   쓰이면서 강조는 안 붙어, 같은 화면에 `2.0×` 강조된 카드와 안 된 카드가 나란히 선다
 *   (코드리뷰 2026-09-02). 판정을 반올림값으로 바꾸면 차트와 갈리므로 표기를 낮췄다.
 * - **뉴스 0건이면 칩을 숨긴다**(FR-004). `뉴스 0건`은 정보가 아니라 잡음이다.
 * - 배수가 `null`(거래일 21일 미만)이면 배수 칩만 없다 — `0×`로 때우지 않는다(FR-023).
 * - **둘 다 없어도 줄은 남는다** — 없애면 그 카드만 짧아져 그리드가 들쭉날쭉해진다
 *   (코드리뷰 2026-09-02. `badge()`가 값 없어도 뱃지를 만드는 것과 같은 판단이다).
 */
function ChipRow({ volumeRatio, newsCount }: { volumeRatio: number | null; newsCount: number }) {
  const spike = volumeRatio !== null && volumeRatio >= SPIKE_MULTIPLE;

  return (
    // 둘 다 없어도 줄을 없애지 않는다 — 그 카드만 짧아져 그리드가 들쭉날쭉해진다.
    // `badge()`가 값 없어도 뱃지를 만드는 것과 같은 이유다(ScreenerService).
    <div className="mt-2 flex h-4 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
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
          뉴스 {newsCount}건
        </Badge>
      )}
    </div>
  );
}

/**
 * 정렬 뱃지 (FR-005) — **값 하나 + 업종 평균 병기.**
 *
 * 헌법 II가 절대값 단독을 금지한다: `PER 8.0`만 보여주면 사용자가 높은지 낮은지 알 수 없다.
 * 업종 평균이 없으면(`industryAvg === null`) 그 사실을 말한다 — 상세 화면의 참고 지표는
 * 평균이 없으면 지표를 **숨기지만**(FR-023a), 카드는 숨길 수 없다. 그 값이 지금 정렬 기준이라
 * 감추면 왜 이 순서인지가 사라진다.
 *
 * `value === null`이면 `공시 자료 없음`이다(계약 설명 · FR-023 — 0이나 `-`로 표시하지 않는다).
 */
function SortBadge({ badge }: { badge: NonNullable<Card["badge"]> }) {
  const label = badge.metric === "per" ? "PER" : "매출 YoY";
  const isRatio = badge.metric === "revenue_yoy";

  return (
    <div className="mt-3 border-t border-glass-border pt-2 text-xs">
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
    </div>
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
