"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CountryCode } from "@/api/news";
import { clampPhi, degPerPx, getEngine } from "@/lib/globe/engine";
import { hitCountry } from "@/lib/globe/hit";
import { isTap } from "@/lib/globe/inertia";
import { toProjectionPoint, type CanvasBox } from "@/lib/globe/point";
import { useGlobeStore } from "@/lib/globe/store";
import { RAIL, RAIL_SHIFT, useSideNavStore } from "@/lib/sidenav";

/**
 * 지구본 무대 (T027 · 005 FR-002·004 · 005 FR-028·032).
 *
 * <p><b>캔버스를 데려오지 않는다.</b> 예전에는 620px 상자를 만들어 캔버스를 그 안으로 옮겼는데,
 * 화면을 옮길 때마다 지구본이 620에서 뷰포트 크기로 튀어 보였다(1440×900에서 약 896).
 * 이제 캔버스는 배경 슬롯을 떠나지 않고, 이 컴포넌트는 세 가지만 한다.
 *
 * <ol>
 *   <li>`placement`를 `stage`로 올려 흐림을 걷고 진하기를 100%로 만든다.</li>
 *   <li><b>투명한 판을 깔아 드래그와 클릭을 받는다.</b></li>
 *   <li>커서 좌표를 판 안에 두고 나라 툴팁을 그린다(005 FR-004 · 2026-09-21).</li>
 * </ol>
 *
 * <p><b>판은 뷰포트를 덮고 `-z-10`에 놓인다.</b> 캔버스는 콘텐츠(`main`, z-20)보다 아래에 있어
 * 그 위의 카드를 지나온 이벤트가 캔버스까지 내려오지 않으므로, 조작을 받을 판이 콘텐츠와 같은
 * 층에 있어야 한다. 음수 z는 <b>부모의 배경 위, 흐름 안의 콘텐츠 아래</b>에 그려진다.
 *
 * <p>⚠️ <b>그래도 카드 쪽에서 할 일이 하나 남는다.</b> 히트 테스트는 그리는 순서를 따르므로
 * 흐름 안의 블록은 배경만 칠하고 있어도 이 판보다 위이고, 그래서 <b>빈 자리의 포인터까지
 * 통째로 먹는다.</b> 실제로 이 때문에 지구본이 돌아가지 않았다. 뉴스 페이지가 자기 상자를
 * `pointer-events-none`으로 두고 카드·패널·목록만 되살려야 이 판에 이벤트가 닿는다
 * (`AGENTS.md §7` — 예전 헤더 알약이 같은 처리를 했다). 그 대가로 이 판도 `auto`를 명시한다 —
 * `none`은 자손에게 상속되기 때문이다.
 *
 * <p><b>좌측 내비만큼 비켜선다</b> — 배경 슬롯과 같은 상자여야 좌표가 맞는다. 거리는
 * `lib/sidenav`의 `RAIL`에서 온다: 레일이 접히고 펼쳐지게 되면서 폭이 둘이 되었으므로
 * 여기에 64px을 적어 두면 펼친 레일 밑으로 160px이 딸려 들어간다(2026-09-14).
 *
 * <p>`"use client"`이고 `window`·`document`는 이 안에서만 만진다(AGENTS.md §8).
 */

export function GlobeStage({
  onPick,
  onHoverChange,
  tooltip,
}: {
  onPick: (code: CountryCode, centroid: [number, number]) => void;
  /**
   * 커서 아래의 나라가 <b>바뀌었을 때만</b> 불린다(005 FR-004 · 2026-09-21).
   *
   * <p>이 콜백은 뉴스 화면 최상위의 상태를 바꾼다. 좌표까지 올리던 때에는 같은 나라 안에서
   * 움직이기만 해도 날짜 선택기·지표 카드 넷·개인 열·브리핑 패널까지 화면 전체가 마우스
   * 보고율(초당 최대 125회)을 따라 다시 그려졌다. 위에는 나라 코드만 올리고, 매번 바뀌는
   * 좌표는 이 판이 가진다.
   */
  onHoverChange?: (code: CountryCode | null) => void;
  /**
   * 커서를 따라다니는 툴팁을 그리는 함수. 좌표는 <b>뷰포트 기준</b>이다 — 툴팁이 `fixed`로
   * 붙기 때문이다.
   *
   * <p>나라 이름과 토픽 건수는 뉴스 화면이 알고, 커서 좌표는 이 판이 안다. 둘을 어느 한쪽의
   * 상태로 모으면 반대쪽까지 매 프레임 다시 그려진다. 렌더 prop은 각자 가진 값을 옮기지 않고
   * 툴팁 한 장에서만 만나게 한다(005 FR-004 · 2026-09-21).
   */
  tooltip?: (clientX: number, clientY: number) => ReactNode;
}) {
  const enterStage = useGlobeStore((s) => s.enterStage);
  const leaveStage = useGlobeStore((s) => s.leaveStage);
  const setGrabbing = useGlobeStore((s) => s.setGrabbing);
  const hover = useGlobeStore((s) => s.hover);
  const grabbing = useGlobeStore((s) => s.grabbing);
  const hovered = useGlobeStore((s) => s.hoveredCountry);
  // 배경 슬롯과 같은 경계여야 한다 — `ShellFrame`의 `#globe-backdrop`이 같은 값을 쓴다.
  const rail = useSideNavStore((v) => v.open) ? RAIL.open : RAIL.closed;

  useEffect(() => {
    enterStage();
    return () => leaveStage();
  }, [enterStage, leaveStage]);

  /**
   * 드래그 상태. **ref에 둔다** — 포인터 이동마다 `setState`를 하면 초당 수십 번 리렌더고,
   * 이 값들은 화면에 그려지지 않는다.
   */
  const drag = useRef({
    active: false,
    lastX: 0,
    lastY: 0,
    startTs: 0,
    moved: 0,
    lastTs: 0,
    velocity: 0,
    velocityY: 0,
  });

  /** 좌표가 바뀔 때 다시 그려야 하는 툴팁 하나만 이 판 안에서 갱신한다. `null`이면 닫힌다. */
  const [cursor, setCursor] = useState<{ clientX: number; clientY: number } | null>(null);
  /** 다음 프레임이 판정할 최신 포인터. 중간 이벤트는 덮어써서 오래된 좌표를 차례로 처리하지 않는다. */
  const pending = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  /** 예약한 호버 rAF. 0이 아니면 같은 프레임의 다음 포인터 이벤트는 예약을 늘리지 않는다. */
  const hoverFrame = useRef(0);
  /** 위로 마지막으로 알린 나라. 좌표가 아니라 이 값이 달라질 때만 뉴스 화면을 깨운다. */
  const lastCode = useRef<CountryCode | null>(null);

  function cancelHoverFrame(): void {
    if (hoverFrame.current === 0) return;
    cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = 0;
  }

  /**
   * 포인터 이벤트를 <b>프레임당 한 번</b>으로 묶는다(005 FR-004 · 2026-09-21).
   * `hitCountry()`는 `projection.invert` 뒤에 다섯 나라의 `geoContains`를 돌리므로, 보고율대로
   * 전부 판정하지 않으면 히트 테스트와 스토어 갱신이 함께 줄어든다.
   *
   * <p>⚠️ <b>콜백 안에서도 드래그 상태를 다시 본다.</b> 호버 프레임을 예약한 뒤 포인터를 눌러
   * 드래그가 시작될 수 있다. 여기서 거르지 않으면 지구본을 돌리는 중간에 늦은 호버 판정이
   * 끼어들어 툴팁과 강조가 다시 나타난다.
   */
  function scheduleHover(): void {
    if (hoverFrame.current !== 0) return;
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = 0;
      const at = pending.current;
      const engine = getEngine();
      if (!at || !engine || drag.current.active) return;

      const found = engine.geo
        ? hitCountry(engine.projection, engine.geo.countries, at.x, at.y)
        : null;
      const code = found?.code ?? null;

      hover(code);
      if (code !== lastCode.current) {
        lastCode.current = code;
        onHoverChange?.(code);
      }
      setCursor(code === null ? null : { clientX: at.clientX, clientY: at.clientY });
    });
  }

  /**
   * 호버 값과 <b>아직 도착하지 않은 판정</b>을 함께 비운다.
   *
   * <p>둘을 다 남기면 판을 떠난 뒤에 도착한 프레임이 마지막 좌표로 다시 판정해 <b>툴팁이
   * 되살아난다.</b> `pending`을 비우는 쪽은 그 프레임이 읽을 좌표를 없애고,
   * `cancelHoverFrame()`은 그 프레임 자체를 돌지 않게 한다.
   *
   * <p>⚠️ <b>둘 중 하나만 지워도 테스트는 통과한다</b>(2026-09-21 실측). 어느 쪽이든 혼자서
   * 되살아남을 막기 때문이다. 그러니 이 두 줄에서 테스트의 보호를 기대하지 말고 한 몸으로 본다.
   */
  function clearHover(): void {
    pending.current = null;
    cancelHoverFrame();
    hover(null);
    if (lastCode.current !== null) {
      lastCode.current = null;
      onHoverChange?.(null);
    }
    setCursor(null);
  }

  // 판이 사라진 뒤 예약 콜백이 state를 만지지 않게 정리한다. `clearHover()`를 거치지 않고
  // 화면 전환으로 언마운트되는 길도 있으므로 포인터 이탈 처리만으로는 부족하다.
  useEffect(() => {
    return () => {
      if (hoverFrame.current !== 0) cancelAnimationFrame(hoverFrame.current);
    };
  }, []);

  /**
   * 좌표를 되돌리는 기준은 **판이 아니라 캔버스**다.
   *
   * 둘은 같은 상자를 덮게 해 두었지만, 기준을 캔버스로 두면 캔버스에 무슨 변환이 걸리더라도
   * 판정이 그림과 어긋나지 않는다. `getBoundingClientRect()`는 변환을 반영하고
   * `clientWidth`는 변환 전 레이아웃 크기라, 둘의 비로 투영 좌표계(CSS 픽셀)로 되돌린다.
   */
  function canvasBox(): CanvasBox | null {
    const canvas = getEngine()?.canvas;
    if (!canvas) return null;
    return {
      rect: canvas.getBoundingClientRect(),
      layoutWidth: canvas.clientWidth,
      layoutHeight: canvas.clientHeight,
    };
  }

  /** 이벤트 좌표를 투영 좌표계로. 캔버스가 아직 없으면 `null`. */
  function localPoint(e: React.PointerEvent): [number, number] | null {
    const box = canvasBox();
    return box ? toProjectionPoint(box, e.clientX, e.clientY) : null;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const engine = getEngine();
    if (!engine) return;
    const point = localPoint(e);
    if (!point) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // 두 축 모두 세운다 — 한쪽만 세우면 누른 뒤에도 그 축으로 계속 미끄러진다.
    engine.inertia.grab();
    engine.inertiaY.grab();
    const [x, y] = point;
    const now = performance.now();
    drag.current = {
      active: true,
      lastX: x,
      lastY: y,
      startTs: now,
      moved: 0,
      lastTs: now,
      velocity: 0,
      velocityY: 0,
    };
    // 누르고 있는 동안 콘텐츠가 반투명해진다(005 FR-032) — 돌리는 대상이 보여야 한다.
    setGrabbing(true);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const engine = getEngine();
    if (!engine) return;
    const point = localPoint(e);
    if (!point) return;
    const [x, y] = point;

    if (drag.current.active) {
      // x·y가 이미 투영 좌표계라 dx·dy도 그렇다.
      const dx = x - drag.current.lastX;
      const dy = y - drag.current.lastY;
      const now = performance.now();
      const dt = now - drag.current.lastTs;
      drag.current.lastX = x;
      drag.current.lastY = y;
      drag.current.lastTs = now;
      // **두 축의 이동을 함께 센다**(005 FR-002) — x만 세면 위아래로만 크게 끌었을 때
      // 움직인 거리가 0으로 남아 클릭으로 판정되고, 손을 뗀 순간 나라가 골라진다.
      drag.current.moved += Math.abs(dx) + Math.abs(dy);

      // 회전량은 지구본 크기에서 나온다(005 FR-002) — 커서 아래의 지점이 손을 따라온다.
      const deg = degPerPx(engine.projection.scale());

      // 마지막 순간의 각속도를 기억한다 — 놓을 때 관성의 초기값이 된다.
      if (dt > 0) {
        drag.current.velocity = (dx * deg * 1000) / dt;
        drag.current.velocityY = (-dy * deg * 1000) / dt;
      }

      /*
       * **아래로 끌면 북쪽이 정면으로 온다.** d3의 `rotate([lambda, phi])`는 정면 경도·위도의
       * 부호 반대이므로(`focus.ts`), 정면 위도를 올리려면 phi를 내려야 한다 — 그래서 `-dy`다.
       * 부호를 뒤집으면 손과 지구본이 반대로 움직여 곧바로 어색해진다.
       */
      const [lambda, phi] = engine.projection.rotate();
      engine.projection.rotate([lambda + dx * deg, clampPhi(phi - dy * deg)]);
      return;
    }

    // 드래그 중이 아닐 때만 호버를 본다 — 돌리는 중에 툴팁이 따라다니면 시선이 흔들린다.
    pending.current = { x, y, clientX: e.clientX, clientY: e.clientY };
    scheduleHover();
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const engine = getEngine();
    if (!engine || !drag.current.active) return;
    const point = localPoint(e);
    if (!point) return;
    const [x, y] = point;
    const heldMs = performance.now() - drag.current.startTs;
    drag.current.active = false;
    setGrabbing(false);

    // **클릭과 드래그를 여기서 가른다.** 둘 다 만족해야 클릭이다 —
    // 거리만 보면 지구본을 잡아 세워 뒀다 놓을 때 나라가 선택된다.
    if (isTap({ movedPx: drag.current.moved, heldMs })) {
      const found = engine.geo ? hitCountry(engine.projection, engine.geo.countries, x, y) : null;
      if (found) onPick(found.code, found.centroid);
      return;
    }
    engine.inertia.release(drag.current.velocity);
    engine.inertiaY.release(drag.current.velocityY);
  }

  function onPointerLeave() {
    clearHover();
  }

  return (
    <div
      aria-hidden
      // **5개국 밖에서는 커서가 바뀌지 않는다** — 반응 없음이 "선택 불가"의 유일한 신호다
      // (005 US1 Acceptance 4). 안내 문구를 띄우면 그것부터 읽히고 지구본이 뒤로 밀린다.
      className={
        // `pointer-events-auto`가 필요하다 — 뉴스 페이지가 자기 상자를 통째로
        // `pointer-events-none`으로 두기 때문이다(`AGENTS.md §7`). 그 상자가 이 판보다
        // 위에 그려지므로, 상자를 투명하게 두지 않으면 이 판에 포인터가 닿지 않는다.
        "pointer-events-auto fixed inset-y-0 left-0 right-0 -z-10 touch-none " +
        "sm:transition-[left] " +
        RAIL_SHIFT +
        " " +
        rail.inset +
        " " +
        (grabbing ? "cursor-grabbing" : hovered ? "cursor-pointer" : "cursor-grab")
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
    >
      {/*
        판의 자식이어도 실제 패널은 여기에 갇히지 않는다. `CountryTooltip`이 쓰는
        `TooltipPanel`은 `#tooltip-root`로 포털하므로 이 판의 `aria-hidden`·`-z-10`·`touch-none`을
        물려받지 않는다(`components/ui/Tooltip.tsx` · 005 FR-004).
      */}
      {cursor && tooltip?.(cursor.clientX, cursor.clientY)}
    </div>
  );
}
