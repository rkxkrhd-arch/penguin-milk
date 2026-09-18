import { newsHandlers } from "./news";
import { replayHandlers } from "./replay";
import { shellHandlers } from "./shell";

/**
 * 목업이 답하는 경로 전부.
 *
 * <p><b>여기 없는 경로는 목업이 건드리지 않는다</b>(`onUnhandledRequest: "bypass"`). 그 요청은
 * 평소대로 나가므로, 백엔드를 함께 띄워 두면 덮지 않은 화면은 실제 응답으로 돈다. 목업을 켰다고
 * 앱 전체가 가짜가 되지는 않는다는 뜻이다.
 *
 * <p>넓히는 순서는 <b>화면 단위</b>가 맞다 — 경로 하나를 덮어 놓고 그 화면의 나머지 경로를 비우면
 * 반쯤 빈 화면이 나와서, 목업이 덜 된 것인지 화면이 깨진 것인지 구분되지 않는다.
 */
export const handlers = [...shellHandlers, ...newsHandlers, ...replayHandlers];
