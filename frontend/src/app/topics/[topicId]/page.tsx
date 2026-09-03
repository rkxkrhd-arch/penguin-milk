"use client";

import Link from "next/link";
import { use } from "react";
import { ApiError } from "@/api/client";
import { AffectedStockChip } from "@/components/news/AffectedStockChip";
import { ArticleGroup } from "@/components/news/ArticleGroup";
import { KeywordChip } from "@/components/news/KeywordChip";
import { DirectionBadge, ImpactBadge, IndustryBadge } from "@/components/news/badges";
import { ViewOnlyBadge } from "@/components/news/ViewOnlyBadge";
import { RetryCard } from "@/components/shell/RetryCard";
import { Skeleton } from "@/components/stock/Skeleton";
import { useTopicReport } from "@/lib/news";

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
      <div className="mx-auto flex max-w-[720px] flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-ink-dim">이 토픽을 찾을 수 없습니다</p>
        <Link href="/" className="text-sm text-neon-blue hover:underline">
          뉴스로 돌아가기
        </Link>
      </div>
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
          <span className="num ml-auto text-xs text-ink-faint">{r.date}</span>
        </div>

        <h1 className="font-display text-2xl leading-snug font-bold text-ink">{r.title}</h1>

        <div className="flex items-center gap-2 text-sm text-ink-dim">
          <span>{r.country.name}</span>
          {r.country.viewOnly && <ViewOnlyBadge />}
        </div>
      </header>

      {/*
        T059 — 폴백이면 **요약 영역을 통째로 생략한다.** `요약 없음` 같은 자리표시를 두면
        오류처럼 보이는데, 사실은 배치가 제목을 못 만든 것뿐이고 기사는 정상이다(FR-015).
      */}
      {!r.fallback && r.summary && (
        <p className="text-sm leading-relaxed text-ink">{r.summary}</p>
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
        <section className="flex flex-col gap-2">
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
