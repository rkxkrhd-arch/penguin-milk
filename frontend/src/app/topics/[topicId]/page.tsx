"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, type ReactNode } from "react";
import { ApiError } from "@/api/client";
import { AffectedStockChip } from "@/components/news/AffectedStockChip";
import { ArticleGroup } from "@/components/news/ArticleGroup";
import { KeywordChip } from "@/components/news/KeywordChip";
import { DirectionBadge, ImpactBadge, IndustryBadge } from "@/components/news/badges";
import { RetryCard } from "@/components/shell/RetryCard";
import { SUMMARY_PENDING_MESSAGE, SummaryPendingBadge } from "@/components/shell/SummaryPending";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useTopicReport } from "@/lib/news";
import { useReplayLinkContext } from "@/lib/replay";
import { replaySessionHref, type ReplayLinkContext } from "@/lib/routes";
import { markScreenReady, SCREEN_ENTRY } from "@/lib/perf";

/**
 * 토픽 레포트 — S3 (T058~T060 · FR-012~017).
 *
 * **주소만으로 열리는 것이 FR-017의 요구다.** 002 관련 뉴스와 006 검색 결과가
 * 이 경로(`/topics/{id}`)로 들어온다 — 브리핑 패널을 거쳐야만 볼 수 있게 만들면
 * 그 진입로가 전부 막힌다.
 *
 * 페이지가 직접 조립한다. 별도 `TopicReportView`를 두지 않는다 — 이 화면에서만 쓰는
 * 레이아웃이라 컴포넌트로 뺄 이유가 없다(`AGENTS.md §10`).
 *
 * <h2>`?replay={sessionId}` — 세션 안에서 열렸다는 표시 (009 FR-050~053)</h2>
 * 과거 모의투자에서 이 화면을 열면 칩 셋(업종·키워드·영향 종목)이 <b>세션 밖 현 시점
 * 화면으로 나갔다</b>(S15P21E103-282). `3주차 · 2020-06-20 기준` 배지를 보다가 2026년 시세를
 * 보게 되는 것이 그 증상이다.
 *
 * <p><b>세션 전용 경로를 만들지 않았다.</b> 위에 적힌 대로 이 화면은 주소만으로 열려야 하고
 * 직접 조립한 158줄이라, 경로를 나누면 두 벌이 되어 한쪽만 고치는 날이 온다. 쿼리 하나로
 * 맥락을 나르고 <b>쿼리가 없으면 지금과 똑같이 동작한다</b>(FR-050).
 */
export default function TopicReportPage({
  params,
}: {
  params: Promise<{ topicId: string }>;
}) {
  /*
    `useSearchParams`가 Suspense 경계를 요구한다. 경계가 없으면 이 라우트 전체가 CSR로
    내려간다(`app/search/page.tsx`가 같은 이유로 같은 모양이다).
  */
  return (
    <Suspense fallback={null}>
      <TopicReportRoute params={params} />
    </Suspense>
  );
}

/**
 * 화면 첫 줄의 나가는 길과 본문 폭 — **네 갈래(404·실패·조회 중·레포트)가 같은 틀을 쓴다.**
 *
 * <p><b>`history`다.</b> 이 화면은 들어오는 문이 하나가 아니다 — 002 관련 뉴스·겹침 캡션,
 * 005 토픽 카드·오늘의 헤드라인, 006 검색 결과, 004 내가 본 토픽·주문 목록이 모두 같은
 * `/topics/{id}`로 들어온다(FR-017). 목적지를 하나로 못 박으면 검색에서 온 사람이 뉴스로
 * 떨어진다. 지갑·내 포트폴리오가 같은 이유로 같은 선택을 했다(`ui/BackLink` 주석).
 *
 * <p><b>조회 중·실패·404에도 붙인다.</b> 나갈 길이 가장 필요한 순간이 그때다. 레포트가
 * 그려진 뒤에만 붙이면 없는 토픽을 연 사람에게는 나갈 길이 없다 — 내 포트폴리오가
 * *"로딩·실패 때 나갈 길이 가장 필요하다"*고 적어 둔 것과 같은 판단이다.
 *
 * <p><b>돌아갈 자리가 없을 때 갈 곳이 세션 여부로 갈린다.</b> 세션 안에서 열린 레포트
 * (`?replay=`)를 `/news`로 내보내면 `3주차 · 2020-06-20 기준`을 보던 사람이 현 시점 화면에
 * 서게 된다 — 칩 셋이 이미 막아 둔 것과 같은 새는 자리다(FR-050). 그래서 그때는 그 회차로
 * 돌아간다.
 */
function TopicFrame({ replay, children }: { replay: ReplayLinkContext | null; children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-4 py-8">
      {/*
        여백을 링크 밖에서 준다. `BackLink`는 자기 클래스를 스스로 갖고(`ui/BackLink` 주석)
        `className`을 받지 않는다 — 화면마다 다른 간격을 그 컴포넌트에 들이면 네 화면의
        나가는 길이 조금씩 달라진다. 이 화면만 본문과의 사이를 더 띄운다.
      */}
      <div className="mb-8">
        <BackLink href={replay ? replaySessionHref(replay.sessionId) : "/news"} history>
          뒤로가기
        </BackLink>
      </div>
      {children}
    </div>
  );
}

function TopicReportRoute({ params }: { params: Promise<{ topicId: string }> }) {
  const { topicId } = use(params);
  /*
    주소의 세션 번호를 서버가 아는 "지금 내 세션"과 대조해 믿을 수 있는 값만 남긴다.
    남의 번호를 손으로 넣었거나 이미 끝난 회차면 `null`이고, 그때 칩은 지금처럼 현 시점
    화면으로 간다 — 그것이 맞는 동작이다(FR-050).
  */
  const replay = useReplayLinkContext(useSearchParams().get("replay"));
  const parsed = Number(topicId);
  const report = useTopicReport(Number.isFinite(parsed) ? parsed : null);

  /*
   * 레포트를 그린 순간을 잰다(S15P21E103-226).
   *
   * ⚠️ **아래 조기 반환보다 위에 있어야 한다.** 404·503·조회 중 셋이 각각 `return`하므로,
   * 이 훅이 그 아래에 있으면 렌더마다 훅 수가 달라져 React가 깨진다.
   *
   * 없는 토픽(404)에서는 기록하지 않는다 — 그 화면은 데이터를 그리는 화면이 아니다.
   */
  const drawn = report.data !== undefined;
  useEffect(() => {
    if (drawn) markScreenReady(SCREEN_ENTRY.topic);
  }, [drawn]);

  /*
   * **404와 503을 다르게 그린다** (T060 · 001 FR-029).
   *
   * - 404 = 없는 토픽(또는 업종 라벨이 없어 열 수 없는 토픽) → 다시 시도할 이유가 없다
   * - 503 = 지금 못 읽는다 → RetryCard로 다시 시도한다
   *
   * 둘을 뭉개면 사용자가 다시 시도할 이유를 잃는다. 계약에 `503`이 없던 동안에는
   * 이 분기를 만들 타입 근거가 없었다(contracts/README.md 정정 ①).
   */
  const error = report.error instanceof ApiError ? report.error : null;

  if (error?.status === 404) {
    return (
      <TopicFrame replay={replay}>
        {/*
          `뉴스로 돌아가기`를 위의 `뒤로가기`와 함께 남긴다. 둘은 같은 것이 아니다 — 주소로
          직접 열었거나 새 탭으로 연 사람에게는 돌아갈 자리가 없어 `뒤로가기`도 `/news`로 가는데,
          그 사람에게는 어디로 가는지 이름이 붙은 길이 하나 있는 편이 낫다.
        */}
        <EmptyState
          message="이 토픽을 찾을 수 없습니다"
          className="py-8"
          actions={
            <Link href="/news" className="text-sm text-neon-blue hover:underline">
              뉴스로 돌아가기
            </Link>
          }
        />
      </TopicFrame>
    );
  }

  if (error) {
    // RetryCard가 문구를 소유한다 — 화면이 다시 쓰지 않는다(AGENTS.md §3).
    return (
      <TopicFrame replay={replay}>
        <RetryCard onRetry={() => void report.refetch()} />
      </TopicFrame>
    );
  }

  if (report.isPending || !report.data) {
    return (
      <TopicFrame replay={replay}>
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </TopicFrame>
    );
  }

  const r = report.data;

  return (
    <TopicFrame replay={replay}>
      <article className="flex flex-col gap-6">
        <header className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <IndustryBadge industry={r.industry} replay={replay} />
            <DirectionBadge direction={r.direction} />
            <ImpactBadge impact={r.impact} />
            {r.fallback && <SummaryPendingBadge />}
            <span className="num ml-auto text-xs text-ink-faint">{r.date}</span>
          </div>

          <h1 className="font-display text-2xl leading-snug font-bold text-ink">{r.title}</h1>

          <div className="flex items-center gap-2 text-sm text-ink-dim">
            <span>{r.country.name}</span>
          </div>
        </header>

        {/*
          폴백(`fallback=true`)이면 제목은 대표 키워드 나열이고 요약은 없다 — 배치가 제목을 못
          만든 것뿐이고 기사는 정상이다(FR-015). 그 자리를 비워 두지 않고 상태를 한 문장으로
          말한다. 왜 그렇게 바꿨는지와 문구는 `shell/SummaryPending`이 갖는다(S15P21E103-184).
        */}
        {r.fallback ? (
          <p className="text-sm leading-relaxed text-ink-dim">{SUMMARY_PENDING_MESSAGE}</p>
        ) : (
          r.summary && <p className="text-sm leading-relaxed text-ink">{r.summary}</p>
        )}

        {r.keywords.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-bold text-ink-dim">대표 키워드</h2>
            <div className="flex flex-wrap gap-1">
              {r.keywords.map((k) => (
                <KeywordChip key={k.id} term={k.term} replay={replay} />
              ))}
            </div>
          </section>
        )}

        {r.companies.length > 0 && (
          <section data-tour="affected" className="flex flex-col gap-2">
            <h2 className="text-sm font-bold text-ink-dim">영향 종목</h2>
            <div className="flex flex-wrap gap-1.5">
              {r.companies.map((c) => (
                <AffectedStockChip key={c.company.id} item={c} replay={replay} />
              ))}
            </div>
          </section>
        )}

        {r.articleGroups.length > 0 && (
          <section className="flex flex-col gap-5">
            <h2 className="text-sm font-bold text-ink-dim">근거 기사</h2>
            {r.articleGroups.map((g) => (
              <ArticleGroup key={g.country ?? "unknown"} group={g} />
            ))}
            {/* FR-013 — 본문을 싣지 않는 이유를 사용자에게 한 줄로 알린다. */}
            <p className="text-xs text-ink-faint">기사 전문은 원문 매체에서 확인하세요</p>
          </section>
        )}
      </article>
    </TopicFrame>
  );
}
