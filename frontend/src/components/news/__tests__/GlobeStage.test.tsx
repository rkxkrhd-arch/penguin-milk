import { act, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CountryCode } from "@/api/news";
import { useGlobeStore } from "@/lib/globe/store";
import { GlobeStage } from "../GlobeStage";

const mocks = vi.hoisted(() => ({
  getEngine: vi.fn(),
  hitCountry: vi.fn(),
}));

vi.mock("@/lib/globe/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/globe/engine")>();
  return { ...actual, getEngine: mocks.getEngine };
});

vi.mock("@/lib/globe/hit", () => ({ hitCountry: mocks.hitCountry }));

let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;

function runFrame(): void {
  const pending = [...frames.values()];
  frames.clear();
  act(() => {
    for (const callback of pending) callback(16);
  });
}

function renderStage(options?: {
  onHoverChange?: (code: CountryCode | null) => void;
  tooltip?: (clientX: number, clientY: number) => ReactNode;
}) {
  const canvas = document.createElement("canvas");
  Object.defineProperties(canvas, {
    clientWidth: { configurable: true, value: 400 },
    clientHeight: { configurable: true, value: 300 },
  });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 400,
    height: 300,
    right: 400,
    bottom: 300,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  mocks.getEngine.mockReturnValue({
    canvas,
    geo: { countries: [] },
    projection: {},
    // 누를 때만 쓰인다. 드래그 분기는 `projection.rotate`를 부르므로 그쪽까지 가는 케이스는 없다.
    inertia: { grab: vi.fn() },
    inertiaY: { grab: vi.fn() },
  });

  const rendered = render(
    <GlobeStage
      onPick={() => {}}
      onHoverChange={options?.onHoverChange}
      tooltip={options?.tooltip}
    />,
  );
  const stage = rendered.container.firstElementChild as HTMLDivElement;
  // jsdom에는 포인터 캡처가 없다. 누르는 경로가 여기서 죽지 않게 자리만 채운다.
  stage.setPointerCapture = vi.fn();
  return { ...rendered, stage };
}

beforeEach(() => {
  useGlobeStore.getState().leaveStage();
  mocks.getEngine.mockReset();
  mocks.hitCountry.mockReset();
  frames = new Map();
  nextFrame = 1;
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    }),
  );
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      frames.delete(id);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GlobeStage — 호버 처리", () => {
  it("★ 나라 밖을 지나는 동안에는 호버 변경을 알리지 않는다", () => {
    const onHoverChange = vi.fn();
    mocks.hitCountry.mockReturnValue(null);
    const { stage } = renderStage({ onHoverChange });

    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    runFrame();
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 50 });
    runFrame();

    expect(mocks.hitCountry).toHaveBeenCalledTimes(2);
    expect(onHoverChange).not.toHaveBeenCalled();
  });

  it("★ 같은 나라 안에서 여러 번 움직여도 호버 변경은 한 번만 알린다", () => {
    const onHoverChange = vi.fn();
    mocks.hitCountry.mockReturnValue({ code: "kr", centroid: [127, 37] });
    const { stage } = renderStage({ onHoverChange });

    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    runFrame();
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 50 });
    runFrame();
    fireEvent.pointerMove(stage, { clientX: 60, clientY: 70 });
    runFrame();

    expect(mocks.hitCountry).toHaveBeenCalledTimes(3);
    expect(onHoverChange).toHaveBeenCalledTimes(1);
    expect(onHoverChange).toHaveBeenCalledWith("kr");
  });

  it("★ 같은 나라 안에서도 툴팁은 최신 커서 좌표를 따라간다", () => {
    const onHoverChange = vi.fn();
    mocks.hitCountry.mockReturnValue({ code: "kr", centroid: [127, 37] });
    const { stage, container } = renderStage({
      onHoverChange,
      tooltip: (clientX, clientY) => (
        <output data-client-x={clientX} data-client-y={clientY}>
          대한민국
        </output>
      ),
    });

    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    runFrame();
    expect(container.querySelector("output")).toHaveAttribute("data-client-x", "20");
    expect(container.querySelector("output")).toHaveAttribute("data-client-y", "30");

    fireEvent.pointerMove(stage, { clientX: 80, clientY: 90 });
    runFrame();
    expect(container.querySelector("output")).toHaveAttribute("data-client-x", "80");
    expect(container.querySelector("output")).toHaveAttribute("data-client-y", "90");
    expect(onHoverChange).toHaveBeenCalledTimes(1);
  });

  it("★ 한 프레임 안의 포인터 이동은 마지막 좌표로 한 번만 히트 테스트한다", () => {
    mocks.hitCountry.mockReturnValue({ code: "kr", centroid: [127, 37] });
    const { stage } = renderStage();

    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 50 });
    fireEvent.pointerMove(stage, { clientX: 60, clientY: 70 });

    expect(mocks.hitCountry).not.toHaveBeenCalled();
    runFrame();
    expect(mocks.hitCountry).toHaveBeenCalledTimes(1);
    expect(mocks.hitCountry).toHaveBeenCalledWith(expect.anything(), [], 60, 70);
  });

  it("★ 판을 떠나면 예약해 둔 판정까지 취소한다 — 남기면 떠난 뒤에 툴팁이 되살아난다", () => {
    const onHoverChange = vi.fn();
    mocks.hitCountry.mockReturnValue({ code: "kr", centroid: [127, 37] });
    const { stage, container } = renderStage({
      onHoverChange,
      tooltip: (clientX) => <output data-client-x={clientX}>대한민국</output>,
    });

    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    runFrame();
    expect(container.querySelector("output")).not.toBeNull();

    // 떠나기 직전의 이동이 프레임을 예약해 둔 상태다.
    fireEvent.pointerMove(stage, { clientX: 40, clientY: 50 });
    fireEvent.pointerLeave(stage);

    expect(onHoverChange).toHaveBeenLastCalledWith(null);
    expect(container.querySelector("output")).toBeNull();

    // 취소했으므로 돌릴 프레임이 없다. 남아 있었다면 여기서 툴팁이 다시 섰다.
    runFrame();
    expect(mocks.hitCountry).toHaveBeenCalledTimes(1);
    expect(container.querySelector("output")).toBeNull();
  });

  it("★ 누른 뒤에 도착한 판정은 끼어들지 않는다 — 돌리는 중에 툴팁이 다시 뜨면 안 된다", () => {
    const onHoverChange = vi.fn();
    mocks.hitCountry.mockReturnValue({ code: "kr", centroid: [127, 37] });
    const { stage, container } = renderStage({
      onHoverChange,
      tooltip: (clientX) => <output data-client-x={clientX}>대한민국</output>,
    });

    // 예약해 두고 그 프레임이 오기 **전에** 드래그가 시작되는 순서다.
    fireEvent.pointerMove(stage, { clientX: 20, clientY: 30 });
    fireEvent.pointerDown(stage, { clientX: 20, clientY: 30, pointerId: 1 });
    runFrame();

    expect(mocks.hitCountry).not.toHaveBeenCalled();
    expect(onHoverChange).not.toHaveBeenCalled();
    expect(container.querySelector("output")).toBeNull();
  });
});
