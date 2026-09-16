"use client";

import { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { components } from "@/api/schema";
import { useCompanyMetrics } from "@/lib/stocks";
import { useSawReport } from "@/features/trade/SawScope";
import { AreaState } from "@/components/shell/AreaState";
import { MetricTooltip, useEscapeToClose } from "./MetricTooltip";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatMetricValue } from "@/lib/format";

type Metric = components["schemas"]["Metric"];

/**
 * 참고 지표 스트립 — **3급 정보** (T054·T055 · 002 FR-018~023a · `screens.md S5`).
 *
 * ```
 * ┌─ 참고 지표 ▾ ─────────────────────┐
 * │ PER 18.4ⓘ   PBR 4.2ⓘ   매출 +22%ⓘ │
 * │ 업종 22.1    업종 3.8    업종 +9%   │
 * │ 영익 +31%ⓘ  영익률 28%ⓘ 부채 41%ⓘ │
 * │ 업종 +12%    업종 19%    업종 58%   │
 * │ 현금흐름 +ⓘ                        │
 * │ 업종 4/5 +                         │
 * └────────────────────────────────────┘
 * ```
 *
 * ### 카드형 레이아웃 금지 (헌법 II · FR-018)
 *
 * **컨테이너는 하나다.** 지표 사이에 테두리·개별 배경을 두지 않는다 — 그러면 7개가 각자
 * 카드가 되어 1급 정보와 같은 무게로 읽힌다. 배경은 `void-2` 솔리드 하나(§2-6).
 *
 * ### 일곱 자리는 언제나 남는다 — 없는 값은 `—`다 (FR-023·023a)
 *
 * ⚠️ **2026-09-07 전에는 `industryAvg === null`인 지표를 아예 렌더하지 않았다.** 그래서
 * 재무 수집 전 업종에서는 일곱 개가 전부 사라져 **제목만 남은 빈 상자**가 됐다. 지표가
 * 무엇인지도, ⓘ 툴팁의 설명도 볼 방법이 없었다 — 헌법 II가 지키려던 것은 *"기준 없는 숫자를
 * 보여주지 마라"*이지 *"지표의 존재를 감춰라"*가 아니다.
 *
 * 이제 **일곱 개를 항상 그린다.** 값 자리는 두 경우에 `—`가 된다.
 *
 * | 경우 | 값 자리 | 아래 줄 | 왜 |
 * | --- | --- | --- | --- |
 * | `value === null` | `—` | `업종 22.1` | 그 종목의 공시 자료가 없다 |
 * | `industryAvg === null` | `—` | `업종 비교 불가` | **값이 있어도 숨긴다** — 헌법 II *"3급 숫자는 업종 평균 없이 표시하지 않는다"* |
 *
 * 둘째 줄이 핵심이다. 자리와 라벨과 ⓘ는 남기되 **숫자만** 내리므로 헌법 II를 지키면서 설명은
 * 읽을 수 있다. `—`는 숫자가 아니라 *"여기 값이 없다"*는 표시라 그 금지에 걸리지 않는다.
 *
 * 두 경우의 `—`는 같아 보이지만 **아래 줄이 다르다** — 공시가 없는 것과 비교할 상대가 없는
 * 것은 사용자에게 다른 말이고, `screens.md §7`이 후자의 문구를 `업종 비교 불가`로 정해 뒀다.
 *
 * `—`(em dash)는 이 서비스가 이미 쓰는 없음 표시다 — 랭킹 수익률·포트폴리오 확인율·국가
 * 뉴스 건수·주문 패널 가용현금이 전부 이 글자다. 스트립만 `공시 자료 없음` 일곱 글자를
 * 쓰고 있었고, 3열 × 380px에서 그 문구는 두 줄로 접혀 옆 칸과 어긋났다.
 *
 * ### 값 크기 — 실측 현재가의 **1/2.6**이다
 *
 * `text-sm`(§2-6). ⚠️ 여기 원래 *"현재가 `text-4xl`의 약 1/4"*이라고 적혀 있었는데
 * **틀렸다** — `text-4xl`은 36px, `text-sm`은 14px이라 **1/2.6**이다(T060 실측, 2026-09-02).
 *
 * `FR-024`도 괄호 안에 `1/4`을 적어 두었다. 1/4이면 **9px**이고 가독 최소선 아래다 —
 * 헌법 II는 *"작게 두되 감추지 않는다"*이고 **못 읽는 크기는 감춘 것**이다. 크기를 줄이는
 * 대신 FR-024의 숫자를 고치자고 요청 ㉒-D로 올렸다. 결론이 나기 전까지 `text-sm`을 유지한다.
 *
 * 위계 자체는 성립한다 — 1급 36px vs 3급 14px.
 */
export function MetricStrip({ companyId }: { companyId: number }) {
  const { data, isPending, error, refetch } = useCompanyMetrics(companyId);

  /*
   * FR-018 — **데스크톱 펼침 · 모바일 접힘.**
   *
   * CSS만으로는 안 된다: 상태가 하나인데 브레이크포인트마다 기본이 다르다.
   * `useState(true)`로 두고 `xl:` 이상에서는 접힘 상태를 무시하는 방식이 하이드레이션에
   * 안전하다 — 서버는 화면 폭을 모르므로 `window.matchMedia`로 초기값을 정하면 첫 렌더가
   * 어긋난다(AGENTS.md §8).
   *
   * 그래서 `collapsed`는 **좁은 화면에서만 의미가 있다**: `xl:` 이상에서는 본문에
   * `xl:block`을 걸어 항상 보이고, 토글 버튼은 `xl:hidden`으로 감춘다.
   *
   * ⚠️ **여기서 말하는 "데스크톱"이 셸의 데스크톱보다 좁다.** `StockDetailShell`은
   * `lg:`(1024)에서 2열 + 주문 패널로 가는데 이 파일과 `StockDetailBody`는 `xl:`(1280)을
   * 쓴다. **1024~1279px에서는 주문 패널이 있는 데스크톱 배치인데 지표만 접혀 있다** —
   * FR-018의 *"기본은 데스크톱 펼침"*과 어긋난다(코드리뷰 2026-09-02).
   *
   * 고치지 않고 요청 ㉔로 올렸다. `lg:`로 내리면 1024px에서 본문 열이 ~640px이라
   * 380px 스트립 옆에 뉴스가 **~244px**밖에 안 남고, 접힘만 풀면 그 구간 3급 면적이
   * 모바일 펼침(16.1%)과 같은 문제가 된다. `screens.md §8`이 1440·390만 정하고
   * **데스크톱 경계를 정하지 않아** 002가 혼자 고를 일이 아니다.
   */
  const [collapsed, setCollapsed] = useState(true);

  /*
   * 툴팁 열림 상태를 **여기가 갖는다** — 하나만 열린다(코드리뷰 2026-09-02).
   * 툴팁마다 자기 상태를 들고 있으면 여러 패널이 겹친 채 남는다.
   */
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const unpin = useCallback(() => setPinned(null), []);
  useEscapeToClose(pinned !== null, unpin);

  /*
   * **확인 4항목 중 재무는 이 컴포넌트가 알린다** (003 FR-007 · S15P21E103-177).
   *
   * 나머지 셋은 `data-saw` 영역을 만지는 것으로 판정되는데, 재무의 기준만
   * *"참고 지표 툴팁 1개 이상 열람"*이다. 이 카드에 `data-saw`를 붙이면 지표 위를 지나가는
   * 것만으로 켜져 스펙보다 느슨해진다. 열림 상태는 여기가 갖고 있으므로 여기서 알린다.
   *
   * 종목 상세 밖에 이 카드가 서면 `null`이 온다 — 그때는 알릴 곳이 없는 것이 맞다.
   */
  const report = useSawReport();
  const sawFin = useCallback(() => report?.("fin"), [report]);

  /*
   * 필터가 없다 — 일곱 개를 그대로 그린다. 예전에는 `industryAvg === null`을 걸러 냈고,
   * 그것이 "빈 상자" 문제의 원인이었다(위 docblock).
   */
  const items = data?.items ?? [];

  return (
    <section
      data-tour="metrics"
      aria-label="참고 지표"
      /*
        **폭은 열을 따르고, 펼침 여부는 화면을 따른다** (2026-09-16).

        380px 고정은 뉴스 옆에 나란히 설 때만 뜻이 있다. 그 판정이 뷰포트(`xl:`)에 걸려 있으면
        종목 레일이 선 1440에서 열이 681px인데도 380으로 굳어, 세로로 쌓인 칸 안에서 오른쪽
        301px이 빈다. 그래서 폭만 컨테이너 기준(`@3xl`)으로 옮겼다 — `StockDetailBody`의 행이
        가르는 조건과 같은 값이어야 나란히 설 때만 고정 폭이 걸린다.

        ⚠️ **두 단계인 것은 뉴스보다 넓어지지 않게 하려는 것이다.** 열이 681px일 때 380을
        그대로 쓰면 뉴스가 285로 밀려 **3급이 1급보다 넓어진다**(FR-015 위반). 280으로 줄이면
        뉴스가 385를 받는다. FR-018의 `380px 고정`에서 벗어나는 구간이라 스펙 정정에 올렸다.

        접힘(`xl:`)은 그대로 둔다. FR-018이 *"기본은 데스크톱 펼침 · 모바일 접힘"*으로 정한
        것은 **화면이 데스크톱인가**이지 열이 넓은가가 아니다.
      */
      className="rounded-xl bg-void-2 px-4 py-3 @2xl:w-[280px] @2xl:shrink-0 @3xl:w-[380px]"
    >
      {/* 접힘 토글 — 좁은 화면에서만. 데스크톱은 늘 펼침이라 버튼이 거짓이 된다 */}
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center gap-1 text-xs text-ink-faint xl:hidden"
      >
        참고 지표
        <ChevronRight
          aria-hidden
          className={`size-3.5 transition-transform ${collapsed ? "" : "rotate-90"}`}
        />
      </button>

      {/* 데스크톱 제목 — 토글이 아니다 */}
      <p className="hidden text-xs text-ink-faint xl:block">참고 지표</p>

      <div className={collapsed ? "hidden xl:block" : "block"}>
        <AreaState
          isPending={isPending}
          error={error}
          hasData={data !== undefined}
          onRetry={() => refetch()}
          skeleton={<StripSkeleton />}
          /*
           * ⚠️ `empty`를 주지 않는다. 계약이 **항상 일곱 개**를 약속하므로(`MetricService` —
           * *"값이 없어도, 업종 평균이 없어도 항목은 온다"*) 도착한 뒤 빈 목록이 되는 경우가
           * 없다. 예전에는 화면이 걸러 내서 빈 목록이 생겼고 그때도 `screens.md §7`에 문구가
           * 없어 빈 컨테이너로 뒀는데, 이제 걸러 내지 않으므로 그 상태 자체가 사라졌다.
           */
        >
          {/* FR-018 — 7개를 줄바꿈으로 **3열**. 데스크톱 380px·모바일 326px 모두 3열 */}
          <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3">
            {items.map((metric) => (
              <MetricCell
                key={metric.metric}
                metric={metric}
                open={pinned === metric.metric || hovered === metric.metric}
                onHoverChange={(on) => {
                  if (on) sawFin();
                  setHovered(on ? metric.metric : null);
                }}
                onToggle={() => {
                  sawFin();
                  setPinned((cur) => (cur === metric.metric ? null : metric.metric));
                }}
              />
            ))}
          </dl>
        </AreaState>
      </div>
    </section>
  );
}

/**
 * 값이 없는 자리에 쓰는 글자 — **숫자가 아니다.**
 *
 * `−`(U+2212, `ocf_sign`의 음수 부호)와 다른 글자다. 좁은 열에서 둘이 나란히 서면 헷갈리므로
 * 길이가 확연히 다른 em dash를 쓴다. 서비스의 다른 없음 표시와도 같은 글자다.
 */
const NO_VALUE = "—";

/** 업종에 비교할 상대가 없을 때 값 아래에 쓰는 말 — `screens.md §7`이 정한 문구다. */
const NO_INDUSTRY = "업종 비교 불가";

/** 지표 라벨 — `screens.md S5`의 좁은 열에 맞춘 약어다(`영익` · `영익률` · `현금흐름`). */
const LABEL: Record<string, string> = {
  per: "PER",
  pbr: "PBR",
  revenue_yoy: "매출",
  op_yoy: "영익",
  op_margin: "영익률",
  debt_ratio: "부채",
  ocf_sign: "현금흐름",
};

/**
 * 지표 한 칸 — 값 + ⓘ, 그 아래 업종 평균.
 *
 * `<dl>`의 `<dt>`/`<dd>`로 둔다 — 값과 그 기준이 한 쌍이라는 것이 마크업에 남는다.
 * `<div>` 두 개로 두면 스크린리더에서 일곱 쌍이 열네 개의 독립된 텍스트가 된다.
 */
function MetricCell({
  metric,
  open,
  onHoverChange,
  onToggle,
}: {
  metric: Metric;
  open: boolean;
  onHoverChange: (hovered: boolean) => void;
  onToggle: () => void;
}) {
  const label = LABEL[metric.metric] ?? metric.metric;
  const value = formatValue(metric);
  const industry = formatIndustry(metric);

  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-xs text-ink-faint">
        <span className="truncate">{label}</span>
        <MetricTooltip
          label={label}
          help={metric.help}
          open={open}
          onHoverChange={onHoverChange}
          onToggle={onToggle}
        />
      </dt>
      <dd className={`num text-sm ${toneOf(metric.verdict, value, industry)}`}>
        {value === NO_VALUE ? (
          <>
            {/* 스크린리더가 "대시"를 읽으면 값이 없다는 뜻이 전달되지 않는다(AGENTS.md §6) */}
            <span aria-hidden>{NO_VALUE}</span>
            <span className="sr-only">자료 없음</span>
          </>
        ) : (
          value
        )}
      </dd>
      <dd className="num text-xs text-ink-faint">{industry}</dd>
    </div>
  );
}

/**
 * FR-022 — 유리 초록 / 불리 분홍 / **판단 불가 흐림**.
 *
 * `na`에 의미색을 칠하지 않는다(§2-2 · AGENTS.md §1) — 모르는 값을 초록으로 칠하면
 * 사용자가 이익으로 읽는다.
 */
function toneOf(verdict: Metric["verdict"], value: string, industry: string): string {
  // `—`에는 판정이 없다. 서버가 `na`를 주지만 그 값에 기대지 않는다 — 화면이 숫자를 감춘
  // 경우(업종 평균 없음)에는 서버가 `good`을 줄 수도 있고, 그러면 `—`가 초록이 된다.
  if (value === NO_VALUE) return "text-ink-dim";

  /*
   * ★ **화면에 같은 숫자로 보이면 색으로 차이를 주장하지 않는다.**
   *
   * `verdict`는 서버가 반올림 전 값으로 판정했고 화면은 반올림해서 그린다. 그래서
   * `부채 41%` / `업종 41%`인데 초록이 붙는 일이 생겼다 — 사용자는 같은 두 숫자와
   * "당신이 더 낮다"는 색을 함께 본다(코드리뷰 2026-09-02).
   *
   * `lib/format.ts`가 같은 규칙을 이미 적어 뒀다 — *"색·부호·글자가 같은 숫자 하나에서
   * 나와야 한다"*. 판정을 반올림값으로 바꾸지 않는 이유는 서버가 의미 판단의 주인이고
   * 참고 지표와 스크리너 뱃지가 같은 근거를 써야 하기 때문이다. 표시가 구분하지 못하는
   * 차이만 중립으로 낮춘다.
   */
  if (industry === `업종 ${value}`) return "text-ink-dim";
  if (verdict === "good") return "text-neon-emerald";
  if (verdict === "bad") return "text-neon-pink";
  return "text-ink-dim";
}

/**
 * 지표별 표기.
 *
 * | 지표 | 표기 |
 * | --- | --- |
 * | per · pbr | `18.4` — 배수 |
 * | revenue_yoy · op_yoy · op_margin · debt_ratio | `+22%` · `41%` — 비율 |
 * | ocf_sign | `+` / `−` — **부호만** |
 *
 * 두 경우에 `—`다(FR-023·023a, 위 docblock의 표).
 *
 * ★ **업종 평균이 없으면 값이 있어도 `—`다.** 순서가 중요하다 — `value` 검사보다 먼저 본다.
 * 뒤에 두면 `value`가 있는 지표가 아래 분기로 내려가 숫자가 그대로 그려지고, 그것이 헌법 II가
 * 금지한 *"업종 평균 없는 3급 숫자"*다. 이 한 줄이 그 금지를 지키는 자리다.
 *
 * PER 음수는 **`적자`**다(§2-6 — 화면이 그렇게 다룬다).
 */
function formatValue(metric: Metric): string {
  if (metric.industryAvg === null) return NO_VALUE;
  if (metric.value === null) return NO_VALUE;
  if (metric.metric === "per" && metric.value < 0) return "적자";
  if (metric.metric === "ocf_sign") return metric.value > 0 ? "+" : "−";
  if (RATIO_METRICS.has(metric.metric)) return formatRatio(metric.metric, metric.value);
  return formatMetricValue(metric.value);
}

/**
 * 업종 평균 병기 — **절대값 단독 금지**(헌법 II · FR-020).
 *
 * `ocf_sign`만 형식이 다르다: 평균이 양수 비율(0~1)이라 `업종 {round(avg×count)}/{count} +`
 * 분수로 쓴다(§2-5). `업종 80% 양수`가 아니라 분수인 이유는 §2-5가 그렇게 정했고,
 * 분모가 자료 있는 종목 수라 **몇 개 중 몇 개인지가 정보**이기 때문이다.
 */
function formatIndustry(metric: Metric): string {
  /*
   * ★ 값 자리의 `—`만으로는 **왜** 없는지 알 수 없다. 그 종목의 공시가 없는 것과 업종에
   * 비교할 상대가 없는 것은 사용자에게 다른 말이다. `screens.md §7`이 이 경우의 문구를
   * `업종 비교 불가`로 이미 정해 두었으므로 그것을 쓴다 — 새 문구를 만들지 않는다.
   *
   * 이 줄이 항상 채워지므로 3열 그리드의 기준선도 저절로 맞는다.
   */
  if (metric.industryAvg === null) return NO_INDUSTRY;
  if (metric.metric === "ocf_sign") {
    const positive = Math.round(metric.industryAvg * metric.industryCount);
    return `업종 ${positive}/${metric.industryCount} +`;
  }
  if (RATIO_METRICS.has(metric.metric)) {
    return `업종 ${formatRatio(metric.metric, metric.industryAvg)}`;
  }
  return `업종 ${formatMetricValue(metric.industryAvg)}`;
}

/** 서버가 0~1 소수로 주는 지표들 — 화면이 퍼센트로 바꾼다. */
const RATIO_METRICS = new Set(["revenue_yoy", "op_yoy", "op_margin", "debt_ratio"]);

/**
 * 비율 표기. 성장률에는 부호를 붙이고 **수준 지표에는 붙이지 않는다** —
 * `영익률 +28%`는 "28%p 올랐다"로 읽히고, 그건 다른 말이다.
 */
function formatRatio(metric: string, value: number): string {
  const pct = Math.round(value * 100);
  const signed = metric === "revenue_yoy" || metric === "op_yoy";
  return `${signed && pct > 0 ? "+" : ""}${pct}%`;
}

/** 3열 × 3행 자리를 잡아 둔다 — 도착할 때 뉴스 행과 높이가 어긋나지 않게(FR-028). */
function StripSkeleton() {
  return (
    <div className="mt-3">
      <span className="sr-only">불러오는 중</span>
      <div className="grid grid-cols-3 gap-3">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i}>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="mt-1.5 h-3 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}
