"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ReplayDisclaimer } from "@/components/replay/ReplayDisclaimer";
import { SessionGlow } from "@/components/replay/SessionGlow";
import { WeekScreen } from "@/components/replay/WeekScreen";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Surface } from "@/components/ui/Surface";
import { industryOrNull } from "@/lib/industry";
import { canonicalCompanyId, COMPANY_PARAM, replayHref } from "@/lib/routes";

/**
 * 진행 중인 회차의 주차 화면 (009 FR-026·FR-031 · S44·S61).
 *
 * <p><b>세션 글로우는 이 페이지만 마운트한다</b>(FR-026). 세션은 들어갔다 나오는 기능이라(FR-018·FR-025)
 * `/replay/[sessionId]`를 벗어나면 흔적이 없어야 하고, 라우트에 묶어 두면 끄는 조건을 따로 관리할 일이
 * 없다 — 페이지가 내려가면 띠도 함께 내려간다.
 *
 * <p>주소에 주차 번호가 없다 — 커서는 서버가 소유한다(FR-042). 그래서 주소를 고쳐 다른 주차를 열 방법도 없다.
 *
 * <p><b>`?industry=`·`?company=`는 세션 안에서 연 토픽의 칩이 돌아오는 자리다</b>(FR-051·FR-052).
 * 그 칩들이 예전에는 현 시점 종목 화면으로 나갔고, 그러면 `3주차 · 2020-06-20 기준` 배지를 보다가
 * 2026년 시세를 보게 된다(S15P21E103-282). 갈 곳은 이미 이 화면 안에 있었다 — ①의 업종 필터와
 * 시세 목록이 그것이다. <b>새 화면을 만들지 않고 주소로 그 자리를 지목한다.</b>
 *
 * <p>둘 다 <b>진입값일 뿐</b>이라 화면에서 필터를 바꿔도 주소는 그대로다. 주차 번호를 주소에
 * 두지 않은 것과 같은 결이다 — 이 화면의 주소는 회차를 가리키지 상태를 싣지 않는다.
 *
 * <p><b>폭 제한이 `max-w-4xl`(896px)에서 1400px로 넓어졌다</b>(2026-09-18 · FR-033-C). 네 구획이
 * 한 화면에 함께 서야 하는데, 읽기 폭으로 묶어 두면 목록 한 줄에 들어갈 것이 줄어 같은 내용이
 * 세로로 길어진다. 셸이 화면 단계마다 거는 최대 폭(1024·1200·1700)보다 좁은 값이라 이 화면은
 * 넓은 모니터에서도 1400px에서 멈춘다.
 */
export default function ReplaySessionPage() {
  /*
    `useSearchParams`가 Suspense 경계를 요구한다. 경계가 없으면 이 라우트 전체가 CSR로 내려간다
    (`app/search/page.tsx`가 같은 이유로 같은 모양이다).

    글로우는 경계 <b>밖</b>이다 — 세션 표시는 쿼리를 기다릴 이유가 없고, 안으로 넣으면 첫
    페인트에서 한 번 깜빡인다(FR-026).
  */
  return (
    <RequireAuth>
      <SessionGlow />
      <Suspense fallback={null}>
        <ReplaySessionRoute />
      </Suspense>
    </RequireAuth>
  );
}

function ReplaySessionRoute() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = Number(params.sessionId);
  const query = useSearchParams();

  return (
    <>
      <section className="replay-zoom mx-auto flex w-full max-w-[1400px] flex-col gap-3">
        {Number.isInteger(sessionId) && sessionId > 0 ? (
          <WeekScreen
            sessionId={sessionId}
            focusIndustry={industryOrNull(query.get("industry"))}
            focusCompanyId={canonicalCompanyId(query.get(COMPANY_PARAM))}
          />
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
    </>
  );
}
