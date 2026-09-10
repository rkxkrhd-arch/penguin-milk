import { geoPath, type GeoProjection } from "d3-geo";
import type { GlobeGeo } from "./geo";
import type { CountryCode } from "@/api/news";
import { alphaScale, paletteVersion, readPalette } from "./palette";
import {
  HALO,
  LIT_MID,
  LIT_TOP,
  SHADOW_BOTTOM,
  SHADOW_MID,
  haloGeometry,
  litGeometry,
  shadowGeometry,
  type Sphere,
} from "./light";
import type { GlobeHalo } from "./store";

/**
 * 지구본 렌더 (T028 · FR-001·003·004 · `screens.md §2-8`).
 *
 * **색은 토큰에서만 읽는다**(AGENTS.md §1) — `palette.ts`를 지난다.
 *
 * <p><b>그리는 순서가 규칙이다</b>(2026-09-04 · `screens.md §2-8`).
 *
 * <ol>
 *   <li>대기 후광 — 원판 밖의 고리</li>
 *   <li>구체 솔리드</li>
 *   <li><b>밝은 쪽</b> — 육지보다 <b>먼저</b></li>
 *   <li>육지 177개 + 윤곽선</li>
 *   <li>열람 5개국 식별색</li>
 *   <li><b>어두운 쪽 종말선</b> — 육지 <b>위에</b></li>
 * </ol>
 *
 * <p><b>외곽선은 없다</b>(2026-09-04). 경계는 후광과 종말선 둘이 만든다 — 아래 마지막 주석 참고.
 *
 * <p><b>밝히는 층과 어둡게 하는 층을 육지 앞뒤로 나눈 것이 요점이다.</b> 음영을 통째로 육지
 * 위로 올리면 하이라이트가 육지까지 흰색으로 덮어 FR-001이 요구하는 육지와 바다의 구분이
 * 사라진다. 반대로 통째로 육지 아래에 두면 2026-09-04 이전처럼 육지가 평평하게 얹혀 표면이
 * 림 쪽으로 돌아가지 않는다.
 */

/**
 * 그라디언트는 `(cx, cy, r)`이 바뀔 때만 만든다.
 *
 * 이 셋은 크기가 변할 때와 패널 애니메이션 0.6초 동안에만 바뀌므로 평소에는 한 번 만든 것을
 * 계속 쓴다. `readPalette()`가 토큰을 캐시하는 것과 같은 이유다. 팔레트 판 번호를 키에 넣어
 * 테마가 바뀌면 함께 버려진다 — 구운 그라디언트는 토큰이 바뀐 것을 모른다.
 */
interface Baked {
  key: string;
  halo: CanvasGradient;
  lit: CanvasGradient;
  shadow: CanvasGradient;
}

let baked: Baked | null = null;

function gradients(
  ctx: CanvasRenderingContext2D,
  sphere: Sphere,
  colors: Record<string, string>,
  halo: GlobeHalo,
): Baked {
  // 후광 폭도 키에 든다 — 랜딩에 들어오고 나갈 때 바뀌는 값이라, 빼면 굽은 고리가 그대로 남는다.
  const key = `${paletteVersion()}|${halo}|${Math.round(sphere.cx)}|${Math.round(sphere.cy)}|${Math.round(sphere.r)}`;
  if (baked && baked.key === key) return baked;

  const globe = colors["--color-globe"];
  const litColor = colors["--color-globe-lit"];
  const shadowColor = colors["--color-globe-shadow"];

  const ring = HALO[halo];
  const haloRing = haloGeometry(sphere, ring.outer);
  const haloGradient = ctx.createRadialGradient(
    haloRing.x0,
    haloRing.y0,
    haloRing.r0,
    haloRing.x1,
    haloRing.y1,
    haloRing.r1,
  );
  haloGradient.addColorStop(0, alphaScale(globe, ring.alpha));
  haloGradient.addColorStop(1, alphaScale(globe, 0));

  const lit = litGeometry(sphere);
  const litGradient = ctx.createRadialGradient(lit.x, lit.y, lit.r0, lit.x, lit.y, lit.r1);
  litGradient.addColorStop(0, alphaScale(litColor, LIT_TOP));
  litGradient.addColorStop(0.55, alphaScale(litColor, LIT_MID));
  litGradient.addColorStop(1, alphaScale(litColor, 0));

  const shadow = shadowGeometry(sphere);
  const shadowGradient = ctx.createRadialGradient(
    shadow.x,
    shadow.y,
    shadow.r0,
    shadow.x,
    shadow.y,
    shadow.r1,
  );
  shadowGradient.addColorStop(0, alphaScale(shadowColor, 0));
  shadowGradient.addColorStop(0.55, alphaScale(shadowColor, SHADOW_MID));
  shadowGradient.addColorStop(1, alphaScale(shadowColor, SHADOW_BOTTOM));

  baked = {
    key,
    halo: haloGradient,
    lit: litGradient,
    shadow: shadowGradient,
  };
  return baked;
}

/** 테스트·HMR 정리용. 팔레트를 버릴 때 함께 부른다. */
export function invalidateGradients(): void {
  baked = null;
}

export function renderGlobe(
  canvas: HTMLCanvasElement,
  projection: GeoProjection,
  geo: GlobeGeo | null,
  hovered: CountryCode | null,
  /** 업종 통계 호버 시 밝게 그릴 국가 (FR-023). 비어 있으면 강조 없음. */
  highlighted: readonly CountryCode[] = [],
  /** 대기 후광의 폭. 랜딩만 `thin`이다(`store.ts`의 `halo`). */
  halo: GlobeHalo = "normal",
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
  if (r <= 0) return;

  const sphere: Sphere = { cx, cy, r };
  const g = gradients(ctx, sphere, colors, halo);

  // ── ③ 대기 후광 — 원판 **밖**의 고리(§2-8 ③). 하드 엣지를 풀어 주는 층이고, 밝은 쪽이
  //    더 넓게 번진다. 원판 안쪽으로 들어온 부분은 바로 아래에서 구체가 덮는다.
  //    폭은 화면이 선언한다 — 밤하늘 위의 랜딩만 얇다(`light.ts`의 `HALO_OUTER_THIN`).
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * HALO[halo].outer, 0, Math.PI * 2);
  ctx.fillStyle = g.halo;
  ctx.fill();
  ctx.restore();

  // ── 구체 솔리드 + **밝은 쪽**(§2-8 ④). 하이라이트를 여기서 끝내는 이유는 육지가 흰색에
  //    묻히지 않게 하기 위해서다 — 위 파일 주석 참고.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = colors["--color-globe"];
  ctx.fill();
  ctx.fillStyle = g.lit;
  ctx.fill();
  ctx.restore();

  if (geo) {
    // ── 육지 177개 — 윤곽선만으로는 바다와 구분이 안 된다(FR-001).
    ctx.save();
    ctx.beginPath();
    for (const feature of geo.land) path(feature);
    ctx.fillStyle = colors["--color-globe-land"];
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

  /*
   * ── **어두운 쪽 종말선 — 육지 위에 얹는다**(§2-8 ④).
   *
   * 표면이 림 쪽으로 돌아가는 느낌은 이 층이 만든다. 2026-09-04 이전에는 음영을 육지보다
   * 먼저 그려서 육지와 국가색이 음영 위에 평평하게 얹혀 있었다.
   *
   * ⚠️ 진하기 상한은 `--color-globe-shadow`(`ink` 30%)이고 **올리려면 스펙을 먼저 고쳐야
   * 한다.** 이 상한이 §2-9의 대비 값을 계산한 근거이고, `light.test.ts`가 여기서 나오는
   * 가장 어두운 지점(`#88a3c7`)을 그대로 단언한다. 그 위에 얹히는 카드의 3급 텍스트를
   * `ink-dim`으로 올려 둔 것도 이 상한을 지키기 위한 대가다(§2-6).
   */
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g.shadow;
  ctx.fill();
  ctx.restore();

  /*
   * ── **외곽선을 그리지 않는다** (2026-09-04 오너 결정).
   *
   * ⚠️ **`screens.md §2-8`은 아직 층 ⑤로 rim을 적고 있다. 확정되면 그 절을 고쳐야 한다**
   * (헌법 I — 조용히 다르게 짜지 않는다).
   *
   * 처음에는 균일하던 70% rim을 광원 축을 따라 85%에서 15%로 변하게 바꿨는데, 방향을 줘도
   * 결국 **원의 자리를 선으로 한 번 더 말하는 층**이다. 경계는 이미 둘이 만든다 — 밝은 쪽은
   * 후광(③)이 풀어 주고, 어두운 쪽은 종말선(④)이 톤으로 세운다. 그 위에 선을 얹으면 방향이
   * 있어도 "테두리가 있는 원"으로 읽힌다.
   *
   * `--color-globe`와 배경이 1.37:1이라 rim이 필요하다던 것이 §2-1의 근거였는데, 그 계산은
   * **구체가 솔리드 한 장이던 때의 것**이다. 지금은 가장 어두운 지점이 배경과 2.38:1이라
   * 어두운 쪽은 선 없이도 선다. 밝은 쪽이 녹아드는 것은 없애야 할 문제가 아니라 이 설계가
   * 노리는 것이다.
   */
}
