import { api } from "./client";
import type { components, paths } from "./schema";

/**
 * 009 과거 모의투자 — replay 경로 13개의 타입 바인딩(`openapi.yaml` `# ── replay (009) ──`).
 *
 * **여기는 HTTP 계층이다** — 화면은 이 함수를 직접 부르지 않고 `@/lib/replay`의 훅을 지난다
 * (AGENTS.md §4). `api/news.ts`와 같은 형태다.
 *
 * ⚠️ **되돌리는 경로가 없다**(FR-029·FR-042 · SC-012). 계약에 없으므로 여기에도 없다 — 주차를
 * 바꾸는 유일한 쓰기는 `advance`이고, 그것도 서버 커서 + 1로만 간다.
 *
 * ⚠️ **실시간 현재가·현재 환율 경로를 여기서 부르지 않는다**(FR-037 · SC-011). 세션의 값은 전부
 * 이 13개 응답이 들고 온다 — `/api/quotes`·`/api/fx/usdkrw`·`/api/companies/{id}/order-panel`은
 * 세션에서 쓰지 않는다.
 */

/*
 * 응답 타입은 전부 `paths[...]`·`components[...]`에서 뽑는다. 손으로 쓴 인터페이스를 두면 계약이
 * 바뀌어도 조용히 통과하고 화면에서 undefined로 터진다 — `gen:api` 직후 여기서 깨지는 것이 맞다.
 */
export type ScenarioPreset = components["schemas"]["ScenarioPreset"];
export type ReplaySession = components["schemas"]["ReplaySession"];
export type AsOfBadgeData = components["schemas"]["AsOfBadge"];
export type ReplayWeek = components["schemas"]["ReplayWeek"];
export type ReplayWeekPrice = ReplayWeek["prices"][number];
export type ReplayWeekTopic = ReplayWeek["topics"][number];
export type ReplayWeekMetric = ReplayWeek["metrics"][number];
export type ReplayMetricValues = components["schemas"]["ReplayMetricValues"];
export type ReplayPortfolio = components["schemas"]["ReplayPortfolio"];
export type ReplayOrderPanel = components["schemas"]["ReplayOrderPanel"];
export type ReplayRun = components["schemas"]["ReplayRun"];
export type ReplayScorecard = components["schemas"]["ReplayScorecard"];
export type ReplayTimelineWeek = ReplayScorecard["timeline"][number];

/** 1차 주문 모양을 그대로 쓴다(FR-034) — 체결 다이얼로그가 같은 타입을 받는다. */
export type OrderPreview = components["schemas"]["OrderPreview"];
export type OrderResult = components["schemas"]["OrderResult"];
export type OrderConfirm = components["schemas"]["OrderConfirm"];
export type OrderRequestBase = components["schemas"]["OrderRequestBase"];

type PresetsResponse =
  paths["/api/replay/presets"]["get"]["responses"]["200"]["content"]["application/json"];
type RunsResponse =
  paths["/api/replay/runs"]["get"]["responses"]["200"]["content"]["application/json"];
type StartBody =
  paths["/api/replay/sessions"]["post"]["requestBody"]["content"]["application/json"];
type AdvanceBody =
  paths["/api/replay/sessions/{sessionId}/advance"]["post"]["requestBody"]["content"]["application/json"];
type FinishBody =
  paths["/api/replay/sessions/{sessionId}/finish"]["post"]["requestBody"]["content"]["application/json"];
type ViewBody =
  paths["/api/replay/sessions/{sessionId}/views"]["post"]["requestBody"]["content"]["application/json"];

export type FinishReason = FinishBody["reason"];

const sessionPath = (sessionId: number) => `/api/replay/sessions/${sessionId}`;

export const replayApi = {
  /** 시나리오 카드 목록 — 검수 통과 + 구간 전체가 백필된 것만(FR-019·020). 해설은 없다(FR-049-A). */
  presets: () => api.get<PresetsResponse>("/api/replay/presets"),

  /**
   * 진행 중인 내 세션(FR-027). **없으면 204**라 `api.get`이 `undefined`를 돌려준다 — 훅이
   * `null`로 정리한다. 여기서 바꾸지 않는 것은 HTTP 계층이 응답을 해석하지 않게 두려는 것이다.
   */
  currentSession: () => api.get<ReplaySession | undefined>("/api/replay/sessions/current"),

  /** 세션 시작 — 이미 진행 중이면 409, `details.sessionId`에 기존 세션(FR-027). */
  startSession: (body: StartBody) => api.post<ReplaySession>("/api/replay/sessions", body),

  /** 한 주 전진 — 화면이 보는 주차를 함께 보내고 서버 커서와 다르면 409(FR-042). */
  advance: (sessionId: number, body: AdvanceBody) =>
    api.post<ReplaySession>(`${sessionPath(sessionId)}/advance`, body),

  /** 종료 — `skip`은 채점으로, `quit`은 일반 화면으로(FR-032·FR-025). */
  finish: (sessionId: number, body: FinishBody) =>
    api.post<ReplaySession>(`${sessionPath(sessionId)}/finish`, body),

  /** 주차 화면 네 가지 + as-of 배지(FR-031·033·040). **해설은 여기 없다**(FR-049-A). */
  week: (sessionId: number) => api.get<ReplayWeek>(`${sessionPath(sessionId)}/week`),

  /** 세션 주문 패널 — 현재가 자리에 **주차 종가**가 온다(FR-030·039). */
  orderPanel: (sessionId: number, companyId: number) =>
    api.get<ReplayOrderPanel>(`${sessionPath(sessionId)}/order-panel?companyId=${companyId}`),

  /** 세션 주문 견적 — 응답은 1차 `OrderPreview`와 같은 모양(FR-034). */
  previewOrder: (sessionId: number, body: OrderRequestBase) =>
    api.post<OrderPreview>(`${sessionPath(sessionId)}/orders/preview`, body),

  /** 세션 주문 확정 — 그 주차 종가로 즉시 체결, 체결 시각은 주차 종료일(FR-030). */
  placeOrder: (sessionId: number, body: OrderConfirm) =>
    api.post<OrderResult>(`${sessionPath(sessionId)}/orders`, body),

  /** 그 주차에 연 토픽을 남긴다 — 판단 이력의 열람 쪽 원천(FR-047). 204. */
  recordView: (sessionId: number, body: ViewBody) =>
    api.post<undefined>(`${sessionPath(sessionId)}/views`, body),

  /** 지난 회차 — 본인 것만(FR-023·025). */
  runs: () => api.get<RunsResponse>("/api/replay/runs"),

  /** 회차 채점표 — 해설은 여기에만 실린다(FR-043~049-A). */
  scorecard: (runId: string) =>
    api.get<ReplayScorecard>(`/api/replay/runs/${encodeURIComponent(runId)}/scorecard`),
};
