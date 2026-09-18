"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ReplayDisclaimer } from "@/components/replay/ReplayDisclaimer";
import { SessionGlow } from "@/components/replay/SessionGlow";
import { WeekScreen } from "@/components/replay/WeekScreen";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Surface } from "@/components/ui/Surface";
import { replayHref } from "@/lib/routes";

/**
 * 진행 중인 회차의 주차 화면 (009 FR-026·FR-031 · S44·S61).
 *
 * <p><b>세션 글로우는 이 페이지만 마운트한다</b>(FR-026). 세션은 들어갔다 나오는 기능이라(FR-018·FR-025)
 * `/replay/[sessionId]`를 벗어나면 흔적이 없어야 하고, 라우트에 묶어 두면 끄는 조건을 따로 관리할 일이
 * 없다 — 페이지가 내려가면 띠도 함께 내려간다.
 *
 * <p>주소에 주차 번호가 없다 — 커서는 서버가 소유한다(FR-042). 그래서 주소를 고쳐 다른 주차를 열 방법도 없다.
 *
 * <p><b>폭 제한이 `max-w-4xl`(896px)에서 1400px로 넓어졌다</b>(2026-09-18 · FR-033-C). 네 구획이
 * 한 화면에 함께 서야 하는데, 읽기 폭으로 묶어 두면 목록 한 줄에 들어갈 것이 줄어 같은 내용이
 * 세로로 길어진다. 셸이 화면 단계마다 거는 최대 폭(1024·1200·1700)보다 좁은 값이라 이 화면은
 * 넓은 모니터에서도 1400px에서 멈춘다.
 */
export default function ReplaySessionPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = Number(params.sessionId);

  return (
    <RequireAuth>
      <SessionGlow />
      <section className="mx-auto flex w-full max-w-[1400px] flex-col gap-3">
        {Number.isInteger(sessionId) && sessionId > 0 ? (
          <WeekScreen sessionId={sessionId} />
        ) : (
          <Surface radius="lg" pad="xl">
            <EmptyState
              message="찾을 수 없는 회차입니다"
              actions={
                <Link href={replayHref()} className={buttonClass({ variant: "outline", size: "sm" })}>
                  과거 모의투자로
                </Link>
              }
            />
          </Surface>
        )}
        <ReplayDisclaimer />
      </section>
    </RequireAuth>
  );
}
