import { HttpResponse, http, type PathParams } from "msw";
import type { components } from "@/api/schema";
import { PRESETS, toScenarioPreset } from "../catalog";
import * as store from "../store";
import { MockHttpError } from "../store";

/**
 * 009 과거 모의투자 경로 13개 — `api/replay.ts`가 부르는 것과 1:1이다.
 *
 * <p><b>상태는 전부 `mocks/store`가 갖는다.</b> 핸들러는 주소와 몸통을 풀어 넘기고 결과를 JSON으로
 * 되돌리기만 한다. 그래야 "세션이 어떻게 변하는가"를 한 파일에서만 읽으면 된다.
 */

type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

/**
 * 계약 `Error` 스키마를 그대로 실어 보낸다.
 *
 * <p>목업이 성공만 돌려주면 <b>화면의 오류 처리가 영영 안 돌아 본다</b> — 진행 중인 회차가
 * 있을 때의 409, 현금 부족, 거래일 없는 주차가 전부 그 경로다. `store`가 던지는 것을 여기서
 * 응답으로 바꾼다.
 */
async function route<T>(work: () => T | Promise<T>): Promise<Response> {
  try {
    const body = await work();
    return body === undefined
      ? new HttpResponse(null, { status: 204 })
      : HttpResponse.json(body as object);
  } catch (error) {
    if (error instanceof MockHttpError) {
      return HttpResponse.json(error.body, { status: error.status });
    }
    throw error;
  }
}

/** 주소의 `:sessionId`는 문자열로 온다 — 숫자로 바꾸는 자리를 한 곳에 둔다. */
function idOf(params: PathParams, key: string): number {
  return Number(one(params[key]));
}

/** msw는 같은 이름이 여러 번 나올 수 있어 배열도 준다. 이 목업의 주소에는 한 번뿐이다. */
function one(raw: PathParams[string]): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : ((raw as string | undefined) ?? "");
}

export const replayHandlers = [
  http.get("/api/replay/presets", () =>
    route(() => ({ items: PRESETS.map(toScenarioPreset) })),
  ),

  /** 진행 중인 회차 — **없으면 204**다(FR-027). `api.get`이 `undefined`를 돌려준다. */
  http.get("/api/replay/sessions/current", () =>
    route(() => store.currentSession() ?? undefined),
  ),

  http.post("/api/replay/sessions", async ({ request }) => {
    const body = (await request.json()) as { presetId: number };
    return route(() => store.startSession(body.presetId));
  }),

  http.post("/api/replay/sessions/:sessionId/advance", async ({ request, params }) => {
    const body = (await request.json()) as { currentWeek: number };
    return route(() => store.advance(idOf(params, "sessionId"), body.currentWeek));
  }),

  /** `reason`(`skip`·`quit`)은 화면이 어디로 갈지를 정할 뿐이라 목업은 읽지 않는다. */
  http.post("/api/replay/sessions/:sessionId/finish", ({ params }) =>
    route(() => store.finish(idOf(params, "sessionId"))),
  ),

  http.get("/api/replay/sessions/:sessionId/week", ({ params }) =>
    route(() => store.week(idOf(params, "sessionId"))),
  ),

  http.get("/api/replay/sessions/:sessionId/order-panel", ({ params, request }) => {
    const companyId = Number(new URL(request.url).searchParams.get("companyId"));
    return route(() => store.orderPanel(idOf(params, "sessionId"), companyId));
  }),

  http.post("/api/replay/sessions/:sessionId/orders/preview", async ({ request, params }) => {
    const body = (await request.json()) as { companyId: number; side: Side; qty: number };
    return route(() => store.previewOrder(idOf(params, "sessionId"), body));
  }),

  http.post("/api/replay/sessions/:sessionId/orders", async ({ request, params }) => {
    const body = (await request.json()) as {
      companyId: number;
      side: Side;
      qty: number;
      saw?: Saw;
    };
    return route(() => store.placeOrder(idOf(params, "sessionId"), body));
  }),

  /** 열람 기록 — 204다(FR-047). */
  http.post("/api/replay/sessions/:sessionId/views", async ({ request, params }) => {
    const body = (await request.json()) as { topicId: number };
    return route(() => {
      store.recordView(idOf(params, "sessionId"), body.topicId);
      return undefined;
    });
  }),

  http.get("/api/replay/runs", () => route(() => ({ items: store.runs() }))),

  http.get("/api/replay/runs/:runId/scorecard", ({ params }) => {
    const runId = one(params.runId);
    return route(() => store.scorecard(runId));
  }),
];
