"use client";

import Link from "next/link";
import { use, useEffect } from "react";
import { ApiError } from "@/api/client";
import { AffectedStockChip } from "@/components/news/AffectedStockChip";
import { ArticleGroup } from "@/components/news/ArticleGroup";
import { KeywordChip } from "@/components/news/KeywordChip";
import { DirectionBadge, ImpactBadge, IndustryBadge } from "@/components/news/badges";
import { RetryCard } from "@/components/shell/RetryCard";
import { SUMMARY_PENDING_MESSAGE, SummaryPendingBadge } from "@/components/shell/SummaryPending";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useTopicReport } from "@/lib/news";
import { markScreenReady, SCREEN_ENTRY } from "@/lib/perf";

/**
 * 토픽 레포트 — S3 (T058~T060 · FR-012~017).
 *
 * **주소만으로 열리는 것이 FR-017의 요구다.** 002 차트 핀·관련 뉴스와 006 검색 결과가
 * 이 경로(`/topics/{id}`)로 들어온다 — 브리핑 패널을 거쳐야만 볼 수 있게 만들면
 * 그 진입로가 전부 막힌다.
 *
 * 페이지가 직접 조립한다. 별도 `TopicReportView`를 두지 않는다 — 이 화면에서만 쓰는
 * 레이아웃이라 컴포넌트로 뺄 이유가 없다(`AGENTS.md §10`).
 */
export default function TopicReportPage({
  params,
}: {
  params: Promise<{ topicId: string }>;
}) {
  const { topicId } = use(params);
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
      <EmptyState
        message="이 토픽을 찾을 수 없습니다"
        className="mx-auto max-w-[720px] py-16"
        actions={
          <Link href="/news" className="text-sm text-neon-blue hover:underline">
            뉴스로 돌아가기
          </Link>
        }
      />
    );
  }

  if (error) {
    // RetryCard가 문구를 소유한다 — 화면이 다시 쓰지 않는다(AGENTS.md §3).
    return (
      <div className="mx-auto max-w-[720px] py-10">
        <RetryCard onRetry={() => void report.refetch()} />
      </div>
    );
  }

  if (report.isPending || !report.data) {
    return (
      <div className="mx-auto flex max-w-[720px] flex-col gap-4 py-10">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  const r = report.data;

  return (
    <article className="mx-auto flex max-w-[720px] flex-col gap-6 py-8">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <IndustryBadge industry={r.industry} />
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
              <KeywordChip key={k.id} term={k.term} />
            ))}
          </div>
        </section>
      )}

      {r.companies.length > 0 && (
        <section data-tour="affected" className="flex flex-col gap-2">
          <h2 className="text-sm font-bold text-ink-dim">영향 종목</h2>
          <div className="flex flex-wrap gap-1.5">
            {r.companies.map((c) => (
              <AffectedStockChip key={c.company.id} item={c} />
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
  );
}
