"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  replayApi,
  type FinishReason,
  type OrderConfirm,
  type ReplaySession,
} from "@/api/replay";
import { invalidateAfterReplayTrade, qk } from "./queryKeys";
import type { ReplayLinkContext } from "./routes";

/**
 * 009 과거 모의투자 훅 (S43 · FR-018~FR-049-A).
 *
 * <p><b>세션 상태는 서버가 소유한다.</b> 커서·상태·회차는 `GET /sessions/current` 응답이고 그
 * 캐시(`qk.replaySession`) 하나만 화면이 본다 — Zustand에 사본을 두지 않는다(S43 · AGENTS.md §4).
 * 전진에 성공하면 응답으로 그 캐시를 바로 갈아 끼우고, 409(커서 불일치)면 다시 읽는다.
 *
 * <p><b>보호 API는 `nicknameConfirmed`일 때만 부른다</b>(AGENTS.md §4). 전부 닉네임 확정이 필요한
 * 경로라 그 전에 부르면 403 → 닉네임 화면으로 하드 내비게이션이 난다.
 *
 * <p>⚠️ <b>실시간 훅을 여기서 쓰지 않는다</b>(FR-037 · SC-011). `useFx`·`useQuote`·`useOrderPanel`은
 * 오늘 값이다. 세션의 환율·종가는 전부 replay 응답이 들고 온다.
 */

/** 시나리오 카드 목록(FR-019). 해설은 여기 없다(FR-049-A). */
export function useReplayPresets(enabled: boolean) {
  return useQuery({
    queryKey: qk.replayPresets,
    queryFn: replayApi.presets,
    enabled,
  });
}

/**
 * 진행 중인 내 세션(FR-027·FR-029). **없으면 `null`** — 204는 `api.get`이 `undefined`로 돌려주는데
 * TanStack Query는 `undefined`를 "데이터 없음"으로 보고 에러를 내므로 여기서 `null`로 정리한다.
 */
/**
 * 주소의 `?replay={sessionId}`를 <b>믿을 수 있는</b> 세션 컨텍스트로 바꾼다
 * (009 FR-050~053 · S15P21E103-282).
 *
 * <h2>왜 주소의 값을 그대로 쓰지 않는가</h2>
 * 링크가 만들어 주는 값만 쓰므로 실수로 들어올 일은 없지만 <b>주소는 사용자가 고칠 수 있다.</b>
 * 남의 세션 번호를 손으로 넣으면 그 세션의 주차를 가리키는 링크가 만들어진다.
 *
 * <p>그래서 <b>서버가 아는 "지금 내 세션"과 대조한다.</b> 번호가 다르거나 이미 끝난 회차면
 * 세션 밖으로 친다 — 칩은 지금처럼 현 시점 화면으로 가고, 그것이 맞는 동작이다(FR-050).
 * 조회가 하나 늘지만 그 응답은 주차 화면이 이미 캐시에 올려 둔 것이라 대개 다시 나가지 않는다.
 *
 * <h2>기준 시점도 여기서 온다</h2>
 * `weekEndOn`은 커서이자 as-of 게이트의 유일한 기준이다(FR-035). <b>주소에 싣지 않는다</b> —
 * 실으면 사람이 고칠 수 있는 값이 as-of의 근거가 된다.
 *
 * @param raw 주소에서 읽은 `replay` 값. 없으면 조회조차 하지 않는다
 */
export function useReplayLinkContext(raw: string | null): ReplayLinkContext | null {
  const sessionId = canonicalSessionId(raw);
  const session = useCurrentSession(sessionId !== null);
  const current = session.data ?? null;

  if (sessionId === null || current === null) return null;
  if (current.id !== sessionId || current.status !== "active") return null;
  return { sessionId, asOf: current.weekEndOn };
}

/** 양의 정수 표기 하나만 받는다 — `routes.ts`의 `canonicalCompanyId`와 같은 규칙이다. */
function canonicalSessionId(raw: string | null): number | null {
  if (raw === null || !/^[1-9][0-9]*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export function useCurrentSession(enabled: boolean) {
  return useQuery<ReplaySession | null>({
    queryKey: qk.replaySession,
    queryFn: async () => (await replayApi.currentSession()) ?? null,
    enabled,
  });
}

/**
 * 409에 실린 기존 세션 id(FR-027) — 화면이 "종료할까요"를 묻는 데 쓴다. 다른 에러면 `null`.
 * `details`는 계약이 `object`로만 적어 두어 여기서 숫자인지 확인한다.
 */
export function existingSessionIdOf(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const id = error.details?.sessionId;
  return typeof id === "number" ? id : null;
}

/** 세션 시작(FR-023). 성공하면 현재 세션 캐시를 응답으로 채우고 지난 회차 목록을 낡게 한다. */
export function useStartSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (presetId: number) => replayApi.startSession({ presetId }),
    onSuccess: (session) => {
      queryClient.setQueryData(qk.replaySession, session);
      void queryClient.invalidateQueries({ queryKey: qk.replayRuns });
    },
  });
}

/** 주차 화면(FR-033). **주차가 키에 들어간다** — 전진 직후 지난 주 화면이 한 프레임도 남지 않게(SC-002). */
export function useReplayWeek(sessionId: number, weekNo: number, enabled: boolean) {
  return useQuery({
    queryKey: qk.replayWeek(sessionId, weekNo),
    queryFn: () => replayApi.week(sessionId),
    enabled,
  });
}

/**
 * 한 주 전진(FR-028·FR-042). 화면이 보고 있는 `currentWeek`를 실어 보내고, 서버 커서와 다르면 409다.
 *
 * <p>성공 응답이 곧 새 세션이라 캐시를 바로 갈아 끼운다 — 다시 읽으러 가면 그 사이 옛 주차가 보인다.
 * 409·그 밖의 실패는 세션을 다시 읽는다: 다른 탭이 먼저 전진했거나 이미 끝난 세션이라 화면이 아는
 * 주차가 틀렸다는 뜻이다. 전진은 언제나 서버 커서 + 1이므로 요청을 고쳐 다시 보내지 않는다.
 */
export function useAdvanceWeek(sessionId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (currentWeek: number) => replayApi.advance(sessionId, { currentWeek }),
    onSuccess: (session) => {
      queryClient.setQueryData(qk.replaySession, session);
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: qk.replaySession });
    },
  });
}

/**
 * 세션 종료(FR-025·FR-032). `skip`은 채점으로 가고 `quit`은 일반 화면으로 돌아간다 — 어디로 갈지는
 * 화면이 정하고 여기서는 상태만 바꾼다. 끝난 뒤에는 현재 세션이 없으므로 캐시를 `null`로 둔다.
 */
export function useFinishSession(sessionId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason: FinishReason) => replayApi.finish(sessionId, { reason }),
    onSuccess: () => {
      queryClient.setQueryData(qk.replaySession, null);
      void queryClient.invalidateQueries({ queryKey: qk.replayRuns });
      // 주차 화면·주문 패널은 끝난 세션의 것이라 더 쓸 일이 없다.
      void queryClient.removeQueries({ queryKey: ["replay", "session", sessionId] });
    },
  });
}

/** 세션 주문 패널(FR-030·FR-039) — 현재가 자리에 주차 종가. 주차가 키에 있어 전진하면 다시 읽는다. */
export function useReplayOrderPanel(sessionId: number, weekNo: number, companyId: number) {
  return useQuery({
    queryKey: qk.replayOrderPanel(sessionId, weekNo, companyId),
    queryFn: () => replayApi.orderPanel(sessionId, companyId),
  });
}

/** 체결에 필요한 것 — 계약의 확정 몸통에서 그대로 떼어 온다. */
export type ExecuteReplayOrder = Pick<OrderConfirm, "companyId" | "side" | "qty" | "saw">;

/**
 * 세션 주문 — <b>견적과 확정을 한 번에</b> (FR-030 · 2026-09-17 오너 요청).
 *
 * <p><b>1차와 갈라지는 자리다.</b> 1차 주문은 패널 → 확인 다이얼로그 → 확정 → 결과로 가고, 그
 * 확인 단계가 있는 이유는 <b>체결가가 계속 움직이기 때문</b>이다: 5초마다 새 시세가 오므로 사용자가
 * 마지막으로 본 금액과 같은 것을 체결하려면 그 금액을 한 번 내보이고 동의를 받아야 한다
 * (`useOrderFlow`의 문서 주석).
 *
 * <p><b>세션에는 그 이유가 없다.</b> 체결가는 그 주차의 종가 하나로 고정이라 시간이 흘러도 바뀌지
 * 않는다. 그래서 확인 창은 값이 달라질 수 없는 것을 한 번 더 묻는 단계가 되고, 주차마다 여러 종목을
 * 사고파는 이 화면에서는 클릭만 두 배가 된다. 오너가 그 단계를 걷으라고 요청했다.
 *
 * <p><b>그래도 견적은 부른다.</b> 확정에는 `clientOrderId`가 필요하고 그것을 발급하는 곳이 견적이기
 * 때문이다. 그 값이 멱등 키라(R-02) 같은 값으로 두 번 도착하면 서버가 한 번만 체결한다 — 버튼 연타가
 * 안전한 것은 그 보장 덕이고, 확인 창을 걷었다고 그 보장이 사라지지는 않는다.
 *
 * <p>둘을 <b>한 뮤테이션 안에서</b> 잇는 것이 요점이다. 견적을 쿼리로 두고 도착을 기다렸다가 확정하면
 * 그 사이를 이펙트가 이어야 하는데, 이펙트 안의 `setState`는 렌더를 한 번 더 돌리고 lint가 잡는다
 * (`AGENTS.md §8`).
 *
 * <p>체결 뒤에는 <b>세션 이름공간만</b> 낡는다 — `invalidateAfterReplayTrade`가 그 목록이고, 실시간
 * `invalidateAfterTrade`를 부르지 않는다(FR-024 · `lib/queryKeys` 주석).
 */
export function useExecuteReplayOrder(sessionId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ExecuteReplayOrder) => {
      const preview = await replayApi.previewOrder(sessionId, {
        companyId: input.companyId,
        side: input.side,
        qty: input.qty,
      });
      /*
       * 견적이 돌려준 방향·수량·주문 id를 그대로 실어 보낸다. 화면의 값을 다시 적지 않는 것은
       * 서버가 방금 계산한 것과 확정하는 것이 같아야 하기 때문이다.
       *
       * `sawNewsTopicIds`는 빈 배열이다 — 세션에서 연 토픽은 서버가 `views`로 이미 갖고 있다
       * (FR-047). 여기서 다시 보내면 같은 사실의 출처가 둘이 된다.
       */
      return replayApi.placeOrder(sessionId, {
        companyId: input.companyId,
        side: preview.side,
        qty: preview.qty,
        clientOrderId: preview.clientOrderId,
        saw: input.saw,
        sawNewsTopicIds: [],
      });
    },
    onSuccess: () => invalidateAfterReplayTrade(queryClient, sessionId),
  });
}

/**
 * 그 주차에 연 토픽을 남긴다(FR-047). 열람 표시(`viewed`)는 다음 주차 응답이 들고 오므로 여기서
 * 캐시를 만지지 않는다 — 같은 토픽을 다시 열어도 서버가 한 번으로 센다.
 */
export function useRecordView(sessionId: number) {
  return useMutation({
    mutationFn: (topicId: number) => replayApi.recordView(sessionId, { topicId }),
  });
}

/** 지난 회차(FR-023·FR-025) — 본인 것만. */
export function useReplayRuns(enabled: boolean) {
  return useQuery({
    queryKey: qk.replayRuns,
    queryFn: replayApi.runs,
    enabled,
  });
}

/** 회차 채점표(FR-043~FR-049-A). 해설은 이 응답에만 있다. */
export function useReplayScorecard(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.replayScorecard(runId),
    queryFn: () => replayApi.scorecard(runId),
    enabled,
  });
}
