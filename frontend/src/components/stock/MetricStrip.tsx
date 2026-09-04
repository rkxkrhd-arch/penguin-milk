"use client";

import { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { components } from "@/api/schema";
import { useCompanyMetrics } from "@/lib/stocks";
import { AreaState } from "@/components/shell/AreaState";
import { MetricTooltip, useEscapeToClose, type TooltipAlign } from "./MetricTooltip";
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
 * ### 업종 평균 없는 지표는 표시하지 않는다 (FR-023a)
 *
 * `industryAvg === null`이면 **값이 있어도 렌더하지 않는다.** 헌법 II가 *"3급 숫자는 업종
 * 평균 없이 표시하지 않는다"*를 요구한다 — 비교 기준 없는 `PER 18.4`는 사용자가 판단할 수
 * 없는 숫자다.
 *
 * FR-023의 `공시 자료 없음`과 **다른 경우다**: 그건 *"그 종목의 값만 없고 업종 평균은 있는"*
 * 경우다. 둘을 혼동하면 화면이 반대로 동작한다.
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

  const visible = (data?.items ?? []).filter(shouldRender);

  return (
    <section
      aria-label="참고 지표"
      className="rounded-xl bg-void-2 px-4 py-3 xl:w-[380px] xl:shrink-0"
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
           * ⚠️ `empty`를 주지 않는다. 일곱 개가 전부 업종 평균이 없어 하나도 못 그리는 경우
           * (재무 수집 전 업종)에 `screens.md §7`이 정한 문구가 없어 **빈 컨테이너로 둔다**.
           *
           * 처음엔 `empty={{ when: …, message: "" }}`를 넘겼는데 그러면 `AreaState`가
           * `py-6` 패딩이 붙은 **빈 `<p>`**를 그린다 — 3rem 죽은 공간이 생겨 옆 뉴스 행과
           * 어긋난다. 그 API는 *"조건만 주고 문구를 빼먹어 빈 `<p>`가 그려지는 것"*을 막으려고
           * 문구와 조건을 한 덩어리로 받는데, 빈 문자열로 그 취지를 우회한 셈이었다
           * (코드리뷰 2026-09-02). 자식이 없는 `<dl>`은 아무것도 그리지 않으므로 그냥 두면 된다.
           */
        >
          {/* FR-018 — 7개를 줄바꿈으로 **3열**. 데스크톱 380px·모바일 326px 모두 3열 */}
          <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3">
            {visible.map((metric, index) => (
              <MetricCell
                key={metric.metric}
                metric={metric}
                /* 3열 그리드에서 몇 번째 칸인가 — 툴팁이 컨테이너를 넘지 않게 */
                align={ALIGNS[index % 3]}
                open={pinned === metric.metric || hovered === metric.metric}
                onHoverChange={(on) => setHovered(on ? metric.metric : null)}
                onToggle={() => setPinned((cur) => (cur === metric.metric ? null : metric.metric))}
              />
            ))}
          </dl>
        </AreaState>
      </div>
    </section>
  );
}

/** 3열 그리드의 칸 위치 → 툴팁 정렬. */
const ALIGNS: readonly TooltipAlign[] = ["start", "center", "end"];

/**
 * FR-023a — **업종 평균이 없으면 렌더하지 않는다.**
 *
 * `industryCount === 0`이면 `industryAvg`도 `null`이다(계약). 둘 중 하나만 봐도 되지만
 * 계약이 둘을 함께 약속했으므로 평균으로 판단한다 — 화면이 쓰는 것이 평균이다.
 */
function shouldRender(metric: Metric): boolean {
  return metric.industryAvg !== null;
}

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
  align,
  open,
  onHoverChange,
  onToggle,
}: {
  metric: Metric;
  align: TooltipAlign;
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
          align={align}
          open={open}
          onHoverChange={onHoverChange}
          onToggle={onToggle}
        />
      </dt>
      <dd className={`num text-sm ${toneOf(metric.verdict, value, industry)}`}>{value}</dd>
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
 * `value === null`이면 **`공시 자료 없음`**이다(FR-023) — `0`이나 `-`로 표시하지 않는다.
 * PER 음수는 **`적자`**다(§2-6 — 화면이 그렇게 다룬다).
 */
function formatValue(metric: Metric): string {
  if (metric.value === null) return "공시 자료 없음";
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
  if (metric.industryAvg === null) return "";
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
