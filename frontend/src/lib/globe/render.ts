import { geoCentroid, geoDistance, geoPath, type GeoProjection } from "d3-geo";
import type { GlobeGeo } from "./geo";
import type { CountryCode } from "@/api/news";
import { alphaScale, paletteVersion, readPalette } from "./palette";
import { flagImage, flagSpanDeg, flagTransform } from "./flags";
import {
  COUNTRY_GLOW,
  countryPaint,
  HALO_ALPHA,
  HALO_OUTER,
  LIT_MID,
  LIT_TOP,
  SHADOW_BOTTOM,
  SHADOW_MID,
  haloGeometry,
  litGeometry,
  shadowGeometry,
  type Sphere,
} from "./light";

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
  /** 육지용 — `lit`과 **같은 기하**에 색만 다르다. 광원이 하나이므로 두 층이 같은 방향을 받는다. */
  landLit: CanvasGradient;
  shadow: CanvasGradient;
}

let baked: Baked | null = null;

function gradients(
  ctx: CanvasRenderingContext2D,
  sphere: Sphere,
  colors: Record<string, string>,
): Baked {
  const key = `${paletteVersion()}|${Math.round(sphere.cx)}|${Math.round(sphere.cy)}|${Math.round(sphere.r)}`;
  if (baked && baked.key === key) return baked;

  const litColor = colors["--color-globe-lit"];
  const landLitColor = colors["--color-globe-land-lit"];
  const shadowColor = colors["--color-globe-shadow"];
  const atmosphere = colors["--color-globe-atmosphere"];

  const haloRing = haloGeometry(sphere, HALO_OUTER);
  const haloGradient = ctx.createRadialGradient(
    haloRing.x0,
    haloRing.y0,
    haloRing.r0,
    haloRing.x1,
    haloRing.y1,
    haloRing.r1,
  );
  haloGradient.addColorStop(0, alphaScale(atmosphere, HALO_ALPHA));
  haloGradient.addColorStop(1, alphaScale(atmosphere, 0));

  const lit = litGeometry(sphere);
  const litGradient = ctx.createRadialGradient(lit.x, lit.y, lit.r0, lit.x, lit.y, lit.r1);
  litGradient.addColorStop(0, alphaScale(litColor, LIT_TOP));
  litGradient.addColorStop(0.55, alphaScale(litColor, LIT_MID));
  litGradient.addColorStop(1, alphaScale(litColor, 0));

  /*
   * 육지의 빛 — 같은 기하, 다른 색 (2026-09-14).
   *
   * 그전에는 육지가 flat 채움이라 조명이 걸리지 않았고, 그래서 구체 위에 종이를 오려 붙인 것처럼
   * 보였다. 바다와 **같은 `lit` 기하**를 쓰므로 광원이 둘로 갈라지지 않는다.
   */
  const landLitGradient = ctx.createRadialGradient(lit.x, lit.y, lit.r0, lit.x, lit.y, lit.r1);
  landLitGradient.addColorStop(0, alphaScale(landLitColor, LIT_TOP));
  landLitGradient.addColorStop(0.55, alphaScale(landLitColor, LIT_MID));
  landLitGradient.addColorStop(1, alphaScale(landLitColor, 0));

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
    landLit: landLitGradient,
    shadow: shadowGradient,
  };
  return baked;
}

/** 국가 코드 글자를 두르는 어두운 외곽선의 굵기(px). 대비의 근거는 `drawCountryCodes`에 있다. */
export const CODE_OUTLINE_WIDTH = 3;

/** 해안선과 국경의 굵기(CSS px). 세기는 `--color-globe-border`의 알파가 정한다. */
export const BORDER_WIDTH = 0.6;


/**
 * 열람 5개국을 두르는 선의 굵기 — 상태마다 한 단씩 (2026-09-15 오너 요청).
 *
 * <p>일반 국경선(`BORDER_WIDTH`)보다 두껍다. 색이 이미 다르지만(`--color-globe-target`),
 * 굵기까지 달라야 구체가 작게 그려지는 화면에서도 다섯이 먼저 보인다.
 *
 * <p><b>색은 세 상태가 같다.</b> 가리킴과 고름은 굵기와 번짐이 가른다 — 시안을 두 종류 쓰면
 * 다섯 나라 위에 서로 다른 파랑이 얹혀 무엇이 무엇인지 되레 흐려진다.
 *
 * <p><b>세 값을 모두 얇게 내렸다</b>(2026-09-17 오너 요청 — *"테두리도 모두 얇은 테두리로"*).
 * 가장 두꺼운 `selected`가 예전 `rest`와 같다. 영토를 국기가 채우게 되면서 선이 하던 일이
 * 줄었기 때문이다 — 예전에는 선이 <b>"이 나라가 열람 대상이다"</b>까지 말해야 해서 굵어야
 * 했는데, 지금은 국기가 그것을 먼저 말한다. 굵은 시안 테두리를 국기 위에 그대로 두면 다섯
 * 나라가 시안 윤곽으로 먼저 읽혀 국기가 그 안의 무늬로 밀린다.
 *
 * <p><b>그래도 한 단씩은 남긴다.</b> 얇아진 만큼 굵기만으로는 상태가 잘 안 보이므로 번짐이
 * 그 몫을 더 크게 받는다(아래 두 상수).
 */
export const TARGET_LINE_WIDTH = { rest: 0.8, hovered: 1.0, selected: 1.2 } as const;

/** 고른 나라의 선이 번지는 정도 — 반지름에 대한 비율. */
const SELECTED_GLOW_BLUR = 0.022;

/**
 * 가리킨 나라의 선이 번지는 정도 (2026-09-17).
 *
 * <p><b>호버 번짐이 채움에서 선으로 옮겨 왔다.</b> 예전에는 `ctx.fill()`의 그림자였는데,
 * 국기는 영토 path로 <b>잘라내어</b> 그리므로 그 안에서 만든 그림자는 함께 잘려 나간다.
 * 선은 잘라내기 밖에서 긋기 때문에 번짐이 예전처럼 바다 쪽으로 퍼진다.
 *
 * <p>고른 나라보다 약하다 — 가리킴은 손이 지나가는 동안의 상태라 고름을 이기면 안 된다.
 */
const HOVERED_GLOW_BLUR = 0.012;

/** 열람국 테두리의 굵기를 고른다. 고름이 가리킴을 이긴다 — 둘 다일 때 선이 두 번 두꺼워지지 않는다. */
export function targetLineWidth(isSelected: boolean, isHovered: boolean): number {
  if (isSelected) return TARGET_LINE_WIDTH.selected;
  return isHovered ? TARGET_LINE_WIDTH.hovered : TARGET_LINE_WIDTH.rest;
}

/*
 * ⚠️ **`countryFillAlpha`와 `IDLE_COUNTRY_ALPHA`가 2026-09-18에 사라졌다.**
 *
 * <p>그 둘은 오늘 토픽이 없는 열람국을 18%로 칠해 "열람 대상이지만 볼 것이 없다"를 말했다
 * (2026-09-15 오너 요청). 영토가 국기로 덮이면서 그 장치가 <b>국기를 희석하는 값</b>이 되었고,
 * 오너가 *"국기들은 토픽 수 상관 없이 잘 보이도록"*으로 걷기로 했다.
 *
 * <p><b>되살릴 때는 알파가 아니어야 한다.</b> 그림을 옅게 그리면 흐린 국기가 아니라 다른
 * 색이 된다. 상태를 말하려면 국기를 제 색으로 그린 <b>뒤에 어둡게 덮는 층</b>이어야 하고,
 * 그래야 "꺼진 국기"로 읽힌다. 이 자리에서 알파로 두 번 같은 실수를 만들지 않는다.
 */

/**
 * 이 나라에 코드를 적을 것인가 (2026-09-15 오너 요청 — *"국가 코드 라벨은 hover / selected 시에만"*).
 *
 * <p>다섯을 늘 적어 두면 지구본이 이름표를 단 지도가 되어, 회전하는 구체보다 글자가 먼저
 * 읽혔다. 코드는 "지금 이 덩어리가 어디인가"에 답하는 것이므로 묻는 순간에만 있으면 된다.
 */
export function shouldLabelCountry(
  code: CountryCode,
  selected: CountryCode | null,
  hovered: CountryCode | null,
): boolean {
  return code === selected || code === hovered;
}

/**
 * 열람 5개국의 코드를 지구본 위에 적는다 (2026-09-15 오너 요청).
 *
 * <p>나라를 색으로 구분하던 것을 상태로 바꾼 뒤, 지구본만 보고는 **어느 덩어리가 어느 나라인지**
 * 알 수 없어졌다. 국기와 이름은 하단 목록에 있지만 시선이 지구본에 있을 때는 멀다. 두 글자짜리
 * 코드가 그 자리를 메운다 — 이름 전체는 좁은 나라에서 넘치고, 국기는 이 크기에서 뭉갠다.
 *
 * <p><b>뒷면은 건너뛴다.</b> 정사영은 구 반대편의 점도 좌표를 주므로, 그대로 그리면 지구 뒤에
 * 있는 나라의 코드가 앞면에 겹쳐 뜬다. 회전 중심에서 90도를 넘는 점이 뒷면이다.
 *
 * <p>★ <b>어두운 외곽선을 먼저 두른다.</b> 이 글자가 앉는 자리는 지구본의 여섯 층 중 어디든
 * 될 수 있고, 하필 코드가 붙는 나라가 토픽색(청록)이나 선택색(시안)으로 칠해진 가장 밝은
 * 자리다. 실측하면 맨몸 별색은 청록 위에서 2.03:1, 시안 글자는 선택한 나라 위에서 1.90:1로
 * 헌법 II의 4.5:1은커녕 3:1도 지나지 못한다. 색 하나로는 여섯 층을 모두 만족시킬 수 없으므로,
 * 글자에 닿는 픽셀을 배경이 아니라 <b>이 외곽선</b>이 되게 한다(`light.test.ts`가 잰다).
 */
function drawCountryCodes(
  ctx: CanvasRenderingContext2D,
  projection: GeoProjection,
  geo: GlobeGeo,
  colors: Record<string, string>,
  selected: CountryCode | null,
  hovered: CountryCode | null,
): void {
  const rotate = projection.rotate();
  const center: [number, number] = [-rotate[0], -rotate[1]];

  ctx.save();
  ctx.font = "600 11px var(--font-body), system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // 각 방향 1.5px. 11px 글자에서 이보다 얇으면 안티앨리어싱에 섞여 배경이 글자에 닿는다.
  ctx.lineWidth = CODE_OUTLINE_WIDTH;
  ctx.lineJoin = "round";
  ctx.strokeStyle = colors["--color-void"];
  for (const country of geo.countries) {
    if (!shouldLabelCountry(country.code, selected, hovered)) continue;
    const lonLat = geoCentroid(country.feature);
    // 구 반대편이면 그리지 않는다 — 앞면에 겹쳐 뜬다.
    if (geoDistance(lonLat, center) > Math.PI / 2) continue;
    const point = projection(lonLat);
    if (!point) continue;

    /*
     * **알파를 낮추지 않는다.** 0.72로 흐리면 외곽선까지 함께 흐려져 배경이 다시 글자에
     * 스민다 — 외곽선이 하는 일이 사라진다. 세기는 글자 크기와 굵기가 맡는다.
     */
    ctx.fillStyle =
      selected === country.code ? colors["--color-globe-target"] : colors["--color-globe-label"];
    const text = country.code.toUpperCase();
    ctx.strokeText(text, point[0], point[1]);
    ctx.fillText(text, point[0], point[1]);
  }
  ctx.restore();
}

/** 테스트·HMR 정리용. 팔레트를 버릴 때 함께 부른다. */
export function invalidateGradients(): void {
  baked = null;
}

export function renderGlobe(
  canvas: HTMLCanvasElement,
  /**
   * 이 프레임의 배율. **여기서 읽지 않고 받는다** — `engine.ts`의 `globeDpr`이 단일
   * 출처이고, 같은 값이 `resizeToHost`의 백킹 스토어에도 들어간다.
   */
  dpr: number,
  projection: GeoProjection,
  geo: GlobeGeo | null,
  hovered: CountryCode | null,
  /**
   * 밝게 남길 국가 — 목록 밖은 `countryPaint`가 흐린다(FR-023 · 010 FR-004). 비어 있으면 강조 없음.
   * 업종 행 호버·랜딩의 비춤·뉴스의 고름이 모두 이 자리로 들어온다(`engine.ts`의 `highlightList`).
   */
  highlighted: readonly CountryCode[] = [],
  /** 지금 고른 나라. 시안으로 칠한다(2026-09-15). */
  selected: CountryCode | null = null,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const colors = readPalette();

  /*
   * **투영은 CSS 픽셀 좌표계다**(`engine.ts`의 `resizeToHost`). 백킹 스토어는 DPR배 크므로
   * 컨텍스트를 그만큼 확대해서 그린다 — 그리는 좌표와 히트 테스트 좌표가 같아진다.
   * 투영에 DPR을 곱하면 눈에 보이는 나라와 눌리는 나라가 달라진다.
   *
   * ⚠️ **배율을 여기서 읽지 않는다.** `window.devicePixelRatio`를 이 함수와 `step()`이
   * 각자 읽던 때가 있었는데, 그러면 한쪽에만 상한이 걸리는 날 백킹 스토어와 이 아래
   * `setTransform`이 다른 배율을 쓰게 된다. 그 어긋남이 무엇을 만드는지는
   * `engine.ts`의 `resizeToHost` 경고에 실측으로 남아 있다.
   */
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

  const path = geoPath(projection, ctx);
  const [cx, cy] = projection.translate();
  const r = projection.scale();
  if (r <= 0) return;

  const sphere: Sphere = { cx, cy, r };
  const g = gradients(ctx, sphere, colors);

  // ── ③ 대기 후광 — 원판 **밖**의 고리(§2-8 ③). 하드 엣지를 풀어 주는 층이고, 밝은 쪽이
  //    더 넓게 번진다. 원판 안쪽으로 들어온 부분은 바로 아래에서 구체가 덮는다.
  //    폭은 `light.ts`의 `HALO_OUTER` 하나다 — 2026-09-14부터 랜딩과 앱이 같은 고리를 쓴다.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * HALO_OUTER, 0, Math.PI * 2);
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
    /*
     * ── 육지 177개 — 윤곽선만으로는 바다와 구분이 안 된다(FR-001).
     *
     * **세 번 칠한다**(2026-09-14). 어두운 끝을 깔고, 같은 path에 밝은 끝 그라디언트를 얹고,
     * 경계선을 긋는다. 그라디언트를 같은 path로 칠하므로 육지 밖으로 새지 않는다 — `clip()`이
     * 필요 없는 이유다. 이 두 겹이 육지에 구체와 같은 명암을 준다.
     */
    ctx.save();
    ctx.beginPath();
    for (const feature of geo.land) path(feature);
    ctx.fillStyle = colors["--color-globe-land"];
    ctx.fill();
    ctx.fillStyle = g.landLit;
    ctx.fill();
    /*
     * 경계선은 글자 토큰(`line-faint`)이 아니라 자기 토큰을 쓴다 — 선이 아니라 결로 보이는 세기다.
     *
     * <p><b>열람 5개국이 자기 선을 갖게 되면서 이쪽은 물러났다</b>(2026-09-15 오너 요청 —
     * *"다른 국가의 국경선은 더 어둡고 얇게 유지"*). 둘이 같은 세기면 강조한 다섯이 그물
     * 속에 묻히고, 오너가 피하려던 *"지구본이 지나치게 복잡해 보이는"* 상태가 된다.
     */
    ctx.strokeStyle = colors["--color-globe-border"];
    ctx.lineWidth = BORDER_WIDTH;
    ctx.stroke();
    ctx.restore();

    /*
     * ── 열람 5개국 — **영토를 국기로 덮는다** (2026-09-17 오너 결정).
     *
     * 식별색 → 상태색(2026-09-15) → 국기로 왔다. 색이 말하던 "어느 나라인가"를 이제 국기가
     * 말한다. 국기를 회전에 흔들리지 않게 얹는 방법은 `flags.ts`의 파일 주석에 있다.
     *
     * ⚠️ **채움은 더 이상 "오늘 볼 것이 있는가"를 말하지 않는다** (2026-09-18 오너 결정 —
     * *"국기들은 토픽 수 상관 없이 잘 보이도록"*). 국기는 <b>그림</b>이라 옅게 칠하면 흐린
     * 국기가 아니라 다른 색이 된다. 상태를 말하는 것은 이제 <b>선 하나</b>다(`targetLineWidth`).
     */
    for (const country of geo.countries) {
      ctx.save();
      ctx.beginPath();
      path(country.feature);
      const isSelected = selected === country.code;
      const isHovered = hovered === country.code;
      /*
       * 알파와 glow는 **한 곳에서** 정한다 — `light.ts`의 `countryPaint`. 여기서 각각 계산하면
       * "흐려졌는데 번진다" 같은 어긋난 조합이 생기고, 캔버스 안이라 테스트로 잡히지도 않는다.
       */
      const paint = countryPaint(country.code, hovered, highlighted);

      /*
       * ── **채움은 그 나라의 국기다** (2026-09-17 오너 결정 — *"영토에 색상을 넣는 대신
       * 국기 이미지를 겹쳐서"*).
       *
       * <p><b>2026-09-15에 한 번 되돌렸던 기능이고, 그때 막힌 것은 붙이는 기준이었다.</b>
       * 국기를 나라의 <b>화면상 상자</b>에 맞추면 구체를 돌릴 때마다 상자가 비선형으로
       * 찌그러져 미국 줄무늬 굵기가 출렁인다. 지금은 국기를 <b>경위도에 붙인다</b> — 중심점
       * 한 곳의 야코비안으로 아핀 행렬 하나를 만들어 이미지를 한 번 그린다. 근거와 수식은
       * `flags.ts`에 있다.
       *
       * <p><b>영토 path로 잘라낸다.</b> 국기는 영토보다 크게 잡혀 있으므로(`FLAG_SPAN_DEG`)
       * 넘치는 부분은 여기서 잘린다 — 그래서 "국기를 덮어씌운" 모습이 된다.
       *
       * <p><b>국기가 아직 없으면 식별색으로 칠한다.</b> 이미지는 첫 페인트 뒤에 오고 404가 날
       * 수도 있는데, 그때 아무것도 안 칠하면 그 나라만 일반 육지가 되어 고를 수 있다는 사실이
       * 사라진다. `--color-country-*` 다섯은 국가 배지가 계속 쓰므로 토큰은 그대로 살아 있다.
       *
       * <p>⚠️ <b>"국기가 없다"와 "국기를 얹을 수 없다"는 다르다.</b> 중심점이 구 뒤쪽이면
       * `flagTransform`이 `null`을 주는데(`flags.ts`), 그때 식별색 분기로 떨어뜨리면 <b>중심은
       * 뒤에 있고 가장자리만 앞에 걸친 나라가 색 덩어리로 칠해진다.</b> 실제로 미국을 정면에
       * 뒀을 때 중국 동북쪽 끝(정면에서 76도)이 rim에 빨간 띠로 떴다(2026-09-17). 그런 조각은
       * <b>칠하지 않고</b> 테두리만 남긴다 — 열람국이라는 사실은 선이 이미 말한다.
       *
       * <p>업종 행에 호버 중이면(`highlighted`가 비어 있지 않으면) <b>그 목록의 국가만 밝고
       * 나머지는 더 흐려진다</b> — 강조는 "밝게"가 아니라 "대비"로 만들어야 눈에 띈다.
       */
      const flag = flagImage(country.code);
      ctx.globalAlpha = paint.alpha;
      /*
       * ⚠️ **국기는 불투명하게 그린다** (2026-09-18 오너 보고 — *"국기 색상이 다 투명하게 나온다"*).
       *
       * <p>`fillAlpha`는 <b>식별색 채움을 위해 만든 장치다.</b> 그때 칠하던 것은 평평한 색
       * 하나였고, 알파를 낮추면 아래 육지가 비쳐 "이 땅에 색을 입혔다"로 읽혔다. 그 자리에
       * 국기 <b>그림</b>이 들어오면서 같은 알파가 도안을 통째로 희석했다 — 평상시 72%,
       * 오늘 토픽이 없는 나라는 <b>18%</b>라 국기가 거의 보이지 않았다.
       *
       * <p><b>그림은 색이 아니다.</b> 태극기의 흰 바탕이 72%로 깔리면 아래 육지의 청록이 배어
       * 회청색이 되고, 그건 흐린 태극기가 아니라 <b>다른 색</b>이다. 국기를 쓰기로 한 이상
       * 도안은 그 나라가 쓰는 색이어야 한다.
       *
       * <p>⚠️ <b>그래서 채움이 상태를 말하지 못하게 되었다.</b> `fillAlpha`가 지고 있던
       * "오늘 볼 것이 있는가"(72% 대 18%)와 "다른 나라가 강조 중"(50%)이 국기 나라에서는
       * 사라진다. 지금 그 신호를 받는 것은 <b>테두리 하나뿐</b>이다(`targetLineWidth`).
       * 되살리려면 알파가 아니라 <b>어둡게 덮는 층</b>이어야 한다 — 알파는 이 자리에서 두 번
       * 같은 실수를 만든다.
       *
       * <p>식별색으로 떨어지는 분기(국기가 아직 없거나 404)는 <b>그대로 알파를 쓴다.</b>
       * 거기서는 알파가 원래 의도대로 동작한다.
       */
      if (flag) {
        const matrix = flagTransform(projection, country.centroid, flagSpanDeg(country.code), {
          width: flag.naturalWidth,
          height: flag.naturalHeight,
        });
        // `null`이면 중심이 뒷면이다. 아무것도 칠하지 않는다 — 위 ⚠️ 참고.
        if (matrix) {
          ctx.save();
          // 잘라내기는 **변환 전에** 건다 — `path`가 그린 영토는 CSS 픽셀 좌표계에 있다.
          ctx.clip();
          // `setTransform`이 아니다. 렌더러가 걸어 둔 DPR 배율 위에 얹어야 한다(`flags.ts`).
          ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
          ctx.drawImage(flag, 0, 0, flag.naturalWidth, flag.naturalHeight);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = colors[`--color-country-${country.code}`];
        ctx.fill();
      }

      /*
       * ── **다섯 나라 모두에 선을 두른다** (2026-09-15 오너 요청 — *"5개 대상 국가가 다른
       * 국가와 명확하게 구분되도록 border/stroke"*).
       *
       * <p>채움은 "어느 나라이고 오늘 볼 것이 있는가"를, 선은 "고를 수 있는가·가리키는가·
       * 골랐는가"를 말한다 — 물음이 다르므로 답하는 층도 둘이다.
       *
       * <p>채움 알파를 되돌리고 긋는다. 옅게 칠한 나라의 선까지 옅어지면 선이 있으나 마나다.
       *
       * <p><b>번짐 두 단이 여기로 모였다</b>(2026-09-17). 선이 얇아진 만큼 굵기가 상태를 덜
       * 말하게 되었고, 호버 번짐은 채움이 잘라내기 안으로 들어가면서 갈 곳이 없어졌다. 색은
       * 둘이 다르다 — 가리킴은 <b>그 나라의 식별색</b>, 고름은 시안이다. 가리킴을 시안으로
       * 두면 고름과 같은 색이 굵기만 달리해 겹쳐 무엇이 무엇인지 흐려진다.
       */
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.strokeStyle = colors["--color-globe-target"];
      ctx.lineWidth = targetLineWidth(isSelected, isHovered);
      if (isSelected) {
        ctx.shadowColor = alphaScale(colors["--color-globe-target"], COUNTRY_GLOW.alpha);
        ctx.shadowBlur = r * SELECTED_GLOW_BLUR;
      } else if (paint.glow) {
        ctx.shadowColor = alphaScale(colors[`--color-country-${country.code}`], COUNTRY_GLOW.alpha);
        ctx.shadowBlur = r * HOVERED_GLOW_BLUR;
      }
      ctx.stroke();
      ctx.restore();
    }

    drawCountryCodes(ctx, projection, geo, colors, selected, hovered);
  }

  /*
   * ── **어두운 쪽 종말선 — 육지 위에 얹는다**(§2-8 ④).
   *
   * 표면이 림 쪽으로 돌아가는 느낌은 이 층이 만든다. 2026-09-04 이전에는 음영을 육지보다
   * 먼저 그려서 육지와 국가색이 음영 위에 평평하게 얹혀 있었다.
   *
   * ⚠️ 진하기 상한은 `--color-globe-shadow`(`void` 55%)이고 **고치려면 스펙을 먼저 고쳐야
   * 한다.** 이 상한이 §2-8·§2-9의 합성 hex와 대비 값을 계산한 근거이고, `light.test.ts`가
   * 여기서 나오는 가장 어두운 지점(`#0e2652`)을 그대로 단언한다. 다크에서 이 층은 구체를
   * **배경에 녹이는** 쪽이다 — 어두운 쪽이 배경과 1.34:1로 묻히고 밝은 쪽이 톤으로 선다
   * (`light.ts`의 `LIT_TOP` 주석, S15P21E103-224).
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
   * 005 `spec.md` FR-028이 이 결정을 담고 있다 — 코드가 스펙보다 앞서 있지 않다
   * (헌법 I — 조용히 다르게 짜지 않는다).
   *
   * 처음에는 균일하던 70% rim을 광원 축을 따라 85%에서 15%로 변하게 바꿨는데, 방향을 줘도
   * 결국 **원의 자리를 선으로 한 번 더 말하는 층**이다. 경계는 이미 둘이 만든다 — 밝은 쪽은
   * 후광(③)이 풀어 주고, 어두운 쪽은 종말선(④)이 톤으로 세운다. 그 위에 선을 얹으면 방향이
   * 있어도 "테두리가 있는 원"으로 읽힌다.
   *
   * `--color-globe`와 배경이 1.37:1이라 rim이 필요하다던 것이 §2-1의 근거였는데, 그 계산은
   * **구체가 솔리드 한 장이던 때의 것**이다. 라이트에서는 가장 어두운 지점이 배경과 2.38:1이라
   * 어두운 쪽이 선 없이 섰고, 밝은 쪽이 녹아드는 것이 설계였다. **다크(2026-09-11)에서는
   * 그 둘이 자리를 바꿨다** — 밝은 쪽 `#3c67ae`가 배경과 3.54:1로 서고 어두운 쪽 `#0e2652`가
   * 1.34:1로 녹아든다. 어느 판이든 한쪽은 톤으로 서고 한쪽은 녹아들며, 선은 없다.
   */
}
