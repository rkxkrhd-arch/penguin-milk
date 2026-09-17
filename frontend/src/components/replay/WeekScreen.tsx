"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { components } from "@/api/schema";
import type {
  OrderResult,
  ReplayMetricValues,
  ReplayWeek,
  ReplayWeekMetric,
  ReplayWeekTopic,
} from "@/api/replay";
import { DirectionBadge, ImpactBadge, IndustryBadge } from "@/components/news/badges";
import { AreaState } from "@/components/shell/AreaState";
import { DialogShell } from "@/components/shell/DialogShell";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Meter } from "@/components/ui/Meter";
import { Skeleton } from "@/components/ui/Skeleton";
import { MetricTooltip, useEscapeToClose } from "@/components/stock/MetricTooltip";
import { Stat } from "@/components/ui/Stat";
import { SectionCard, Surface } from "@/components/ui/Surface";
import { price } from "@/features/trade/format";
import { TradeResultDialog } from "@/features/trade/TradeResultDialog";
import {
  formatIndustryAverage,
  formatKrw,
  formatMetric,
  formatPct,
  formatSignedKrw,
  formatSignedPct,
} from "@/lib/format";
import type { MetricKind } from "@/lib/format";
import { INDUSTRY_LABEL, industryLabel } from "@/lib/industry";
import type { Industry } from "@/lib/industry";
import {
  useAdvanceWeek,
  useCurrentSession,
  useFinishSession,
  useRecordView,
  useReplayWeek,
} from "@/lib/replay";
import { markWeekAdvance, markWeekReady } from "@/lib/perf";
import { newsHref, replayHref, replayScorecardHref, topicHref } from "@/lib/routes";
import type { Saw } from "@/lib/saw";
import { useAuth } from "@/lib/session";
import { pctTone, signTone } from "@/lib/tone";
import { AsOfBadge } from "./AsOfBadge";
import { NOT_TRADABLE_MESSAGE, ReplayOrderBox } from "./ReplayOrderBox";

type CompanyRef = components["schemas"]["CompanyRef"];

/** 값이 없는 자리 — 숫자가 아니다(AGENTS.md §3). */
const NO_VALUE = "—";

/** 업종에 비교할 상대가 없을 때 값 아래에 쓰는 말 — `screens.md §7`이 정한 문구다. */
const NO_INDUSTRY = "업종 비교 불가";

/**
 * 주차 화면 (009 FR-028~FR-035·FR-040 · S61·S64·S65).
 *
 * <p><b>커서는 서버가 소유한다</b>(FR-042). 이 화면이 아는 주차는 `GET /sessions/current`의 값이고,
 * 바꾸는 유일한 길은 `POST /advance`에 그 값을 실어 보내는 것이다. 응답이 새 세션이면 캐시가 갈리고
 * 주차 키(`qk.replayWeek(sessionId, weekNo)`)가 바뀌어 다음 주 화면이 새로 온다.
 *
 * <p><b>`이전 주`는 없다 — 버튼도, 링크도, 요청도</b>(FR-029 · SC-012). 화면에 되돌리는 조작이 하나도
 * 없다는 것을 `WeekScreen.test`가 접근 가능한 이름으로 훑어 굳힌다. 그래서 이 화면에는 `BackLink`도
 * 두지 않는다 — 나가는 길은 아래 `종료`와 `남은 기간 건너뛰고 결과 보기` 둘이다.
 *
 * <p><b>네 가지를 반드시 보인다</b>(FR-033): ① 주가 변화 ② 토픽 ③ 최신 공시 재무 ④ 포트폴리오 변화.
 * 전부 한 응답(`ReplayWeek`)에서 오고 모든 날짜가 `asOf.weekEndOn` 이하다(FR-035). <b>해설은 이
 * 응답에 없다</b>(FR-049-A) — 있어도 이 화면은 그리지 않는다.
 *
 * <p>③은 <b>고른 한 종목만 펼치고 지표 일곱 자리를 언제나 남긴다</b>(S15P21E103-276). 업종 평균이
 * 없으면 숫자를 감추되(헌법 II) 라벨과 ⓘ는 남긴다 — 1차 참고 지표 스트립과 같은 규칙이다. 고르는
 * 조작은 ①의 종목 이름이고, 설명 문구는 서버가 `metricHelp`로 한 벌 실어 준다.
 *
 * <p>④의 보유 종목은 `shell/HoldingsSection`을 쓰지 않았다. 그 구획은 줄 전체를 종목 상세(S5)로
 * 보내는데, 종목 상세는 **오늘 값**을 보이는 1차 화면이라 세션 도중에 그 길을 열면 커서 이후의
 * 가격이 눈에 들어온다(FR-035가 지키려는 것). 그래서 링크 없는 목록이다.
 */
export function WeekScreen({ sessionId }: { sessionId: number }) {
  const router = useRouter();
  const { nicknameConfirmed } = useAuth();
  const session = useCurrentSession(nicknameConfirmed);

  // 세션이 없으면(204 → `null`) 이 주소의 회차는 이미 끝났거나 남의 것이다.
  const current = session.data ?? null;
  const mine = current !== null && current.id === sessionId;
  const weekNo = mine ? current.currentWeek : 0;
  const ended = mine && current.status === "ended";

  const week = useReplayWeek(sessionId, weekNo, nicknameConfirmed && mine && !ended);
  const advance = useAdvanceWeek(sessionId);
  const finish = useFinishSession(sessionId);

  // 마지막 주차에서 전진하면 세션이 `ended`가 되어 온다(FR-043) — 그 자리에서 채점으로 간다.
  useEffect(() => {
    if (ended && current) router.replace(replayScorecardHref(current.runId));
  }, [ended, current, router]);

  /*
   * SC-016(주차 전진 → 네 가지 표시 1초, 95백분위)을 잰다. **그 주차의 응답이 실제로 왔을 때**가
   * 끝이다 — 전진 응답만으로는 아직 그릴 것이 없고, 주차 화면은 `GET .../week`를 한 번 더 받는다.
   * 시작 표시는 `다음 주로`를 누를 때 찍히므로(`markWeekAdvance`) 첫 진입에서는 기록되지 않는다.
   * `weekNo`를 의존성에 두어 주차가 갈릴 때마다 한 번씩 잰다.
   */
  const weekDrawn = week.data !== undefined && !week.isPending;
  useEffect(() => {
    if (weekDrawn) markWeekReady();
  }, [weekDrawn, weekNo]);

  if (session.isPending) return <ScreenSkeleton />;

  if (!mine || ended) {
    return (
      <Surface radius="lg" pad="xl">
        <EmptyState
          message="진행 중인 회차가 아닙니다"
          hint="끝난 회차는 지난 회차 목록에서 채점표를 볼 수 있습니다."
          actions={
            <Link href={replayHref()} className={buttonClass({ variant: "outline", size: "sm" })}>
              과거 모의투자로
            </Link>
          }
        />
      </Surface>
    );
  }

  return (
    <AreaState
      isPending={week.isPending}
      error={week.error}
      hasData={week.data !== undefined}
      onRetry={() => void week.refetch()}
      skeleton={<ScreenSkeleton />}
    >
      {week.data && (
        <WeekBody
          sessionId={sessionId}
          week={week.data}
          advancing={advance.isPending}
          advanceError={advance.error?.message ?? null}
          finishing={finish.isPending}
          finishError={finish.error?.message ?? null}
          onAdvance={(currentWeek) => {
            markWeekAdvance();
            advance.mutate(currentWeek);
          }}
          onSkip={() =>
            finish.mutate("skip", {
              onSuccess: (s) => router.replace(replayScorecardHref(s.runId)),
            })
          }
          onQuit={() => finish.mutate("quit", { onSuccess: () => router.replace(newsHref()) })}
        />
      )}
    </AreaState>
  );
}

function WeekBody({
  sessionId,
  week,
  advancing,
  advanceError,
  finishing,
  finishError,
  onAdvance,
  onSkip,
  onQuit,
}: {
  sessionId: number;
  week: ReplayWeek;
  advancing: boolean;
  advanceError: string | null;
  finishing: boolean;
  finishError: string | null;
  onAdvance: (currentWeek: number) => void;
  onSkip: () => void;
  onQuit: () => void;
}) {
  const { asOf, tradable } = week;
  const recordView = useRecordView(sessionId);
  /** 주문 창을 연 종목. 종목이 바뀌면 상자를 새로 세운다(`key`). */
  const [ordering, setOrdering] = useState<CompanyRef | null>(null);
  /** 방금 체결된 것. 주문 창이 닫힌 뒤에 결과를 띄우므로 이 화면이 들고 있는다. */
  const [result, setResult] = useState<OrderResult | null>(null);
  /**
   * ③이 펼친 종목(FR-033 ③). `null`이면 아직 고른 적이 없어 `defaultFocusId`가 정한다.
   *
   * <p>주차를 넘겨도 그대로 둔다 — 아래 `focused`가 그 주차의 목록에서 다시 찾고, 없으면
   * 기본 규칙으로 떨어진다. 효과로 되돌리면 전진할 때마다 선택이 한 번 깜빡인다.
   */
  const [focusId, setFocusId] = useState<number | null>(null);
  /**
   * 이 주차에서 지표 설명(ⓘ)을 하나라도 열었는가 — 확인 4항목의 `재무`다(003 FR-007).
   *
   * <p>기준을 1차와 같이 **툴팁 열람**으로 둔다(`stock/MetricStrip` 참고). 카드가 보이는
   * 것만으로 참이 되면 스펙보다 느슨해지고, 골랐다는 것만으로 참이 되면 첫 진입에 자동으로
   * 고른 종목까지 세게 된다.
   */
  const [sawFin, setSawFin] = useState(false);
  const busy = advancing || finishing;

  /** 그 주차의 재무 목록에서 펼칠 한 줄. 고른 것이 그 주차에 없으면 기본 규칙으로 돌아간다. */
  const focused =
    week.metrics.find((m) => m.company.id === focusId) ??
    week.metrics.find((m) => m.company.id === defaultFocusId(week)) ??
    null;

  /**
   * ① 목록 — **공시 자료가 하나도 없는 종목을 맨 아래로** 내린다(S15P21E103-280). 나머지 순서는
   * 서버가 준 그대로다(정렬이 안정적이라 그 안의 순서도 지켜진다).
   *
   * <p>내리기만 하고 감추지는 않는다. 그 종목도 거래할 수 있고, 누르면 ③이 왜 비었는지 말한다.
   * 금융지주는 OpenDART가 재무제표를 2023년부터만 줘서 과거 구간에서 늘 비고, 수집으로는
   * 해결되지 않는다.
   */
  const prices = useMemo(() => {
    const byId = new Map(week.metrics.map((m) => [m.company.id, m]));
    const empty = (id: number) => !hasFinancials(byId.get(id));
    return [...week.prices].sort((a, b) => Number(empty(a.company.id)) - Number(empty(b.company.id)));
  }, [week.prices, week.metrics]);

  const progressLabel = `${asOf.weekNo}주차 / ${asOf.totalWeeks}주`;
  const weekLabel = `${asOf.weekNo}주차 · ${asOf.weekEndOn} 체결`;
  /*
   * 확인 4항목(FR-046). 세션에는 `SawScope`가 없다 — 부르는 쪽이 넷을 직접 만든다.
   *
   * 뉴스는 서버가 `views`로 기록한 열람이 곧 "봤다"의 원천이고(FR-047) 응답의 `viewed`가 그
   * 값이다. 재무는 ③의 지표 설명을 열었는가이고(`sawFin`), 기준은 1차 `MetricStrip`과 같다.
   * 차트·거래량은 이 화면에 그 영역이 없으니 거짓이 맞다.
   */
  const saw: Saw = {
    news: week.topics.some((t) => t.viewed),
    chart: false,
    volume: false,
    fin: sawFin,
  };

  return (
    <div className="flex flex-col gap-5">
      {/*
        머리 — 어디쯤 왔는지(FR-031)와 기준 시점(FR-040). 둘 다 응답 값 그대로다.

        ⚠️ **진행 조작이 이 상자 안으로 들어왔다**(2026-09-17 오너 요청). 그전에는 화면 맨 아래
        별도 상자였는데, 네 구획을 다 읽고 스크롤을 내려야 `다음 주로`에 닿았다. 주차를 넘기는 일은
        이 화면에서 가장 자주 하는 조작이라 **어디쯤 왔는지를 말하는 상자**가 함께 갖는 것이 맞다.

        `다음 주로`가 왼쪽 아래, `종료`가 오른쪽 아래다 — 앞으로 가는 길과 나가는 길을 양끝으로
        갈라 둔다. 되돌리는 조작은 여전히 없다(FR-029 · SC-012).
      */}
      <Surface as="header" radius="lg" pad="md" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-bold text-ink">
            <span className="sr-only">과거 모의투자 · </span>
            <span className="num">{progressLabel}</span>
          </h1>
          <AsOfBadge asOf={asOf} />
        </div>
        {/* 진행 바 — 값은 주차 번호 대 총 주 수의 비율이고 `Meter`가 라벨로 읽어 준다(S86) */}
        <Meter percent={(asOf.weekNo / asOf.totalWeeks) * 100} size="md" label={`진행 ${progressLabel}`} />

        <nav aria-label="진행" className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="lg" onClick={() => onAdvance(asOf.weekNo)} disabled={busy}>
            {advancing ? "넘어가는 중…" : "다음 주로"}
          </Button>
          <Button variant="outline" onClick={onSkip} disabled={busy}>
            남은 기간 건너뛰고 결과 보기
          </Button>
          {/* `ml-auto`가 이 버튼만 오른쪽 끝으로 민다 — 나가는 길은 앞으로 가는 길과 붙지 않는다. */}
          <Button variant="outline" onClick={onQuit} disabled={busy} className="ml-auto">
            종료
          </Button>
          {(advanceError ?? finishError) && (
            <p className="w-full text-sm text-neon-pink">{advanceError ?? finishError}</p>
          )}
        </nav>
      </Surface>

      <div className="grid gap-5 lg:grid-cols-2">
        <PricesSection
          prices={prices}
          tradable={tradable}
          onOrder={(company) => setOrdering(company)}
          focusedId={focused?.company.id ?? null}
          hasMetrics={(id) => week.metrics.some((m) => m.company.id === id)}
          onFocus={setFocusId}
        />
        <TopicsSection topics={week.topics} onOpen={(id) => recordView.mutate(id)} />
        <MetricsSection row={focused} help={week.metricHelp} onSawHelp={() => setSawFin(true)} />
        <PortfolioSection portfolio={week.portfolio} />
      </div>

      {/*
        주문은 **떠 있는 창이다**(2026-09-17 오너 요청). 그전에는 네 구획 아래 흐름 안에 상자가
        생겼는데, `매매`를 누른 자리와 상자가 선 자리가 멀어 **눌러 놓고 찾아 내려가야 했다.**

        `key`가 종목 id인 것은 그대로다 — 다른 종목을 고르면 방향·수량을 처음부터 세운다.
      */}
      {ordering && tradable && (
        <DialogShell
          title={`${ordering.name} 주문`}
          onDismiss={() => setOrdering(null)}
        >
          <ReplayOrderBox
            key={ordering.id}
            sessionId={sessionId}
            weekNo={asOf.weekNo}
            company={ordering}
            saw={saw}
            /*
              체결되면 **창을 닫고 결과를 띄운다.** 결과를 상자 안에서 그리지 않는 이유가 이것이다 —
              닫히는 상자와 함께 사라진다. 결과 창을 닫으면 아무것도 열려 있지 않은 처음 상태다.
            */
            onExecuted={(placed) => {
              setOrdering(null);
              setResult(placed);
            }}
          />
        </DialogShell>
      )}

      {result && (
        <TradeResultDialog result={result} weekLabel={weekLabel} onClose={() => setResult(null)} />
      )}
    </div>
  );
}

/** 한 페이지에 보여줄 개수 — 넘으면 `더 보기`로 자란다(`MyOrdersList`와 같은 자리). */
const PAGE_SIZE = 10;

/** 계약 업종 6개 중 이 목록에 실제로 나온 것만, 계약 순서 그대로. */
const ALL_INDUSTRIES = Object.keys(INDUSTRY_LABEL) as Industry[];

/**
 * 업종 필터 + `더 보기` 페이지네이션 — 주가·토픽 두 목록이 같은 조작을 공유한다.
 *
 * <p>서버가 이미 한 응답에 그 주 전부를 실어 보내므로(FR-033) 다시 조회하지 않고 배열만
 * 자른다. 업종을 바꾸면 페이지도 처음으로 돌아간다 — 아니면 "반도체" 다섯 번째 화면에서
 * "자동차"로 바꿨을 때 그 목록의 다섯 번째 화면이 열려 버린다.
 */
function useIndustryPage<T>(items: readonly T[], industryOf: (item: T) => string) {
  const [industry, setIndustry] = useState<Industry | null>(null);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const industries = useMemo(
    () => ALL_INDUSTRIES.filter((ind) => items.some((item) => industryOf(item) === ind)),
    [items, industryOf],
  );
  const filtered = useMemo(
    () => (industry === null ? items : items.filter((item) => industryOf(item) === industry)),
    [items, industry, industryOf],
  );

  function select(next: Industry | null) {
    setIndustry(next);
    setVisible(PAGE_SIZE);
  }

  return {
    industries,
    industry,
    select,
    page: filtered.slice(0, visible),
    hasMore: filtered.length > visible,
    showMore: () => setVisible((v) => v + PAGE_SIZE),
  };
}

/** 업종이 하나뿐이면 거를 게 없으니 그리지 않는다. */
function IndustryFilterChips({
  industries,
  selected,
  onSelect,
}: {
  industries: readonly Industry[];
  selected: Industry | null;
  onSelect: (industry: Industry | null) => void;
}) {
  if (industries.length <= 1) return null;
  return (
    <div className="mb-3 flex flex-wrap gap-1.5">
      <Chip size="compact" idle="outline" active={selected === null} onClick={() => onSelect(null)}>
        전체
      </Chip>
      {industries.map((ind) => (
        <Chip
          key={ind}
          size="compact"
          idle="outline"
          active={selected === ind}
          onClick={() => onSelect(ind)}
        >
          {industryLabel(ind)}
        </Chip>
      ))}
    </div>
  );
}

/** ① 그 주의 주가 변화 — 보유 종목 + 그 주차 토픽에 연결된 종목. 한국·미국 둘 다 온다(2026-09-17, FR-022 개정). */
function PricesSection({
  prices,
  tradable,
  onOrder,
  focusedId,
  hasMetrics,
  onFocus,
}: {
  prices: ReplayWeek["prices"];
  tradable: boolean;
  onOrder: (company: CompanyRef) => void;
  /** ③이 지금 펼친 종목. 이 목록에서 눌린 줄이 그것이다 */
  focusedId: number | null;
  /** 그 주차 재무가 있는 종목인가. 없으면 눌러도 ③이 바뀌지 않으므로 버튼으로 만들지 않는다 */
  hasMetrics: (companyId: number) => boolean;
  onFocus: (companyId: number) => void;
}) {
  const filter = useIndustryPage(prices, (row) => row.company.industry);

  return (
    <SectionCard title="① 이 주의 주가 변화">
      {!tradable && <p className="mb-3 text-sm text-ink-faint">{NOT_TRADABLE_MESSAGE}</p>}
      {prices.length === 0 ? (
        <EmptyState message="이 주에 보여 줄 종목이 없습니다" />
      ) : (
        <>
          <IndustryFilterChips
            industries={filter.industries}
            selected={filter.industry}
            onSelect={filter.select}
          />
          <ul>
            {filter.page.map((row) => (
              <li
                key={row.company.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-faint/30 py-3 last:border-0"
              >
                {/*
                  종목 이름이 ③을 고르는 조작이다(FR-033 ③). 줄 전체를 버튼으로 만들면 안쪽의
                  `매매` 버튼과 중첩되므로 이름만 누를 수 있게 한다. 재무가 없는 종목은 눌러도
                  바뀔 것이 없어 그냥 글자로 둔다.
                */}
                {hasMetrics(row.company.id) ? (
                  <button
                    type="button"
                    aria-pressed={focusedId === row.company.id}
                    onClick={() => onFocus(row.company.id)}
                    aria-label={`${row.company.name} 재무 보기`}
                    className={`rounded font-semibold underline-offset-4 hover:underline ${
                      focusedId === row.company.id ? "text-neon-blue underline" : "text-ink"
                    }`}
                  >
                    {row.company.name}
                  </button>
                ) : (
                  <span className="font-semibold text-ink">{row.company.name}</span>
                )}
                {row.held && <Badge tone="soft">보유</Badge>}
                <span className="num text-xs text-ink-faint">{row.tradeDate}</span>
                <span className="num ml-auto text-sm text-ink">
                  {price(row.closeLocal, row.company.currency)}
                </span>
                <span
                  className={`num w-20 text-right text-sm ${
                    row.changePct === null ? "text-ink-dim" : pctTone(row.changePct)
                  }`}
                >
                  {row.changePct === null ? NO_VALUE : formatSignedPct(row.changePct)}
                </span>
                {tradable && (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => onOrder(row.company)}
                    aria-label={`${row.company.name} 매매`}
                  >
                    매매
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {filter.hasMore && (
            <Button variant="outline" fullWidth onClick={filter.showMore} className="mt-3">
              더 보기
            </Button>
          )}
        </>
      )}
    </SectionCard>
  );
}

/**
 * ② 그 주에 발생한 토픽 — 제목·테마·톤만, 본문 없음(FR-009-A). 누르면 열람을 남기고(FR-047)
 * 토픽 레포트로 간다(FR-033 ②). 같은 탭에서 열린다 — 세션 글로우가 있는 화면으로 돌아와야 한다.
 */
function TopicsSection({
  topics,
  onOpen,
}: {
  topics: readonly ReplayWeekTopic[];
  onOpen: (topicId: number) => void;
}) {
  const filter = useIndustryPage(topics, (topic) => topic.industry);

  return (
    <SectionCard title="② 이 주에 발생한 토픽">
      {topics.length === 0 ? (
        <EmptyState message="이 주에 발생한 토픽이 없습니다" />
      ) : (
        <>
          <IndustryFilterChips
            industries={filter.industries}
            selected={filter.industry}
            onSelect={filter.select}
          />
          <ul>
            {filter.page.map((topic) => (
              <li key={topic.id} className="border-b border-line-faint/30 last:border-0">
                <Link
                  href={topicHref(topic.id)}
                  onClick={() => onOpen(topic.id)}
                  className="flex w-full flex-col gap-1.5 rounded-lg py-3 transition-colors hover:bg-void-2"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    {/* 줄 전체가 링크라 업종 배지는 링크가 아니다(앵커 중첩 금지, AGENTS.md §8) */}
                    <IndustryBadge industry={topic.industry} link={false} />
                    <DirectionBadge direction={topic.direction} />
                    <ImpactBadge impact={topic.impact} />
                    <span className="num text-xs text-ink-faint">{topic.occurredOn}</span>
                    {topic.viewed && <Badge tone="outline">열어 봄</Badge>}
                  </span>
                  <span className="text-sm font-semibold text-ink">{topic.title}</span>
                  <span className="num text-xs text-ink-faint">기사 {topic.articleCount}건</span>
                </Link>
              </li>
            ))}
          </ul>
          {filter.hasMore && (
            <Button variant="outline" fullWidth onClick={filter.showMore} className="mt-3">
              더 보기
            </Button>
          )}
        </>
      )}
    </SectionCard>
  );
}

/**
 * 지표 7종의 라벨과 계약 키 대응 — 1차 `stock/MetricStrip`의 약어를 그대로 쓴다. 서버가
 * `Metric.label`을 주는 1차와 달리 세션 응답은 값만 실어 여기서 붙인다.
 *
 * <p><b>표기는 `lib/format`의 `formatMetric`·`formatIndustryAverage`가 한다</b> — 1차와 같은
 * 함수다. 이 화면이 따로 `formatSignedPct`를 걸던 동안 비율 지표 넷에 100이 곱해지지 않아
 * `+17%`가 `+0.17%`로 나왔고, 현금흐름 업종 평균은 양수 비율을 부호로 눌러 언제나 `+`였다
 * (S15P21E103-275). 그래서 `kind`를 둔다 — 세션 응답 키는 캐멀케이스인데 그 함수들은 1차
 * 계약의 이름(`revenue_yoy`)을 받기 때문이다.
 */
const METRICS: ReadonlyArray<{
  key: keyof ReplayMetricValues;
  kind: MetricKind;
  label: string;
}> = [
  { key: "per", kind: "per", label: "PER" },
  { key: "pbr", kind: "pbr", label: "PBR" },
  { key: "revenueYoy", kind: "revenue_yoy", label: "매출" },
  { key: "opYoy", kind: "op_yoy", label: "영익" },
  { key: "opMargin", kind: "op_margin", label: "영익률" },
  { key: "debtRatio", kind: "debt_ratio", label: "부채" },
  { key: "ocfSign", kind: "ocf_sign", label: "현금흐름" },
];

/**
 * 그 종목의 주차 재무에 지표가 **하나라도** 있는가.
 *
 * <p>행이 있는 것과 다르다. `week_metrics`는 팩트가 없는 종목에도 일곱 칸이 전부 `null`인 행을
 * 남긴다 — "계산했는데 자료가 없다"와 "아직 계산하지 않았다"를 가르기 위해서다. 화면에서
 * "자료가 있는 종목"을 셀 때는 행이 아니라 값을 봐야 한다.
 */
function hasFinancials(row: ReplayWeekMetric | undefined): boolean {
  return row !== undefined && Object.values(row.values).some((v) => v !== null);
}

/**
 * 처음 펼칠 종목 — **보유 비중 1순위**, 보유가 없으면 **그 주 등락이 가장 컸던 종목**.
 *
 * <p>둘 다 "이번 주 판단에 가장 무거운 종목"을 고르는 규칙이다. 목록 첫 줄을 고르면 업종
 * 알파벳 순서가 그 자리를 정하게 되는데, 그건 사용자와 아무 상관이 없다.
 *
 * <p>재무가 없는 종목은 고르지 않는다 — 펼쳐도 일곱 자리가 전부 `—`다.
 */
function defaultFocusId(week: ReplayWeek): number | null {
  const hasMetrics = (id: number) => hasFinancials(week.metrics.find((m) => m.company.id === id));

  const held = [...week.portfolio.positions]
    .sort((a, b) => b.weightPct - a.weightPct)
    .find((pos) => hasMetrics(pos.company.id));
  if (held) return held.company.id;

  const moved = week.prices
    .filter((p) => p.changePct !== null && hasMetrics(p.company.id))
    .sort((a, b) => Math.abs(b.changePct as number) - Math.abs(a.changePct as number));
  return moved[0]?.company.id ?? week.metrics.find(hasFinancials)?.company.id ?? null;
}

/**
 * ③ 그 시점 최신 공시 재무 — 공시일 ≤ 커서(SC-013). 직전 주차 값이 있으면 함께 적는다(FR-033 ③).
 *
 * <p><b>한 종목만 펼친다</b>(S15P21E103-276). 그전에는 그 주차에 보이는 종목을 전부 세로로
 * 쌓았고 1주차만 22장이었다. ①·②에 붙은 업종 필터·`더 보기`(FR-033-B)가 여기에는 없어서
 * 길이를 줄일 장치도 없었다.
 *
 * <p>그 길이 때문에 규칙 하나가 뒤로 돌아가 있었다. 업종 평균이 없는 지표의 <b>칸 자체를 그리지
 * 않았는데</b>, 1차는 2026-09-07에 그 규칙을 버렸다(`spec/screens/s5-stock-detail.md`) —
 * <i>"일곱 개가 전부 사라져 제목만 남은 빈 상자가 됐다. 헌법 II가 지키려는 것은 기준 없는
 * 숫자를 보여주지 않는 것이지 지표의 존재와 설명까지 감추는 것이 아니다."</i>
 *
 * <p>그래서 <b>일곱 자리는 언제나 남는다.</b> 값이 없으면 `—`, 업종 평균이 없으면
 * `업종 비교 불가`이고 라벨과 ⓘ는 어느 경우에도 지우지 않는다. 1차 S5와 같은 규칙이다.
 *
 * <p>툴팁 문구는 <b>서버가 준다</b>(`week.metricHelp`). 1차와 같은 `metric_help` 행이라
 * 화면에 복제하지 않는다 — 복제하면 한쪽만 고쳐져 같은 지표에 다른 설명이 붙는다.
 */
function MetricsSection({
  row,
  help,
  onSawHelp,
}: {
  row: ReplayWeekMetric | null;
  help: ReplayWeek["metricHelp"];
  /** 설명을 열었다고 알린다 — 확인 4항목의 `재무`가 이걸로 참이 된다(003 FR-007). */
  onSawHelp: () => void;
}) {
  /* 하나만 열린다. 여럿이 열린 채 남으면 좁은 칸에서 값이 가려진다(1차 코드리뷰 2026-09-02). */
  const [open, setOpen] = useState<MetricKind | null>(null);
  const close = useCallback(() => setOpen(null), []);
  useEscapeToClose(open !== null, close);

  return (
    <SectionCard title="③ 최신 공시 재무 (참고 지표)">
      {row === null ? (
        <p className="text-sm text-ink-faint">공시 자료 없음</p>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-ink">{row.company.name}</span>
            <span className="text-xs text-ink-faint">{industryLabel(row.company.industry)}</span>
            {/* 그 주차 종료일이다 — 이 종목이 그날 공시했다는 뜻이 아니다(`as_of_on` = 공시일 상한) */}
            <span className="num ml-auto text-xs text-ink-faint">기준 {row.asOfOn}</span>
          </p>
          {hasFinancials(row) ? (
            <p className="mt-1 text-xs text-ink-faint">
              ① 목록에서 종목을 누르면 그 종목의 재무가 여기 펼쳐집니다.
            </p>
          ) : (
            /*
              값이 하나도 없다 — 업종 비교의 문제가 아니라 **이 종목의 공시 자료가 없는** 것이다
              (S15P21E103-280). 문구는 `screens.md §7`이 정한 것을 쓴다. 일곱 자리와 설명(ⓘ)은
              그대로 남긴다 — 지표가 무엇인지는 자료가 없어도 읽을 수 있어야 한다(헌법 II).
            */
            <p className="mt-2 text-sm text-ink-faint">공시 자료 없음</p>
          )}

          <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-4">
            {METRICS.map((m) => {
              const value = row.values[m.key];
              const stat = row.industry[m.key];
              const prev = row.prev?.[m.key] ?? null;
              /*
               * ★ **업종 평균이 없으면 값이 있어도 `—`다.** 헌법 II가 금지한 것은 기준 없는
               * 3급 숫자이고, 그 판정이 `value` 검사보다 먼저 와야 한다. 1차 `formatValue`와
               * 같은 순서다.
               */
              const shown =
                stat.average === null || value === null ? NO_VALUE : formatMetric(m.kind, value);
              return (
                <div key={m.key} className="min-w-0">
                  <dt className="flex items-center gap-1 text-xs text-ink-faint">
                    <span className="truncate">{m.label}</span>
                    <MetricTooltip
                      label={m.label}
                      help={help[m.kind]}
                      open={open === m.kind}
                      onHoverChange={(hovered) => {
                        if (hovered) onSawHelp();
                        setOpen(hovered ? m.kind : null);
                      }}
                      onToggle={() => {
                        onSawHelp();
                        setOpen((cur) => (cur === m.kind ? null : m.kind));
                      }}
                    />
                  </dt>
                  <dd className="num text-sm text-ink">
                    {shown === NO_VALUE ? (
                      <>
                        {/* 스크린리더가 "대시"를 읽으면 없다는 뜻이 전달되지 않는다(AGENTS.md §6) */}
                        <span aria-hidden>{NO_VALUE}</span>
                        <span className="sr-only">자료 없음</span>
                      </>
                    ) : (
                      shown
                    )}
                  </dd>
                  <dd className="num text-xs text-ink-faint">
                    {stat.average === null
                      ? NO_INDUSTRY
                      : formatIndustryAverage(m.kind, stat.average, stat.count)}
                  </dd>
                  {stat.average !== null && prev !== null && value !== null && prev !== value && (
                    <dd className="num text-xs text-ink-faint">
                      지난주 {formatMetric(m.kind, prev)}
                    </dd>
                  )}
                </div>
              );
            })}
          </dl>
        </>
      )}
    </SectionCard>
  );
}

/** ④ 내 포트폴리오 변화 — 지난주 대비. 평가는 주차 종가·주차 환율로만(FR-037·FR-039). */
function PortfolioSection({ portfolio }: { portfolio: ReplayWeek["portfolio"] }) {
  return (
    <SectionCard title="④ 내 포트폴리오 변화">
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <Stat label="총 평가자산" layout="inline">
          <span className="num text-ink">{formatKrw(portfolio.totalAssetKrw)}</span>
        </Stat>
        <Stat label="지난주 대비" layout="inline">
          {portfolio.changeKrw === null || portfolio.changePct === null ? (
            <span className="num text-ink-dim">{NO_VALUE}</span>
          ) : (
            <span className={`num ${signTone(portfolio.changeKrw)}`}>
              {formatSignedKrw(portfolio.changeKrw)} ({formatSignedPct(portfolio.changePct)})
            </span>
          )}
        </Stat>
        <Stat label="현금" layout="inline">
          <span className="num text-ink-dim">{formatKrw(portfolio.cashKrw)}</span>
        </Stat>
        <Stat label="주식" layout="inline">
          <span className="num text-ink-dim">{formatKrw(portfolio.stockKrw)}</span>
        </Stat>
      </dl>

      <h3 className="mt-4 mb-2 text-xs font-semibold text-ink-faint">보유 종목</h3>
      {portfolio.positions.length === 0 ? (
        <EmptyState message="아직 보유한 종목이 없습니다." />
      ) : (
        <ul>
          {[...portfolio.positions]
            .sort((a, b) => b.weightPct - a.weightPct)
            .map((pos) => (
              <li
                key={pos.company.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-faint/30 py-3 last:border-0"
              >
                <span className="font-semibold text-ink">{pos.company.name}</span>
                <span className="num text-sm text-ink-dim">비중 {formatPct(pos.weightPct)}</span>
                <span className="num text-sm text-ink-dim">{pos.qty}주</span>
                <span className="num ml-auto text-sm text-ink">{formatKrw(pos.valueKrw)}</span>
                <span className={`num w-20 text-right text-sm ${pctTone(pos.pnlPct)}`}>
                  {formatSignedPct(pos.pnlPct)}
                </span>
              </li>
            ))}
        </ul>
      )}
    </SectionCard>
  );
}

function ScreenSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">주차 화면을 불러오는 중</span>
      <Skeleton radius="lg" className="h-20" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton radius="lg" className="h-48" />
        <Skeleton radius="lg" className="h-48" />
        <Skeleton radius="lg" className="h-48" />
        <Skeleton radius="lg" className="h-48" />
      </div>
    </div>
  );
}
