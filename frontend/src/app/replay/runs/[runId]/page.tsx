"use client";

import { useParams } from "next/navigation";
import { ApiError } from "@/api/client";
import { Commentary } from "@/components/replay/Commentary";
import { DecisionTimeline } from "@/components/replay/DecisionTimeline";
import { ReplayDisclaimer } from "@/components/replay/ReplayDisclaimer";
import { Scorecard } from "@/components/replay/Scorecard";
import { AreaState } from "@/components/shell/AreaState";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { useReplayScorecard } from "@/lib/replay";
import { replayHref } from "@/lib/routes";
import { useAuth } from "@/lib/session";

/**
 * 회차 채점표 (009 FR-043~FR-049-A · S81~S83).
 *
 * <p><b>해설은 이 화면에만 있다</b>(FR-049-A · SC-018). `Commentary`를 부르는 곳이 여기 하나다.
 * 순위·등수는 어디에도 없다(FR-048). 본인 회차만 조회된다(헌법 VII) — 남의 것은 404다.
 *
 * <p>아직 진행 중인 회차는 409다 — 채점은 종료 뒤에만. 그때는 다시 시도 버튼이 아니라(몇 번 눌러도
 * 같다) 진행 화면으로 가는 길을 내준다.
 */
export default function ReplayScorecardPage() {
  return (
    <RequireAuth>
      <ScorecardScreen />
    </RequireAuth>
  );
}

function ScorecardScreen() {
  const params = useParams<{ runId: string }>();
  const runId = params.runId;
  const { nicknameConfirmed } = useAuth();
  const { data, isPending, error, refetch } = useReplayScorecard(runId, nicknameConfirmed);

  const status = error instanceof ApiError ? error.status : null;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <BackLink href={replayHref()}>과거 모의투자로</BackLink>

      {status === 404 || status === 409 ? (
        <Surface radius="lg" pad="xl">
          <EmptyState
            message={status === 404 ? "찾을 수 없는 회차입니다" : "아직 진행 중인 회차입니다"}
            hint={status === 409 ? "채점은 회차를 마친 뒤에 볼 수 있습니다." : undefined}
          />
        </Surface>
      ) : (
        <AreaState
          isPending={isPending}
          error={error}
          hasData={data !== undefined}
          onRetry={() => void refetch()}
          skeleton={<PageSkeleton />}
        >
          {data && (
            <>
              <Scorecard scorecard={data} />
              <DecisionTimeline timeline={data.timeline} />
              <Commentary commentary={data.commentary} />
            </>
          )}
        </AreaState>
      )}

      <ReplayDisclaimer />
    </section>
  );
}

function PageSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">채점표를 불러오는 중</span>
      <Skeleton radius="lg" className="h-56" />
      <Skeleton radius="lg" className="h-40" />
      <Skeleton radius="lg" className="h-32" />
    </div>
  );
}
