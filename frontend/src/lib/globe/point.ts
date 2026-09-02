/**
 * 포인터 좌표 → 투영 좌표 (2026-09-02).
 *
 * **캔버스에 CSS transform이 걸릴 수 있다.** 패널이 열리면 지구본이
 * `scale(1.35) translate(-26%, 4%)`로 커지고 밀린다(`screens.md §3` 예외 2 — S2).
 * 그때 화면에 보이는 자리와 투영이 아는 자리가 달라진다 —
 * **눈에 보이는 나라와 눌리는 나라가 어긋난다.**
 *
 * `getBoundingClientRect()`는 transform을 반영한 실제 화면 사각형을 주고,
 * `clientWidth/Height`는 **변환 전 레이아웃 크기**(= 투영의 좌표계)를 준다.
 * 둘의 비로 되돌리면 어떤 scale·translate에서도 맞는다.
 */

export interface CanvasBox {
  /** transform이 반영된 화면 사각형. */
  rect: { left: number; top: number; width: number; height: number };
  /** 변환 전 레이아웃 크기 — 투영이 쓰는 CSS 픽셀 좌표계. */
  layoutWidth: number;
  layoutHeight: number;
}

/**
 * @returns 투영 좌표계(변환 전 CSS 픽셀)의 점.
 *          화면 사각형이 0이면 되돌릴 수 없으므로 `null`.
 */
export function toProjectionPoint(
  box: CanvasBox,
  clientX: number,
  clientY: number,
): [number, number] | null {
  const { rect, layoutWidth, layoutHeight } = box;
  if (rect.width === 0 || rect.height === 0) return null;

  // 화면에서 얼마나 확대돼 보이는가. transform이 없으면 1이다.
  const scaleX = layoutWidth / rect.width;
  const scaleY = layoutHeight / rect.height;

  return [(clientX - rect.left) * scaleX, (clientY - rect.top) * scaleY];
}
