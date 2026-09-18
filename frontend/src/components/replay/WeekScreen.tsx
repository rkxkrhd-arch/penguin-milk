"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  newsHref,
  replayHref,
  replayScorecardHref,
  replayTopicHref,
  type ReplayLinkContext,
} from "@/lib/routes";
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
export function WeekScreen({
  sessionId,
  focusIndustry = null,
  focusCompanyId = null,
}: {
  sessionId: number;
  /**
   * 주소가 지목한 업종(009 FR-051). 세션에서 연 토픽의 업종 칩이 실어 보낸다.
   *
   * <p><b>진입값일 뿐이다.</b> 사용자가 칩을 누르면 그때부터 화면 상태가 이기고, 주소는
   * 따라가지 않는다 — 여기서 URL을 다시 쓰면 뒤로 가기가 필터 이력으로 채워진다.
   */
  focusIndustry?: Industry | null;
  /** 주소가 지목한 종목(009 FR-052). ①에서 그 줄로 가고 ③이 그 종목의 재무를 편다 */
  focusCompanyId?: number | null;
}) {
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
          focusIndustry={focusIndustry}
          focusCompanyId={focusCompanyId}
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
  focusIndustry,
  focusCompanyId,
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
  focusIndustry: Industry | null;
  focusCompanyId: number | null;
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
  /** 방금 체결된 것. 결과 창은 거래창 위에 떠서 알리므로 이 화면이 들고 있는다. */
  const [result, setResult] = useState<OrderResult | null>(null);
  /**
   * ① 목록에서 고른 종목(FR-033 ③ · FR-052 · 2026-09-19 오너 요청). `null`이면 아직 고른 적이
   * 없어 `defaultFocusId`가 정한다. 주소가 종목을 지목했으면 그것이 첫 값이다.
   *
   * <p><b>선택이 하나다.</b> ③ 참고 지표와 ⑤ 거래창이 같은 값을 본다 — 그전에는 ③을 고르는
   * 조작과 주문 창을 여는 `매매` 버튼이 줄마다 따로 있었고, 둘이 다른 종목을 가리킬 수 있었다.
   *
   * <p>주차를 넘겨도 그대로 둔다. 아래 `selected`가 그 주차의 목록에서 다시 찾고, 없으면 기본
   * 규칙으로 떨어진다. 효과로 되돌리면 전진할 때마다 선택이 한 번 깜빡인다.
   */
  const [selectedId, setSelectedId] = useState<number | null>(focusCompanyId);
  /**
   * 이 주차에서 지표 설명(ⓘ)을 하나라도 열었는가 — 확인 4항목의 `재무`다(003 FR-007).
   *
   * <p>기준을 1차와 같이 **툴팁 열람**으로 둔다(`stock/MetricStrip` 참고). 카드가 보이는
   * 것만으로 참이 되면 스펙보다 느슨해지고, 골랐다는 것만으로 참이 되면 첫 진입에 자동으로
   * 고른 종목까지 세게 된다.
   */
  const [sawFin, setSawFin] = useState(false);
  const busy = advancing || finishing;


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

  /*
    ② 목록이 여는 토픽 상세에 **지금 세션 안이라는 사실**을 실어 보낸다(FR-050~053).
    그것이 없으면 그 화면의 칩 셋이 현 시점 종목·검색으로 나가고, 배지는 2020년을 가리키는데
    화면은 2026년을 보이는 상태가 된다(S15P21E103-282).

    기준 시점을 주소에 싣지 않는다 — 토픽 상세가 세션 번호로 서버에 물어 받는다
    (`useReplayLinkContext`). 실어 보내면 사람이 고칠 수 있는 값이 as-of의 근거가 된다.
  */
  const replay: ReplayLinkContext = { sessionId, asOf: asOf.weekEndOn };

  /**
   * 지금 고른 줄. 고른 것이 그 주차에 없으면 기본 규칙으로, 그것도 없으면 첫 줄로 떨어진다.
   *
   * <p><b>재무가 아니라 주가 목록에서 고른다.</b> 거래창이 이 값을 쓰므로 공시 자료가 없는
   * 종목도 고를 수 있어야 한다 — 재무가 없는 것과 거래할 수 없는 것은 다른 말이다.
   */
  const selected =
    prices.find((row) => row.company.id === selectedId) ??
    prices.find((row) => row.company.id === defaultFocusId(week)) ??
    prices[0] ??
    null;

  /** 고른 줄의 그 주차 재무. 공시 자료가 없으면 `null`이고 ③이 그 사실을 적는다. */
  const focused = week.metrics.find((m) => m.company.id === selected?.company.id) ?? null;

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
    /*
      **큰 화면에서는 이 상자가 창 높이를 그대로 쓴다**(2026-09-19 오너 요청). 문서가 길어지지
      않으므로 페이지 스크롤이 없고, 목록은 각자 자기 카드 안에서 스크롤한다.

      높이는 `replay-viewport-h`가 정한다(`globals.css`). 창 높이에서 이 상자 밖에서 쓰는 높이를
      빼고 **화면 배율(110%)로 나눈** 값이다 — 배율과 그 나눗셈이 한 자리에 있어야 한쪽만
      고쳐지지 않는다.

      `lg` 아래에서는 걸지 않는다. 세 열이 세로로 쌓이는 폭에서 높이를 고정하면 카드마다
      스크롤이 생겨 한 화면에 한 구획씩만 읽게 된다.
    */
    <div className="flex flex-col gap-3 lg:replay-viewport-h lg:overflow-hidden">
      {/*
        머리 — 어디쯤 왔는지(FR-031)와 기준 시점(FR-040). 둘 다 응답 값 그대로다.

        ⚠️ **진행 조작이 이 상자 안에 있다**(2026-09-17 오너 요청). 그전에는 화면 맨 아래 별도
        상자였는데, 네 구획을 다 읽고 스크롤을 내려야 `다음 주로`에 닿았다. 주차를 넘기는 일은 이
        화면에서 가장 자주 하는 조작이라 **어디쯤 왔는지를 말하는 상자**가 함께 갖는 것이 맞다.

        ⚠️ **그 상자가 2026-09-18에 한 줄이 됐다**(오너 요청 — 네 구획이 한 뷰포트에 들어와야
        한다). 제목 줄·진행 바 줄·조작 줄로 세 줄이던 동안 약 106px을 썼고, 그 높이는 목록 한
        줄이 아니라 **두 줄**과 맞바꾼 값이다(격자가 2열이라 위아래 구획이 함께 는다).

        `다음 주로`와 `종료`는 여전히 **양끝**이다 — 아래위가 아니라 좌우로 갈렸고, 그 사이를
        진행 바가 채운다. 되돌리는 조작은 여전히 없다(FR-029 · SC-012).
      */}
      <Surface as="header" radius="lg" pad="sm" className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-base font-bold text-ink">
          <span className="sr-only">과거 모의투자 · </span>
          <span className="num">{progressLabel}</span>
        </h1>
        <AsOfBadge asOf={asOf} />

        <nav aria-label="진행" className="flex min-w-72 flex-1 flex-wrap items-center gap-2">
          <Button size="md" onClick={() => onAdvance(asOf.weekNo)} disabled={busy}>
            {advancing ? "넘어가는 중…" : "다음 주로"}
          </Button>
          <Button variant="outline" size="sm" onClick={onSkip} disabled={busy}>
            남은 기간 건너뛰고 결과 보기
          </Button>
          {/*
            진행 바 — 값은 주차 번호 대 총 주 수의 비율이고 `Meter`가 라벨로 읽어 준다(S86).

            **앞으로 가는 길과 나가는 길 사이에 선다.** 남는 폭을 전부 받으므로 두 길이 양끝으로
            갈리고, 동시에 그 폭이 곧 진행률의 길이가 된다 — 자기 줄을 갖지 않아도 읽힌다.
          */}
          <Meter
            percent={(asOf.weekNo / asOf.totalWeeks) * 100}
            size="sm"
            label={`진행 ${progressLabel}`}
            className="min-w-24 flex-1"
          />
          <Button variant="outline" size="sm" onClick={onQuit} disabled={busy}>
            종료
          </Button>
          {(advanceError ?? finishError) && (
            <p className="w-full text-sm text-neon-pink">{advanceError ?? finishError}</p>
          )}
        </nav>
      </Surface>

      {/*
        ⚠️ **세 열이다**(2026-09-19 오너 요청). 열마다 하는 일이 하나다 — 1열은 그 주의 뉴스,
        2열은 종목을 고르고 그 재무를 보는 자리, 3열은 사고팔고 그 결과를 보는 자리다.
        그전에는 네 구획이 2×2 격자여서 읽는 것과 내 것이 칸마다 섞여 있었다.

        ⚠️ **왼쪽 두 열의 폭은 업종 필터 칩 한 줄이 정한다.** 실측으로 칩 일곱 개가 347px이고
        카드 좌우 패딩이 32px이라 379px이 필요하다. `24rem`(384px) **고정**이고, 모자라는 폭은
        3열이 문다 — 레일을 펼치거나 창을 좁히면 줄어드는 것은 거래·포트폴리오 쪽이다. 앞의 두
        열이 먼저 줄면 칩이 두 줄로 접히면서 두 목록이 동시에 짧아지는데, 그쪽이 더 자주 읽는
        자리다.

        `minmax(0, 1fr)`이라 3열은 0까지 줄 수 있다. 바닥을 두면 폭이 모자랄 때 격자가 통째로
        넘쳐 가로 스크롤이 생긴다.
      */}
      <div className="grid min-h-0 gap-3 lg:flex-1 lg:grid-cols-[24rem_24rem_minmax(0,1fr)]">
        <TopicsSection
          topics={week.topics}
          onOpen={(id) => recordView.mutate(id)}
          focusIndustry={focusIndustry}
          replay={replay}
        />

        {/*
          2열 — **고르는 목록과 그 결과가 한 열에 있다.** ①에서 종목을 누르면 바로 아래 ③이 그
          종목의 재무로 바뀌므로, 누른 자리와 바뀌는 자리 사이에서 눈이 열을 건너지 않는다.
        */}
        <div className="scrollbar-hidden flex min-h-0 flex-col gap-3 lg:overflow-y-auto">
          <PricesSection
            prices={prices}
            selectedId={selected?.company.id ?? null}
            onSelect={setSelectedId}
            focusIndustry={focusIndustry}
            focusCompanyId={focusCompanyId}
          />
          <MetricsSection
            company={selected?.company ?? null}
            row={focused}
            help={week.metricHelp}
            onSawHelp={() => setSawFin(true)}
          />
        </div>

        {/*
          3열 — 내가 할 일과 그래서 쥔 것이다. 거래창이 위, 포트폴리오가 아래다.

          ⚠️ **이 열도 스스로 스크롤한다.** 거래창은 줄어들 수 없는 높이를 갖는데, 1024×668처럼
          낮고 좁은 화면에서는 그것만으로 열을 거의 다 쓴다. 스크롤이 없으면 `overflow-hidden`이
          아래쪽을 잘라 **`매수하기`에 닿을 수 없었다**(실측).
        */}
        <div className="scrollbar-hidden flex min-h-0 flex-col gap-3 lg:overflow-y-auto">
          {/*
            ⚠️ **주문이 떠 있는 창에서 이 열로 내려왔다**(2026-09-19 오너 요청). 2026-09-17에
            떠 있는 창으로 올린 결정을 되돌린 것이다. 그때의 문제("`매매`를 누른 자리와 상자가
            선 자리가 멀다")는 상자가 **항상 같은 자리에 보이면서** 사라진다 — 누를 것이 없다.

            `key`가 종목 id인 것은 그대로다. 다른 종목을 고르면 방향·수량을 처음부터 세운다.
          */}
          <OrderSection
            key={selected?.company.id ?? "none"}
            sessionId={sessionId}
            weekNo={asOf.weekNo}
            company={selected?.company ?? null}
            tradable={tradable}
            saw={saw}
            onExecuted={setResult}
          />
          <PortfolioSection portfolio={week.portfolio} />
        </div>
      </div>

      {result && (
        <TradeResultDialog result={result} weekLabel={weekLabel} onClose={() => setResult(null)} />
      )}
    </div>
  );
}

/** 계약 업종 6개 중 이 목록에 실제로 나온 것만, 계약 순서 그대로. */
const ALL_INDUSTRIES = Object.keys(INDUSTRY_LABEL) as Industry[];

/**
 * 업종 필터 — 주가·토픽 두 목록이 같은 조작을 공유한다(FR-033-B).
 *
 * <p>서버가 이미 한 응답에 그 주 전부를 실어 보내므로(FR-033) 다시 조회하지 않고 배열만 거른다.
 *
 * <p><b>자르지 않는다</b>(2026-09-19). `더 보기`로 열 건씩 늘리던 것과, 그것을 창 높이로 정하던
 * 장치(`rowsForViewport`)를 함께 걷어냈다 — 두 목록이 이제 자기 카드 안에서 스크롤하므로 몇 건을
 * 펼지 고르는 일 자체가 없어졌다.
 *
 * <p>같은 이유로 `reveal`(지목한 줄까지 펼치기)도 사라졌다. 그 줄은 이미 목록에 있고, 보이는
 * 자리로 옮기는 일은 `PricesSection`이 스크롤로 한다.
 */
function useIndustryPage<T>(
  items: readonly T[],
  industryOf: (item: T) => string,
  /** 주소가 지목한 업종(009 FR-051). 사용자가 칩을 누르면 그때부터 화면 상태가 이긴다 */
  initialIndustry: Industry | null = null,
) {
  const [industry, setIndustry] = useState<Industry | null>(initialIndustry);

  const industries = useMemo(
    () => ALL_INDUSTRIES.filter((ind) => items.some((item) => industryOf(item) === ind)),
    [items, industryOf],
  );
  const page = useMemo(
    () => (industry === null ? items : items.filter((item) => industryOf(item) === industry)),
    [items, industry, industryOf],
  );

  return { industries, industry, select: setIndustry, page };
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
    <div className="mb-1.5 shrink-0 flex flex-wrap gap-1">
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

/**
 * ① 그 주의 주가 변화 — 보유 종목 + 그 주차 토픽에 연결된 종목. 한국·미국 둘 다 온다
 * (2026-09-17, FR-022 개정).
 *
 * <p><b>줄을 누르면 그 종목이 선택된다</b>(2026-09-19 오너 요청). ③ 참고 지표와 ⑤ 거래창이 그
 * 선택을 함께 본다. 그전에는 줄마다 `매매` 버튼이 따로 있어 주문 창을 띄웠고, ③을 고르는 조작은
 * 이름 글자에만 걸려 있었다 — 한 줄에 조작이 둘이었고 서로 다른 종목을 가리킬 수 있었다.
 *
 * <p><b>재무가 없는 종목도 고를 수 있다.</b> 그 종목도 거래할 수 있고, 골랐을 때 ③이 왜 비었는지
 * 말한다. 읽음말이 `재무 보기`에서 `고르기`로 바뀐 것도 같은 이유다 — 누르는 일이 ③만 바꾸던
 * 것에서 거래 대상까지 정하는 것으로 넓어졌다.
 *
 * <p>목록은 <b>카드 안에서 스크롤한다</b>. `더 보기`가 없으므로 그 주 전체가 여기 들어 있다.
 */
function PricesSection({
  prices,
  selectedId,
  onSelect,
  focusIndustry,
  focusCompanyId,
}: {
  prices: ReplayWeek["prices"];
  /** 지금 고른 종목. ③과 거래창이 같은 값을 본다 */
  selectedId: number | null;
  onSelect: (companyId: number) => void;
  /** 주소가 지목한 업종(FR-051) */
  focusIndustry: Industry | null;
  /** 주소가 지목한 종목(FR-052) */
  focusCompanyId: number | null;
}) {
  const filter = useIndustryPage(prices, (row) => row.company.industry, focusIndustry);

  /*
   * 이 주에 등락률이 있는 줄이 하나라도 있는가.
   *
   * **없으면 그 칸을 아예 두지 않는다**(2026-09-19 오너 요청). 1주차에는 직전 종가가 없어 모든
   * 줄이 비는데, 빈 칸을 폭만 남겨 두면 금액이 줄의 오른쪽 끝에서 64px 떨어져 뜬다. 한 줄이라도
   * 값이 있으면 칸을 유지한다 — 그때는 값이 있는 줄과 없는 줄의 오른쪽 끝이 맞아야 한다.
   *
   * 거른 뒤가 아니라 **받은 전체**로 판단한다. 업종을 바꿀 때마다 칸이 생겼다 사라지면 금액
   * 위치가 흔들린다.
   */
  const hasAnyChange = prices.some((row) => row.changePct !== null);

  /*
    ⚠️ **없는 종목이 오면 그 사실을 말한다.** 계약상 영향 종목은 이 목록(보유 + 그 주차 토픽
    연결 종목) 안에 있어야 하므로 이론상 일어나지 않지만, 주소는 사람이 고칠 수 있고 토픽이
    여러 주차에 걸쳐 있으면 다른 주차의 종목을 가리킬 수도 있다.

    조용히 아무 일도 일어나지 않게 두지 않는다 — 아무 반응이 없으면 사용자는 링크가 고장 난
    것으로 읽는다. 목록 자체는 그대로 보인다: 종목 하나를 못 찾았다고 그 주의 주가를 통째로
    가리는 것은 나쁜 거래다.
  */
  const missing =
    focusCompanyId !== null && !prices.some((row) => row.company.id === focusCompanyId);

  /*
    ⚠️ **주소가 지목한 줄을 보이는 자리로 옮긴다**(FR-052 · 2026-09-19).

    그전에는 `더 보기`로 그 줄까지 펼쳐서 보였는데, 목록이 카드 안에서 스크롤하게 되면서 펼칠
    것이 없어졌다. 줄은 이미 DOM에 있고 <b>보이는 자리에 없을 뿐</b>이라, 같은 목적을 스크롤로
    이룬다. 그 일을 하지 않으면 링크를 타고 온 사람에게는 아무 일도 일어나지 않은 것으로 보인다.

    첫 렌더 한 번만이다 — 이후 사용자가 다른 줄을 고르면 그 선택이 소유한다.
  */
  const revealRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    // jsdom에는 배치가 없어 이 메서드 자체가 없다 — 테스트에서 화면이 통째로 죽지 않게 한다.
    revealRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  return (
    <SectionCard title="① 이 주의 주가 변화" pad="sm" className="flex min-h-64 flex-1 flex-col">
      {missing && (
        <p className="mb-2 shrink-0 text-xs text-ink-dim" data-testid="focus-company-missing">
          찾으시는 종목이 이 주의 목록에 없습니다
        </p>
      )}
      {prices.length === 0 ? (
        <EmptyState message="이 주에 보여 줄 종목이 없습니다" />
      ) : (
        <>
          <IndustryFilterChips
            industries={filter.industries}
            selected={filter.industry}
            onSelect={filter.select}
          />
          {/*
            **한 종목이 한 줄이다** — 줄바꿈을 허용하지 않는다(2026-09-18). 이름만 `truncate`로
            줄고 나머지 칸은 폭을 지킨다. 숫자는 잘리면 안 된다.

            **누르는 것은 이름이다.** 줄 전체를 버튼으로 만들면 버튼의 읽음말이 이름·종가·등락률을
            이어 붙인 한 덩이가 되어 무엇을 하는 조작인지를 말하지 못한다(`AGENTS.md §6`). 이름
            칸이 남는 폭을 전부 받으므로 누를 자리는 줄의 대부분이다.
          */}
          <ul className="scrollbar-hidden min-h-0 flex-1 overflow-y-auto">
            {filter.page.map((row) => {
              const picked = selectedId === row.company.id;
              return (
                <li
                  key={row.company.id}
                  ref={row.company.id === focusCompanyId ? revealRef : undefined}
                  className={`flex items-center gap-x-2 border-b border-line-faint/30 py-1.5 last:border-0 ${
                    picked ? "bg-void-2" : ""
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={picked}
                    onClick={() => onSelect(row.company.id)}
                    aria-label={`${row.company.name} 고르기`}
                    className={`min-w-0 flex-1 truncate rounded text-left text-sm font-semibold underline-offset-4 hover:underline ${
                      picked ? "text-neon-blue underline" : "text-ink"
                    }`}
                  >
                    {row.company.name}
                  </button>
                  {row.held && <Badge tone="soft">보유</Badge>}
                  {/*
                    **체결일은 줄에 없다**(2026-09-19 오너 요청). 그 주 안의 날짜라 같은 주차에서는
                    대부분 같은 값이고, 기준 시점은 머리 상자의 배지가 이미 말한다.

                    금액은 폭을 고정해 오른쪽 끝을 맞춘다 — 그래야 `₩116,065`와 `$8.68`의 오른쪽
                    끝이 한 줄에 서고, 위아래로 훑을 때 자릿수가 눈에 들어온다.
                  */}
                  <span className="num w-24 shrink-0 text-right text-sm text-ink">
                    {price(row.closeLocal, row.company.currency)}
                  </span>
                  {/*
                    ⚠️ **등락률이 없으면 칸을 비운다**(2026-09-19 오너 요청). `AGENTS.md §3`은 없는
                    값에 `—`를 놓으라고 하는데, 이 목록에서는 "이 종목만 값이 없다"를 말하지 못하고
                    같은 기호를 열 개 세우는 일이 된다.

                    폭(`w-16`)은 그대로 둔다 — 값이 있는 줄과 없는 줄이 섞일 때 숫자 오른쪽 끝이
                    어긋나면 두 열을 눈으로 견줄 수 없다. 다만 **한 줄도 값이 없으면 칸 자체를
                    두지 않는다**(`hasAnyChange`). 그래야 금액이 줄의 오른쪽 끝에 붙는다.
                  */}
                  {hasAnyChange && (
                    <span
                      className={`num w-16 shrink-0 text-right text-sm ${
                        row.changePct === null ? "text-ink-dim" : pctTone(row.changePct)
                      }`}
                    >
                      {row.changePct === null ? "" : formatSignedPct(row.changePct)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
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
  focusIndustry,
  replay,
}: {
  topics: readonly ReplayWeekTopic[];
  onOpen: (topicId: number) => void;
  /** 주소가 지목한 업종(FR-051) — 업종 칩이 가리키는 것은 ①과 ② 둘 다다 */
  focusIndustry: Industry | null;
  /** 여는 토픽 상세에 실어 보낼 세션 맥락(FR-050~053) */
  replay: ReplayLinkContext;
}) {
  const filter = useIndustryPage(topics, (topic) => topic.industry, focusIndustry);

  return (
    <SectionCard title="② 이 주에 발생한 토픽" pad="sm" className="flex min-h-0 flex-col">
      {topics.length === 0 ? (
        <EmptyState message="이 주에 발생한 토픽이 없습니다" />
      ) : (
        <>
          <IndustryFilterChips
            industries={filter.industries}
            selected={filter.industry}
            onSelect={filter.select}
          />
          {/*
            **한 토픽이 두 줄이다** — 배지·날짜·기사 수가 윗줄, 제목이 아랫줄 (2026-09-18).
            기사 수가 자기 줄을 갖고 있었는데, 그 한 줄이 목록 다섯 건에서 100px가 되어 아래
            구획을 화면 밖으로 밀었다. 배지 줄에 남는 폭이 있으므로 거기로 옮긴다.

            **제목은 줄이지 않는다.** 이 화면에서 사람이 실제로 읽는 유일한 문장이라
            `truncate`로 잘라 버리면 목록의 값이 사라진다. 긴 제목은 두 줄이 되고, 그만큼
            구획이 자란다.
          */}
          <ul className="scrollbar-hidden min-h-0 flex-1 overflow-y-auto">
            {filter.page.map((topic) => (
              <li key={topic.id} className="border-b border-line-faint/30 last:border-0">
                <Link
                  href={replayTopicHref(replay, topic.id)}
                  onClick={() => onOpen(topic.id)}
                  /*
                    줄 사이에 숨 쉴 자리를 둔다(2026-09-19 오너 요청). `py-1`이던 동안에는 토픽
                    열 건이 한 덩어리로 보여 어디서 한 건이 끝나는지 눈으로 끊기 어려웠다.
                  */
                  className="flex w-full flex-col gap-1 rounded-lg py-2 transition-colors hover:bg-void-2"
                >
                  <span className="flex flex-wrap items-center gap-1">
                    {/* 줄 전체가 링크라 업종 배지는 링크가 아니다(앵커 중첩 금지, AGENTS.md §8) */}
                    <IndustryBadge industry={topic.industry} link={false} />
                    <DirectionBadge direction={topic.direction} />
                    <ImpactBadge impact={topic.impact} />
                    <span className="num text-xs text-ink-faint">{topic.occurredOn}</span>
                    <span className="num text-xs text-ink-faint">기사 {topic.articleCount}건</span>
                    {topic.viewed && <Badge tone="outline">열어 봄</Badge>}
                  </span>
                  <span className="text-sm font-semibold text-ink">{topic.title}</span>
                </Link>
              </li>
            ))}
          </ul>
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
  company,
  row,
  help,
  onSawHelp,
}: {
  /** ① 목록에서 고른 종목. 그 주에 보여 줄 종목이 없으면 `null`이다 */
  company: CompanyRef | null;
  /**
   * 고른 종목의 그 주차 재무. **`null`일 수 있다** — 그 종목의 공시 자료가 아직 없는 경우다.
   *
   * <p>2026-09-19 전에는 이 값이 `null`인 상태가 드물었다. ①에서 재무가 있는 줄만 고를 수
   * 있었기 때문이다. 이제 모든 줄을 고를 수 있으므로(거래 대상을 함께 정한다) 흔한 상태가 됐다.
   */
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
    <SectionCard title="③ 최신 공시 재무 (참고 지표)" pad="sm" className="shrink-0">
      {company === null ? (
        <p className="text-sm text-ink-faint">고를 종목이 없습니다</p>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-ink">{company.name}</span>
            <span className="text-xs text-ink-faint">{industryLabel(company.industry)}</span>
            {/* 그 주차 종료일이다 — 이 종목이 그날 공시했다는 뜻이 아니다(`as_of_on` = 공시일 상한) */}
            {row !== null && (
              <span className="num ml-auto text-xs text-ink-faint">기준 {row.asOfOn}</span>
            )}
          </p>
          {hasFinancials(row ?? undefined) ? (
            <p className="mt-1 text-xs text-ink-faint">
              ① 목록에서 종목을 누르면 그 종목의 재무가 여기 펼쳐집니다.
            </p>
          ) : (
            /*
              값이 하나도 없다 — 업종 비교의 문제가 아니라 **이 종목의 공시 자료가 없는** 것이다
              (S15P21E103-280). 문구는 `screens.md §7`이 정한 것을 쓴다. 일곱 자리와 설명(ⓘ)은
              그대로 남긴다 — 지표가 무엇인지는 자료가 없어도 읽을 수 있어야 한다(헌법 II).

              ⚠️ **재무 자체가 오지 않은 종목도 여기로 온다**(2026-09-19). 그전에는 그 경우 카드가
              한 줄로 접혀 일곱 자리와 ⓘ가 통째로 사라졌는데, 모든 줄을 고를 수 있게 되면서 그
              상태가 흔해졌다. 같은 규칙을 그 자리에도 적용한다.
            */
            <p className="mt-2 text-sm text-ink-faint">공시 자료 없음</p>
          )}

          {/*
            **일곱 자리가 한 줄에 선다**(2026-09-18). 3~4열이면 두 줄로 접혀 이 구획 혼자
            ④보다 높아지고, 격자 아래 칸의 높이는 둘 중 큰 쪽이 정하므로 그만큼 화면이
            길어진다. 좁은 화면에서는 여전히 네 열로 접힌다 — 그때는 구획이 세로로 하나씩
            서므로 폭이 넉넉하다.

            자리 수는 그대로 일곱이다(S15P21E103-276·280). 줄어든 것은 칸 사이 여백뿐이다.
          */}
          {/*
            **네 열로 접는다**(2026-09-19). 2026-09-18에 일곱 자리를 한 줄로 폈는데, 그때는 이
            구획이 격자의 절반 폭(약 660px)이었다. 세 열 배치에서 이 칸의 폭은 `24rem`이라
            일곱 열을 세우면 라벨이 `영...`·`현...`으로 잘린다.

            자리 수는 그대로 일곱이다(S15P21E103-276·280). 두 줄로 접히는 것뿐이다.
          */}
          <dl className="mt-2 grid grid-cols-4 gap-x-2 gap-y-1.5">
            {METRICS.map((m) => {
              const value = row?.values[m.key] ?? null;
              const stat = row?.industry[m.key] ?? { average: null, count: 0 };
              const prev = row?.prev?.[m.key] ?? null;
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
  /* 비중이 큰 것부터 — 위에서 아래로 읽으면 무엇이 내 회차를 움직이는지가 먼저 보인다. */
  const positions = useMemo(
    () => [...portfolio.positions].sort((a, b) => b.weightPct - a.weightPct),
    [portfolio.positions],
  );

  return (
    <SectionCard
      title="④ 내 포트폴리오 변화"
      pad="sm"
      /*
        ⚠️ **숫자로 된 최소 높이를 주지 않는다**(2026-09-19 실측). `min-h-*`를 주면 flex의 기본값
        `min-height: auto`를 덮어써서 **카드가 내용보다 작아질 수 있게** 되고, `Surface`에는
        `overflow` 규칙이 없으므로 그만큼이 테두리 밖으로 흘러나온다 — 1366×668에서 104px,
        1280×668에서 255px이 밖에 있었다.

        `flex-1`만 두면 최소 높이가 내용에서 나온다. 열이 좁아 그만큼도 못 줄 때는 **열의
        스크롤**이 받는다. 잘라 없애지 않는다.
      */
      className="flex flex-1 flex-col"
    >
      {/* 요약 넷은 줄어들지 않는다 — 줄어드는 자리는 아래 목록이다. */}
      <dl className="flex shrink-0 flex-wrap gap-x-4 gap-y-0.5 text-sm">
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

      <h3 className="mt-2 mb-1 shrink-0 text-xs font-semibold text-ink-faint">보유 종목</h3>
      {/*
        ⚠️ **보유가 있든 없든 같은 상자다**(2026-09-19 오너 요청). 줄어들 수 있고, 넘치면 그 안에서
        스크롤한다. 그전에는 빈 상태만 상자 밖에 있어서 카드가 눌릴 때 문구가 테두리 밖으로
        밀려났다.

        `pb-2`는 바닥에서 숨 쉴 자리다. 카드 패딩을 키우면 목록이 그만큼 짧아지므로 **스크롤되는
        안쪽**에 준다.
      */}
      <div className="scrollbar-hidden min-h-10 flex-1 overflow-y-auto pb-2">
        {positions.length === 0 ? (
          // 문구는 `screens.md §7`이 정한 것을 쓴다 — 0주·₩0으로 채우지 않는다.
          <EmptyState message="아직 보유한 종목이 없습니다." />
        ) : (
          /* ① 주가 목록과 같은 한 줄 규칙이다 — 줄바꿈 없이, 이름만 줄어든다. */
          <ul>
            {positions.map((pos) => (
              <li
                key={pos.company.id}
                className="flex items-center gap-x-2 border-b border-line-faint/30 py-1.5 last:border-0"
              >
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                  {pos.company.name}
                </span>
                <span className="num hidden shrink-0 text-xs text-ink-dim sm:inline">
                  비중 {formatPct(pos.weightPct)}
                </span>
                <span className="num shrink-0 text-xs text-ink-dim">{pos.qty}주</span>
                <span className="num shrink-0 text-sm text-ink">{formatKrw(pos.valueKrw)}</span>
                <span className={`num w-16 shrink-0 text-right text-sm ${pctTone(pos.pnlPct)}`}>
                  {formatSignedPct(pos.pnlPct)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}

/**
 * ⑤ 거래창 — **고른 종목을 그 자리에서 사고판다** (2026-09-19 오너 요청).
 *
 * <p>2026-09-17에 떠 있는 창으로 올렸던 것을 이 열로 내렸다. 그때의 문제는 <i>"`매매`를 누른
 * 자리와 상자가 선 자리가 멀어 눌러 놓고 찾아 내려가야 한다"</i>였는데, 상자가 <b>언제나 같은
 * 자리에 보이면</b> 누를 것이 없으므로 그 거리도 없다. 줄마다 있던 `매매` 버튼도 함께 사라졌다.
 *
 * <p>거래 대상은 ① 목록에서 고른 종목이고 ③ 참고 지표와 같은 값이다. 종목을 바꾸면 부르는 쪽이
 * `key`로 상자를 새로 세워 방향·수량이 처음으로 돌아간다.
 *
 * <p>거래일이 없는 주차에는 조작 대신 사유를 적는다(FR-030). 그전에는 ① 목록 위에 적혀 있었는데,
 * 매매를 못 한다는 말이 서는 자리는 매매하는 자리다.
 */
function OrderSection({
  sessionId,
  weekNo,
  company,
  tradable,
  saw,
  onExecuted,
}: {
  sessionId: number;
  weekNo: number;
  /** ① 목록에서 고른 종목. 그 주에 보여 줄 종목이 없으면 `null`이다 */
  company: CompanyRef | null;
  tradable: boolean;
  saw: Saw;
  onExecuted: (result: OrderResult) => void;
}) {
  return (
    <SectionCard title="⑤ 거래" pad="sm" className="shrink-0">
      {company === null ? (
        <p className="text-sm text-ink-faint">고를 종목이 없습니다</p>
      ) : !tradable ? (
        <p className="text-sm text-ink-faint">{NOT_TRADABLE_MESSAGE}</p>
      ) : (
        <>
          <p className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-semibold text-ink">{company.name}</span>
            <span className="text-xs text-ink-faint">{industryLabel(company.industry)}</span>
          </p>
          <ReplayOrderBox
            sessionId={sessionId}
            weekNo={weekNo}
            company={company}
            saw={saw}
            onExecuted={onExecuted}
          />
        </>
      )}
    </SectionCard>
  );
}

function ScreenSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-3 lg:replay-viewport-h">
      <span className="sr-only">주차 화면을 불러오는 중</span>
      <Skeleton radius="lg" className="h-20 shrink-0" />
      <div className="grid min-h-0 gap-3 lg:flex-1 lg:grid-cols-[24rem_24rem_minmax(0,1fr)]">
        <Skeleton radius="lg" className="h-64 lg:h-auto" />
        <div className="flex min-h-0 flex-col gap-3">
          <Skeleton radius="lg" className="h-48 lg:flex-1" />
          <Skeleton radius="lg" className="h-32 shrink-0" />
        </div>
        <div className="flex min-h-0 flex-col gap-3">
          <Skeleton radius="lg" className="h-48 shrink-0" />
          <Skeleton radius="lg" className="h-40 lg:flex-1" />
        </div>
      </div>
    </div>
  );
}
