import { HALO_OUTER, type Sphere } from "./light";

/**
 * 별 배경 (005 FR-036 · `screens.md §2-8` ②).
 *
 * **지구본 뒤에 있어야 한다.** 2026-09-04까지는 `@utility starfield`가 뉴스 페이지의 콘텐츠
 * 상자(z-20)에 걸려 있어서 **별이 배경 지구본(z-0) 앞을 지나갔고**, 그것이 지구본을 원판처럼
 * 보이게 하는 원인 중 하나였다. 이제 배경 슬롯의 별 캔버스가 그리고, **지구본 자리는
 * `destination-out`으로 파낸다** — 마스크와 달리 투영이 아는 `cx`·`cy`·`r`을 그대로 쓰므로
 * 패널이 열려 지구본이 옮겨 앉아도 파낸 자리가 저절로 따라간다.
 *
 * **입체감에 실제로 기여하는 것은 시차다.** 지구본은 가만히 있고 별만 층마다 다른 속도로
 * 밀리면 지구본이 별보다 앞에 있다는 신호가 된다.
 *
 * **React 컴포넌트가 아니다**(`screens.md §6`). 렌더 상태를 React에 두면 60fps로 리렌더가
 * 돌고, 포인터 좌표를 `setState`로 받으면 포인터가 움직이는 동안 그 리렌더가 계속된다.
 */

/** 별 하나가 맡는 면적. 고정 개수로 두면 넓은 화면은 비고 좁은 화면은 빽빽해진다. */
export const STAR_AREA_PER_PX2 = 9000;
/** 상한. 1920×1080에서 여기 걸린다. */
export const STAR_MAX = 220;
/** 알파 상한 (`screens.md §2-8` 불투명도 표). 반짝임도 이 값을 넘지 못한다. */
export const STAR_ALPHA_MAX = 0.28;

export const STAR_LAYERS = 3;

/**
 * 층별 시차 최대 이동. 포인터가 뷰포트 중앙에서 가장자리까지 갈 때의 값이다.
 * 0번이 가장 먼 층이라 가장 조금 움직인다.
 */
export const PARALLAX_MAX_PX = [6, 14, 26] as const;

/** 층별 표류 속도(px/초). **가장 느린 층이 60초에 약 10px이다** — 자전 90초와 같은 이유다. */
export const DRIFT_PX_PER_SEC = [10 / 60, 18 / 60, 30 / 60] as const;

/** 반짝임 진폭. 알파의 ±20% 안에서만 흔든다 — 시선을 끌면 배경이 콘텐츠보다 먼저 읽힌다. */
export const TWINKLE_AMPLITUDE = 0.2;
/** 반짝임 각속도(rad/초). 별마다 위상이 달라서 한꺼번에 깜빡이지 않는다. */
export const TWINKLE_RATE = 0.7;

export interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  phase: number;
  /** 0이 가장 먼 층이다. */
  layer: number;
}

export function starCount(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 0;
  return Math.min(STAR_MAX, Math.round((width * height) / STAR_AREA_PER_PX2));
}

/**
 * 별을 배치한다. **크기가 바뀔 때만 부른다** — 매 프레임 만들면 별이 프레임마다 다른 자리에
 * 나타나서 배경이 지글거린다.
 *
 * `rand`를 인자로 받는 이유는 테스트에서 결과를 고정하기 위해서다.
 */
export function createStars(width: number, height: number, rand: () => number = Math.random): Star[] {
  const stars: Star[] = [];
  const count = starCount(width, height);
  for (let i = 0; i < count; i += 1) {
    // 층을 돌아가며 배정한다 — 무작위로 뽑으면 좁은 화면에서 한 층이 비기도 한다.
    const layer = i % STAR_LAYERS;
    const depth = layer / (STAR_LAYERS - 1);
    stars.push({
      x: rand() * width,
      y: rand() * height,
      // 먼 층은 작고 흐리다. 그것이 거리로 읽힌다.
      size: layer === STAR_LAYERS - 1 ? 1.5 : 1,
      alpha: STAR_ALPHA_MAX * (0.55 + 0.45 * depth),
      phase: rand() * Math.PI * 2,
      layer,
    });
  }
  return stars;
}

/**
 * 포인터가 만드는 시차의 **목표값**. 뷰포트 중앙이 0이고 가장자리가 ±1이다.
 *
 * 엔진이 이 값으로 매 프레임 다가간다 — 즉시 바꾸면 포인터를 움직일 때마다 배경이 튄다.
 *
 * **감속 모드에서는 정확히 0이다.** 이것을 테스트로 잡아 두지 않으면 접근성 요구가 조용히
 * 사라진다.
 */
export function parallaxTarget(
  pointer: { x: number; y: number } | null,
  width: number,
  height: number,
  reduced: boolean,
): [number, number] {
  if (reduced || !pointer || width <= 0 || height <= 0) return [0, 0];
  return [clampUnit((pointer.x / width) * 2 - 1), clampUnit((pointer.y / height) * 2 - 1)];
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** 층 하나의 이동량. 시차와 표류를 합친 값이다. */
export function layerOffset(
  layer: number,
  parallax: readonly [number, number],
  seconds: number,
  reduced: boolean,
): [number, number] {
  const max = PARALLAX_MAX_PX[layer] ?? 0;
  const drift = reduced ? 0 : (DRIFT_PX_PER_SEC[layer] ?? 0) * seconds;
  // 표류는 대각선이고 세로가 조금 느리다 — 두 축이 같으면 45도 줄무늬로 보인다.
  return [max * parallax[0] + drift, max * parallax[1] + drift * 0.6];
}

/**
 * 화면 밖으로 나간 별은 반대편에서 다시 들어온다. 표류가 한 방향이라 감싸지 않으면
 * 1분쯤 뒤에 한쪽이 비어 버린다.
 */
export function wrap(value: number, span: number): number {
  if (span <= 0) return 0;
  return ((value % span) + span) % span;
}

/**
 * 이 프레임의 별을 그린다.
 *
 * `shadowBlur`를 쓰지 않는다 — 화소당 비용이 커서 별 200개에 걸면 프레임 예산을 혼자 다 쓴다.
 * 1px 점은 `arc`보다 `fillRect`가 싸다.
 */
export function drawStars(
  canvas: HTMLCanvasElement,
  stars: readonly Star[],
  options: {
    color: string;
    /** 엔진이 누적한 시간(ms). */
    timeMs: number;
    parallax: readonly [number, number];
    reduced: boolean;
    /** 파낼 지구본. 아직 크기를 모르면 `null`. */
    occluder: Sphere | null;
    /**
     * 파내는 고리의 바깥 반지름 비율. **후광의 폭과 같아야 한다**(`light.ts`의 `HALO_OUTER`) —
     * 후광보다 넓게 파내면 지구본 둘레에 별 없는 띠가 남고, 좁게 파내면 후광 위로 별이 비친다.
     * 주지 않으면 그 상수의 값을 그대로 쓴다.
     */
    haloOuter?: number;
  },
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 투영과 같은 규칙이다 — 백킹 스토어만 DPR배이고 그리는 좌표는 CSS 픽셀이다.
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  ctx.clearRect(0, 0, width, height);

  const seconds = options.timeMs / 1000;
  ctx.fillStyle = options.color;
  for (const star of stars) {
    const [dx, dy] = layerOffset(star.layer, options.parallax, seconds, options.reduced);
    const twinkle = options.reduced ? 1 : 1 + TWINKLE_AMPLITUDE * Math.sin(seconds * TWINKLE_RATE + star.phase);
    ctx.globalAlpha = Math.min(STAR_ALPHA_MAX, star.alpha * twinkle);
    ctx.fillRect(wrap(star.x + dx, width), wrap(star.y + dy, height), star.size, star.size);
  }
  ctx.globalAlpha = 1;

  if (options.occluder && options.occluder.r > 0) {
    punchGlobe(ctx, options.occluder, options.haloOuter ?? HALO_OUTER);
  }
}

/**
 * 지구본이 가리는 별을 지운다.
 *
 * 후광 폭(`HALO_OUTER` — 랜딩과 앱이 같은 값이다)까지 부드럽게 걷어내서 대기에 가려진 것처럼 보이게
 * 한다. 검정은 색이 아니라 마스크의 알파다 — `destination-out`은 알파만 본다.
 */
function punchGlobe(ctx: CanvasRenderingContext2D, { cx, cy, r }: Sphere, haloOuter: number): void {
  const outer = r * haloOuter;
  const mask = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer);
  mask.addColorStop(0, "rgb(0 0 0 / 1)");
  mask.addColorStop(r / outer, "rgb(0 0 0 / 1)");
  mask.addColorStop(1, "rgb(0 0 0 / 0)");

  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = mask;
  ctx.beginPath();
  ctx.arc(cx, cy, outer, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
