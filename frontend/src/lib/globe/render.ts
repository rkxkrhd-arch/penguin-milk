import { geoPath, type GeoProjection } from "d3-geo";
import type { GlobeGeo } from "./geo";
import type { CountryCode } from "@/api/news";

/**
 * 지구본 렌더 (T028 · FR-001·003·004 · screens.md §2-8).
 *
 * **색은 `globals.css` 토큰에서만 읽는다.** 인라인 hex를 쓰면 라이트/다크 전환과
 * §2-9 대비 검증이 무의미해진다(AGENTS.md §1). 캔버스는 CSS 변수를 직접 못 읽으므로
 * `getComputedStyle`로 한 번 뽑아 캐시한다.
 */

/** 토큰을 매 프레임 읽으면 60fps × `getComputedStyle`이다 — 강제 리플로가 걸린다. */
let palette: Record<string, string> | null = null;

const TOKENS = [
  "--color-globe",
  "--color-ink",
  "--color-neon-blue",
  "--color-line-faint",
  "--color-country-kr",
  "--color-country-us",
  "--color-country-cn",
  "--color-country-jp",
  "--color-country-de",
] as const;

function readPalette(): Record<string, string> {
  if (palette) return palette;
  const style = getComputedStyle(document.documentElement);
  const read: Record<string, string> = {};
  for (const token of TOKENS) read[token] = style.getPropertyValue(token).trim();
  palette = read;
  return read;
}

/** 테마가 바뀌면 다시 읽게 한다. */
export function invalidatePalette(): void {
  palette = null;
}

export function renderGlobe(
  canvas: HTMLCanvasElement,
  projection: GeoProjection,
  geo: GlobeGeo | null,
  hovered: CountryCode | null,
  /** 업종 통계 호버 시 밝게 그릴 국가 (FR-023). 비어 있으면 강조 없음. */
  highlighted: readonly CountryCode[] = [],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const colors = readPalette();

  /*
   * **투영은 CSS 픽셀 좌표계다**(engine.resizeToHost). 백킹 스토어는 DPR배 크므로
   * 컨텍스트를 그만큼 확대해서 그린다 — 그리는 좌표와 히트 테스트 좌표가 같아진다.
   * 투영에 DPR을 곱하면 눈에 보이는 나라와 눌리는 나라가 달라진다.
   */
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

  const path = geoPath(projection, ctx);
  const [cx, cy] = projection.translate();
  const r = projection.scale();

  // ── 구체 — `--color-globe` 솔리드 위에 구형 음영. 배경과 1.37:1이라 이 음영과 rim이
  //    없으면 지구본이 배경에 묻힌다(screens.md §2-8).
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = colors["--color-globe"];
  ctx.fill();

  const shade = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
  shade.addColorStop(0, "rgb(255 255 255 / 0.55)");
  shade.addColorStop(1, "rgb(13 43 87 / 0.30)");
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.restore();

  if (geo) {
    // ── 육지 177개 — 윤곽선만으로는 바다와 구분이 안 된다(FR-001).
    ctx.save();
    ctx.beginPath();
    for (const feature of geo.land) path(feature);
    ctx.fillStyle = "rgb(255 255 255 / 0.55)";
    ctx.fill();
    ctx.strokeStyle = colors["--color-line-faint"];
    ctx.lineWidth = 0.5;
    ctx.stroke();
    ctx.restore();

    // ── 열람 5개국 — 국가 식별색 솔리드(FR-003). 의미색과 다른 축이라 섞지 않는다.
    for (const country of geo.countries) {
      ctx.save();
      ctx.beginPath();
      path(country.feature);
      ctx.fillStyle = colors[`--color-country-${country.code}`];
      /*
       * **밝기 하나로 끝낸다**(FR-004·023). 테두리를 더하면 5개국이 서로 다른 두께로 보이고,
       * 국가색이 이미 식별자라 색을 바꾸면 뜻이 갈린다.
       *
       * 업종 행에 호버 중이면(`highlighted`가 비어 있지 않으면) **그 목록의 국가만 밝고
       * 나머지는 더 흐려진다** — 강조는 "밝게"가 아니라 "대비"로 만들어야 눈에 띈다.
       */
      const dimmed = highlighted.length > 0 && !highlighted.includes(country.code);
      ctx.globalAlpha = dimmed ? 0.22 : hovered === country.code || highlighted.includes(country.code) ? 1 : 0.72;
      ctx.fill();
      ctx.restore();
    }
  }

  // ── 대기권 rim — 배경에서 떼어내는 마지막 장치. neon-blue 70%(screens.md §2-8).
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = colors["--color-neon-blue"];
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = Math.max(1, r * 0.006);
  ctx.stroke();
  ctx.restore();
}
