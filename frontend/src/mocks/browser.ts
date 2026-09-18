import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";
import { resetMockState } from "./store";

/**
 * 브라우저 목업 — 서비스 워커가 네트워크를 가로챈다.
 *
 * <p>워커 스크립트는 `public/mockServiceWorker.js`이고 `npx msw init public/`가 만든 것이다.
 * msw를 올릴 때 이 파일도 함께 다시 만들어야 한다(버전이 어긋나면 워커가 스스로 경고한다).
 */
export const worker = setupWorker(...handlers);

/** 목업을 켠다. 워커가 실제로 붙은 뒤에 화면을 그리도록 `Promise`를 돌려준다. */
export async function startMockWorker(): Promise<void> {
  await worker.start({
    /*
     * 덮지 않은 경로는 그대로 내보낸다. 백엔드를 함께 띄워 두면 목업이 없는 화면은 실제
     * 응답으로 돌고, 백엔드가 없으면 그 요청만 실패한다 — 어느 쪽이든 목업 탓인지 아닌지가
     * 분명하다. `"warn"`으로 두면 지구본 지형(`/geo/*`)까지 경고가 나와 콘솔이 묻힌다.
     */
    onUnhandledRequest: "bypass",
    serviceWorker: { url: "/mockServiceWorker.js" },
    quiet: false,
  });

  /*
   * 콘솔에서 상태를 되돌릴 수 있게 걸어 둔다. 세션을 끝내고 처음부터 다시 보고 싶을 때
   * `sessionStorage`를 손으로 지우는 것보다 이쪽이 빠르다.
   */
  (window as unknown as { pmMock?: Record<string, unknown> }).pmMock = { reset: resetMockState };
}
