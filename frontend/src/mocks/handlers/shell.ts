import { HttpResponse, http } from "msw";
import type { components } from "@/api/schema";
import { ASSET_EVENT, ASSET_STREAM_PATH } from "@/lib/assetStream";
import { wallet } from "../store";

/**
 * 어느 화면에서나 나가는 요청 — 인증·지갑·환율·자산 통로.
 *
 * <p><b>이 넷이 없으면 목업으로 아무 화면도 못 연다.</b> `/api/auth/me`가 막히면 `RequireAuth`가
 * 로그인 다이얼로그를 띄우고, 나머지 셋은 좌측 레일과 헤더가 언제나 부른다.
 */

/** 목업 사용자. 닉네임까지 확정된 상태라 `RequireAuth`가 바로 통과시킨다. */
const ME: components["schemas"]["AuthStatus"] = {
  authenticated: true,
  nicknameConfirmed: true,
  user: { id: 1, nickname: "목업펭귄" },
};

export const shellHandlers = [
  http.get("/api/auth/me", () => HttpResponse.json(ME)),

  /** 로그아웃 — 목업에서는 상태를 바꾸지 않는다. 다시 부르면 여전히 로그인 상태다. */
  http.post("/api/auth/logout", () => new HttpResponse(null, { status: 204 })),

  http.get("/api/wallet", () => HttpResponse.json(wallet())),

  http.get("/api/fx/usdkrw", () =>
    HttpResponse.json({ rate: 1_384.2, asOf: new Date().toISOString(), stale: false }),
  ),

  /**
   * 자산 실시간 통로(011) — 서비스 워커가 `EventSource` 요청도 가로채므로 여기서 답할 수 있다.
   *
   * <p><b>한 번 보내고 곧바로 닫는다.</b> 통로를 열어 둔 채로 두면 브라우저에 <b>끝나지 않는
   * 요청</b>이 하나 남아, 네트워크가 잦아들기를 기다리는 도구가 전부 멈춘다 — 헤드리스 크롬으로
   * 화면을 찍으려다 실제로 시간 초과가 났다. 닫으면 `EventSource`가 `retry:`만큼 기다렸다가
   * 스스로 다시 붙으므로 통로가 끊기지도 않는다.
   *
   * <p>`retry`가 10분인 것도 같은 이유다. 계약의 5초를 그대로 쓰면 목업에서는 5초마다 다시
   * 붙는 셈이 되어 개발자 도구의 네트워크 탭이 그 요청으로 덮인다.
   *
   * <p>답하지 않는 선택지도 있었다. 그러면 `EventSource`가 세 번 실패한 뒤 포기하는데
   * (`GIVE_UP_AFTER_FAILURES`), 그동안 콘솔에 빨간 줄이 세 번 남아 진짜 오류를 가린다.
   */
  http.get(ASSET_STREAM_PATH, () => {
    // SSE 한 덩이는 `필드: 값` 줄들 + 빈 줄 하나로 끝난다. 마지막 빈 문자열 둘이 그 빈 줄이다.
    const body = [
      "retry: 600000",
      `event: ${ASSET_EVENT}`,
      `data: ${JSON.stringify(wallet())}`,
      "",
      "",
    ].join("\n");
    return new HttpResponse(body, {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
    });
  }),
];
