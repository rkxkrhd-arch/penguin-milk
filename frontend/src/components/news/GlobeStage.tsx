"use client";

import { useEffect, useRef, useState } from "react";
import type { CountryCode } from "@/api/news";
import { getEngine } from "@/lib/globe/engine";
import { hitCountry } from "@/lib/globe/hit";
import { isTap } from "@/lib/globe/inertia";
import { toProjectionPoint, type CanvasBox } from "@/lib/globe/point";
import { useGlobeStore } from "@/lib/globe/store";

/**
 * 지구본 무대 (T027 · FR-002·004).
 *
 * 마운트되면 자기 컨테이너를 `store.hostEl`로 등록해 **전역 캔버스를 여기로 데려온다**
 * (엔진이 `appendChild`로 옮긴다 — 재생성이 아니다). 언마운트하면 배경으로 돌려보낸다.
 *
 * `"use client"`이고 `window`·`document`는 이 안에서만 만진다(AGENTS.md §8).
 */

/** 화면 픽셀 → 회전 각도. 지구본을 손으로 굴리는 감각에 맞춘 값이다. */
const DEG_PER_PX = 0.28;

export function GlobeStage({
  onPick,
  onHoverChange,
}: {
  onPick: (code: CountryCode, centroid: [number, number]) => void;
  onHoverChange?: (hover: { code: CountryCode; x: number; y: number } | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mount = useGlobeStore((s) => s.mount);
  const unmount = useGlobeStore((s) => s.unmount);
  const hover = useGlobeStore((s) => s.hover);
  const [grabbing, setGrabbing] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    mount(host);
    return () => unmount();
  }, [mount, unmount]);

  /**
   * 드래그 상태. **ref에 둔다** — 포인터 이동마다 `setState`를 하면 초당 수십 번 리렌더고,
   * 이 값들은 화면에 그려지지 않는다.
   */
  const drag = useRef({ active: false, lastX: 0, startX: 0, startY: 0, startTs: 0, moved: 0, lastTs: 0, velocity: 0 });

  /**
   * 좌표 되돌리기의 기준은 **컨테이너가 아니라 캔버스**다.
   *
   * 패널이 열리면 캔버스에 `scale(1.35) translate(...)`가 걸리는데(`screens.md §3` 예외 2),
   * 컨테이너에는 안 걸린다. 컨테이너 기준으로 재면 **화면에 보이는 자리와 판정이 어긋난다**.
   * `getBoundingClientRect()`는 변환을 반영하고 `clientWidth`는 변환 전 레이아웃 크기라,
   * 둘의 비로 투영 좌표계(CSS 픽셀)로 되돌린다.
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
    engine.inertia.grab(); // 돌던 관성을 즉시 세운다
    const [x] = point;
    drag.current = { active: true, lastX: x, startX: x, startY: e.clientY, startTs: performance.now(), moved: 0, lastTs: performance.now(), velocity: 0 };
    setGrabbing(true);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const engine = getEngine();
    if (!engine) return;
    const point = localPoint(e);
    if (!point) return;
    const [x, y] = point;

    if (drag.current.active) {
      // x가 이미 투영 좌표계라 dx도 그렇다 — 확대된 상태에서 1.35배 빨리 도는 문제가 여기서 사라진다.
      const dx = x - drag.current.lastX;
      const now = performance.now();
      const dt = now - drag.current.lastTs;
      drag.current.lastX = x;
      drag.current.lastTs = now;
      drag.current.moved += Math.abs(dx);
      // 마지막 순간의 각속도를 기억한다 — 놓을 때 관성의 초기값이 된다.
      if (dt > 0) drag.current.velocity = (dx * DEG_PER_PX * 1000) / dt;

      const [lambda, phi] = engine.projection.rotate();
      engine.projection.rotate([lambda + dx * DEG_PER_PX, phi]);
      return;
    }

    // 드래그 중이 아닐 때만 호버를 본다 — 돌리는 중에 툴팁이 따라다니면 시선이 흔들린다.
    const found = engine.geo ? hitCountry(engine.projection, engine.geo.countries, x, y) : null;
    hover(found?.code ?? null);
    onHoverChange?.(found ? { code: found.code, x, y } : null);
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
  }

  function onPointerLeave() {
    hover(null);
    onHoverChange?.(null);
  }

  const hovered = useGlobeStore((s) => s.hoveredCountry);

  return (
    <div
      ref={hostRef}
      // **5개국 밖에서는 커서가 바뀌지 않는다** — 반응 없음이 "선택 불가"의 유일한 신호다
      // (US1 Acceptance 4). 안내 문구를 띄우면 그것부터 읽히고 지구본이 뒤로 밀린다.
      className={
        "relative aspect-square w-full touch-none " +
        (grabbing ? "cursor-grabbing" : hovered ? "cursor-pointer" : "cursor-grab")
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
    />
  );
}
