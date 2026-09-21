"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ReplayRun, ReplaySession, ScenarioPreset } from "@/api/replay";
import { AreaState } from "@/components/shell/AreaState";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { DataRow } from "@/components/ui/Row";
import { Skeleton } from "@/components/ui/Skeleton";
import { SectionCard, Surface } from "@/components/ui/Surface";
import { formatYmd } from "@/lib/format";
import {
  existingSessionIdOf,
  useCurrentSession,
  useFinishSession,
  useReplayPresets,
  useReplayRuns,
  useStartSession,
} from "@/lib/replay";
import { replayScorecardHref, replaySessionHref } from "@/lib/routes";
import { useAuth } from "@/lib/session";
import { useRequireLogin } from "@/lib/useRequireLogin";
import { TOUR_SCENARIOS } from "@/lib/tutorial/steps";

/**
 * 시나리오 선택 화면의 몸통 (009 FR-019·FR-020·FR-027 · S42).
 *
 * <p><b>카드 목록이다 — 10년 타임라인과 히트맵은 만들지 않는다.</b> `tasks-serving.md` S35·S42가
 * "타임라인 + 히트맵"을 적어 두었지만 `spec.md` FR-019가 명시적으로 금지한다: *"시나리오가 셋이면
 * 고를 것을 찾는 문제가 아니라 무엇인지 아는 문제이고, 히트맵이 덮을 구간의 대부분은 뉴스가 없어
 * 빈 채로 그려진다."* 스펙과 태스크가 갈리면 스펙이 이긴다(헌법 I · AGENTS.md "AI에게"). 태스크
 * 쪽 정정이 필요하다.
 *
 * <p><b>진행 중인 회차가 있으면 새로 시작하지 않는다</b>(FR-027). 사용자당 하나이고, 시작 버튼을
 * 누르면 먼저 "종료하고 시작할까요"를 묻는다 — 답하기 전에는 `POST /sessions`가 나가지 않는다.
 * 화면이 세션이 없다고 알고 있었는데 서버가 409로 답하는 경우(다른 탭에서 시작했다)도 같은 물음으로
 * 받는다. 어느 세션을 끝낼지는 409의 `details.sessionId`가 말한다.
 *
 * <p>기간은 `YYYY.MM.DD ~ YYYY.MM.DD`(`formatYmd`)다 — 화면에 보이는 날짜도 `lib/format`을 지난다.
 */
export function ScenarioList() {
  const { nicknameConfirmed } = useAuth();
  /*
   * ⚠️ **시나리오 카드만 로그인 없이 받는다**(2026-09-21 오너 요청 · `app/replay/page.tsx`).
   * 계약에서 이 경로 하나가 `security: []`이고 나머지 replay 경로는 그대로 보호된다.
   *
   * 아래 둘은 **남의 것을 보여 줄 수 없는 조회**라 로그인한 사람에게만 나간다. 조건 없이 부르면
   * 아무것도 누르지 않은 방문자에게 403이 나고, `client.ts`가 그것을 받아 로그인 다이얼로그를
   * 띄운다 — FR-007이 막는 바로 그 화면이다(`AGENTS.md §4`).
   */
  const presets = useReplayPresets(true);
  const current = useCurrentSession(nicknameConfirmed);
  const runs = useReplayRuns(nicknameConfirmed);

  return (
    <div className="flex flex-col gap-5">
      {current.data && (
        <CurrentSessionCard
          session={current.data}
          preset={presets.data?.items.find((p) => p.id === current.data?.presetId)}
        />
      )}

      {/*
        화면 안내의 마지막 단계가 가리키는 자리 (001 FR-043b).

        ⚠️ **카드 목록이 아니라 이 껍데기가 앵커를 든다.** 랭킹에서 넘어오면 프리셋 조회가
        아직 돌고 있어 `AreaState`가 스켈레톤을 그리는데, 앵커를 카드 목록에 두면 **그 순간
        가리킬 것이 없다.** 오버레이의 탐색 루프는 몇 프레임만 찾아보고 포기하므로
        (`SEEK_FRAMES`), 목록이 그려질 즈음에는 이미 딤까지 걷고 사라진 뒤다 — 안내가
        6단계에서 조용히 끊긴다(2026-09-21 실측).

        조회 상태와 무관하게 서 있는 이 자리에 두면 스켈레톤이 카드로 바뀌는 동안 빛이
        그대로 남고, 대상이 자라면 오버레이가 좌표만 다시 잰다.
      */}
      <div data-tour={TOUR_SCENARIOS}>
        <AreaState
          /*
            ⚠️ **`current.isPending`을 조건 없이 보면 안 된다.** 비로그인에게는 그 조회가 꺼져
            있고(`enabled: false`), 꺼진 쿼리는 영영 `isPending`이라 **카드 자리에 끝나지 않는
            스켈레톤**이 남는다(2026-09-21 실측 — 회색 상자 셋이 그대로 서 있었다).
            로그인한 사람에게만 기다린다: 진행 중인 회차를 모른 채 카드를 그리면 `시작`이
            무엇을 할지가 한 프레임 갈린다.
          */
          isPending={presets.isPending || (nicknameConfirmed && current.isPending)}
          error={presets.error}
          hasData={presets.data !== undefined}
          onRetry={() => void presets.refetch()}
          skeleton={<ListSkeleton />}
          empty={{
            when: presets.data?.items.length === 0,
            // 검수 통과 + 구간 전체 백필이 목록 게이트라(FR-020) 준비 전에는 비어 있을 수 있다.
            message: "고를 수 있는 시나리오가 아직 없습니다",
          }}
        >
          {presets.data && (
            <PresetCards presets={presets.data.items} current={current.data ?? null} />
          )}
        </AreaState>
      </div>

      {/*
        ⚠️ **로그인한 사람에게만 세운다.** 조회가 꺼져 있으면(`enabled: false`) 쿼리는 영영
        `isPending`이라, 조건 없이 그리면 비로그인 방문자에게 **끝나지 않는 스켈레톤**이 남는다.
        내 회차 목록이라 비로그인에게는 보여 줄 것 자체가 없다.
      */}
      {nicknameConfirmed && (
        <SectionCard title="지난 회차">
          <AreaState
            isPending={runs.isPending}
            error={runs.error}
            hasData={runs.data !== undefined}
            onRetry={() => void runs.refetch()}
            skeleton={<Skeleton className="h-10 w-full" />}
            empty={{ when: runs.data?.items.length === 0, message: "아직 마친 회차가 없습니다" }}
          >
            {runs.data && <RunList runs={runs.data.items} />}
          </AreaState>
        </SectionCard>
      )}
    </div>
  );
}

/**
 * 카드 하나가 문제 하나다(FR-019·FR-021) — 사건 이름·기간·주 수·한 줄 요약. 정답은 없다(FR-049-A).
 * 시작을 누르면 세션이 없을 때만 바로 시작하고, 있으면 아래 물음으로 넘어간다.
 */
function PresetCards({
  presets,
  current,
}: {
  presets: readonly ScenarioPreset[];
  current: ReplaySession | null;
}) {
  const router = useRouter();
  const start = useStartSession();
  /*
   * 로그인은 **진입이 아니라 이 버튼에서** 요구한다(001 AU-06 · 2026-09-21 오너 요청).
   * 화면은 누구에게나 열리고, 누르는 순간 로그인 다이얼로그가 뜬다 — 종목 상세의 매수 버튼과
   * 라이벌 추가가 이미 같은 훅을 쓴다.
   */
  const { run } = useRequireLogin();
  /** 종료할지 물어야 하는 상태 — 어느 프리셋을 시작하려 했고 어느 세션이 막고 있는가. */
  const [ask, setAsk] = useState<{ presetId: number; sessionId: number } | null>(null);

  const begin = (presetId: number) => {
    if (current) {
      setAsk({ presetId, sessionId: current.id });
      return;
    }
    start.mutate(presetId, {
      onSuccess: (session) => router.push(replaySessionHref(session.id)),
      onError: (error) => {
        const existing = existingSessionIdOf(error);
        if (existing !== null) setAsk({ presetId, sessionId: existing });
      },
    });
  };

  return (
    <>
      {ask && (
        <EndAndStartPrompt
          presetId={ask.presetId}
          sessionId={ask.sessionId}
          onCancel={() => setAsk(null)}
        />
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {presets.map((preset) => (
          <li key={preset.id}>
            <Surface as="article" radius="lg" pad="md" className="flex h-full flex-col gap-3">
              <h2 className="text-lg font-bold text-ink">{preset.title}</h2>
              <p className="num text-sm text-ink-dim">
                {formatYmd(preset.startOn)} ~ {formatYmd(preset.endOn)}
                <span className="text-ink-faint"> · {preset.weeks}주</span>
              </p>
              <p className="text-sm text-ink-dim">{preset.blurb}</p>
              <Button
                onClick={() => run(() => begin(preset.id))}
                disabled={start.isPending}
                className="mt-auto"
                aria-label={`${preset.title} 시작`}
              >
                {start.isPending && start.variables === preset.id ? "시작 중…" : "시작"}
              </Button>
            </Surface>
          </li>
        ))}
      </ul>
      {start.error && ask === null && (
        <p className="text-sm text-neon-pink">{start.error.message}</p>
      )}
    </>
  );
}

/**
 * "진행 중인 회차를 종료하고 시작할까요" (FR-027). 답하기 전에는 아무 요청도 나가지 않는다.
 * 종료(`quit`)가 끝난 뒤에야 시작을 보낸다 — 순서를 바꾸면 서버가 409로 막는다.
 */
function EndAndStartPrompt({
  presetId,
  sessionId,
  onCancel,
}: {
  presetId: number;
  sessionId: number;
  onCancel: () => void;
}) {
  const router = useRouter();
  const finish = useFinishSession(sessionId);
  const start = useStartSession();
  const pending = finish.isPending || start.isPending;

  const endThenStart = () =>
    finish.mutate("quit", {
      onSuccess: () =>
        start.mutate(presetId, {
          onSuccess: (session) => router.push(replaySessionHref(session.id)),
        }),
    });

  return (
    <Surface as="section" role="alertdialog" aria-labelledby="replay-end-prompt" className="flex flex-col gap-3">
      <p id="replay-end-prompt" className="text-sm text-ink">
        진행 중인 회차를 종료하고 시작할까요?
      </p>
      <p className="text-xs text-ink-faint">
        종료한 회차는 지금까지의 매매로 채점되어 지난 회차에 남습니다.
      </p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          취소
        </Button>
        <Button variant="danger" onClick={endThenStart} disabled={pending}>
          {pending ? "처리 중…" : "종료하고 시작"}
        </Button>
      </div>
      {(finish.error ?? start.error) && (
        <p className="text-sm text-neon-pink">{(finish.error ?? start.error)?.message}</p>
      )}
    </Surface>
  );
}

/** 진행 중인 회차 — 이어서 갈 길과 끝낼 길(FR-027·FR-025). */
function CurrentSessionCard({
  session,
  preset,
}: {
  session: ReplaySession;
  preset: ScenarioPreset | undefined;
}) {
  const finish = useFinishSession(session.id);

  return (
    <Surface as="section" radius="lg" pad="md" className="flex flex-wrap items-center gap-3">
      <div className="flex min-w-0 grow flex-col gap-1">
        <p className="text-xs text-ink-faint">진행 중인 회차</p>
        <p className="truncate text-sm font-semibold text-ink">{preset?.title ?? `회차 ${session.runId}`}</p>
        <p className="num text-sm text-ink-dim">
          {session.currentWeek}주차 / {session.totalWeeks}주
        </p>
      </div>
      <Link href={replaySessionHref(session.id)} className={buttonClass({ variant: "primary" })}>
        이어서 진행
      </Link>
      <Button variant="outline" onClick={() => finish.mutate("quit")} disabled={finish.isPending}>
        {finish.isPending ? "종료 중…" : "종료"}
      </Button>
      {finish.error && <p className="w-full text-sm text-neon-pink">{finish.error.message}</p>}
    </Surface>
  );
}

/** 지난 회차 — 끝난 것만 채점표로 간다. 진행 중인 회차는 위 카드가 맡는다. */
function RunList({ runs }: { runs: readonly ReplayRun[] }) {
  return (
    <ul>
      {runs.map((run) => {
        const ended = run.status === "ended";
        const body = (
          <>
            <span className="font-semibold text-ink">{run.preset.title}</span>
            <span className="num text-sm text-ink-dim">
              {formatYmd(run.preset.startOn)} ~ {formatYmd(run.preset.endOn)}
            </span>
            <span className="num ml-auto text-sm text-ink-dim">
              {run.weeksPlayed} / {run.totalWeeks}주
            </span>
            {ended ? (
              <Badge tone="outline">채점 완료</Badge>
            ) : (
              <Badge tone="soft">진행 중</Badge>
            )}
          </>
        );
        return ended ? (
          <DataRow key={run.runId} href={replayScorecardHref(run.runId)}>
            {body}
          </DataRow>
        ) : (
          <DataRow key={run.runId}>{body}</DataRow>
        );
      })}
    </ul>
  );
}

function ListSkeleton() {
  return (
    <div role="status" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <span className="sr-only">시나리오를 불러오는 중</span>
      <Skeleton radius="lg" className="h-40" />
      <Skeleton radius="lg" className="h-40" />
      <Skeleton radius="lg" className="h-40" />
    </div>
  );
}
