import { geoDistance, type GeoProjection } from "d3-geo";
import type { CountryCode } from "@/api/news";

/**
 * 지구본 위의 국기 (2026-09-17 오너 결정 — *"영토에 색상을 넣는 대신 국기 이미지를 겹쳐서"*).
 *
 * <h2>2026-09-15에 한 번 되돌렸던 기능이다</h2>
 *
 * <p>그때는 국기를 <b>나라의 화면상 bounding box</b>에 맞춰 그렸다. 정사영에서 화면 bbox는
 * 구체를 돌릴 때마다 비선형으로 찌그러지므로, 미국 줄무늬의 굵기가 회전에 따라 두꺼워졌다
 * 얇아졌다 했다. 당시 결론은 *"제대로 하려면 경위도 격자에 매핑해 함께 투영해야 하는데 매
 * 프레임 픽셀 단위로 변환하는 비용이 이 화면이 감당할 것이 아니다"*였는데, <b>픽셀 단위로
 * 갈 필요가 없었다.</b>
 *
 * <h2>국기를 화면이 아니라 경위도에 붙인다</h2>
 *
 * <p>국기가 덮을 자리를 <b>경위도에 못 박는다</b> — 나라 중심에서 동서남북으로 몇 도까지라는
 * 구면 조각이다({@link FLAG_SPAN_DEG}). 매 프레임 하는 일은 그 조각을 화면으로 옮기는 <b>아핀
 * 행렬 하나</b>를 구하는 것뿐이고, 국기 이미지는 그 행렬로 <b>한 번</b> 그린 뒤 영토 path로
 * 잘라낸다. 나라별 `drawImage` 한 번이라 비용이 없다.
 *
 * <p>국기 자리가 경위도에 붙어 있으므로 <b>구체를 돌려도 무늬의 굵기가 변하지 않는다.</b>
 * 림 쪽으로 가면 저절로 좁아지면서 기우는데, 그것이 구체에 붙인 스티커의 올바른 모습이다.
 * 2026-09-15을 막은 것이 정확히 이 한 가지였다(`__tests__/flags.test.ts`가 회전 불변을 잰다).
 *
 * <p><b>행렬은 한 점이 아니라 그 조각 전체에 맞춘다</b>(2026-09-17). 처음에는 중심점의 접선
 * 하나로 만들었는데, 그러면 나라가 림에 가까울 때 화면 안쪽 변이 국경에 못 미쳐 <b>끝이 안
 * 칠해지다가 중앙으로 올수록 메워지는</b> 것이 보였다. 지금은 81점을 표본해 최소제곱으로
 * 푼다 — 자세한 근거는 {@link flagTransform}에 있다.
 */

/** 국기 원본의 가로세로 — flag-icons `4x3`(`public/flags/README.md`). */
export const FLAG_ASPECT = 4 / 3;

/**
 * 국기가 덮는 <b>지표 폭</b>(도 단위 · 대원호).
 *
 * <p><b>화면 크기가 아니라 지표 크기다.</b> 이것이 회전에 흔들리지 않는 이유이므로 픽셀로
 * 바꾸지 않는다. 세로는 {@link FLAG_ASPECT}가 정한다 — 국기의 비율을 영토에 맞춰 늘이면
 * 무늬가 그 나라 모양대로 찌그러진다.
 *
 * <p><b>`geoBounds`로 자동 계산하지 않는다.</b> 경계 상자는 나라의 모양을 모른다 — 가로로
 * 긴 나라에 4:3 국기를 세로로 맞추면 좌우가 비고, 가로로 맞추면 위아래가 넘친다. 나라가
 * 다섯뿐이고 `geo.ts`의 ISO 표도 이미 손으로 채우므로, 여기도 손으로 정하고 근거를 남긴다.
 *
 * <p>값은 <b>영토를 덮을 만큼</b> 크게 잡는다. 넘치는 부분은 영토 path가 잘라내므로 큰
 * 쪽의 손해가 없고, 작으면 국기가 안 닿는 자리가 육지색 구멍으로 남는다.
 *
 * <p><b>다섯 값 모두 국경 좌표를 하나씩 넣어 보고 정했다</b>(2026-09-17 · `flags.test.ts`).
 * 화면 경계 상자끼리 견주는 것으로는 <b>부족하다</b> — 국기는 경위도에 놓인 직사각형이라
 * 화면에서는 휜 사각형이 되고, 축에 나란한 상자는 그 모서리가 삐져나오는 것을 놓친다.
 * 처음 어림으로 넣은 값은 상자 비교를 통과하고도 하이난(`cn: 46`)과 홋카이도 북단(`jp: 20`)이
 * 비어 있었다. <b>값을 고치면 다시 잰다.</b> 덜 덮여도 지구본은 멀쩡히 돌고 에러도 나지 않는다.
 *
 * <p>⚠️ <b>`geo.ts`가 잘라낸 뒤의 영토를 기준으로 한다.</b> 미국은 본토만 열람 대상이므로
 * (`MAINLAND_ONLY`) 54면 되지만, 하와이·알래스카까지 들어 있던 동안에는 96이어야 했고 그때는
 * 본토에 줄무늬 열세 개 중 4.3개밖에 안 걸렸다. <b>`MAINLAND_ONLY`를 손대면 이 값도 다시 잰다.</b>
 */
export const FLAG_SPAN_DEG: Record<CountryCode, number> = {
  // 본토만 놓고 잰 값이다(중심 [-98.7, 39.9]). 서쪽 끝이 절반 폭의 87%라 13% 여유가 있고,
  // 세로 40.5도에 줄무늬 열세 개가 들어가 본토 위도 24도에 7.8개가 보인다.
  us: 54,
  cn: 50,
  jp: 22,
  // 남북 약 4도짜리 나라다. 이보다 키우면 태극 문양이 영토 밖으로 나가 붉은 띠만 보인다.
  kr: 7,
  de: 12,
};

/** 열람국이 아닌 코드에는 국기가 없다 — `geo.ts`가 5개국만 넘기므로 평소에는 쓰이지 않는다. */
const DEFAULT_SPAN_DEG = 12;

export function flagSpanDeg(code: string): number {
  return FLAG_SPAN_DEG[code as CountryCode] ?? DEFAULT_SPAN_DEG;
}

/**
 * 캔버스 아핀 행렬 — `ctx.transform(a, b, c, d, e, f)`에 그대로 넣는다.
 *
 * ⚠️ `setTransform`이 아니라 <b>`transform`</b>이다. 렌더러는 이미 DPR 배율을 걸어 두었고
 * (`render.ts`), `setTransform`으로 덮으면 고해상도 화면에서 국기만 1/DPR 크기로 그려진다.
 */
export interface FlagTransform {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

/**
 * 국기 자리를 표본하는 격자의 한 변 (9 → 81점).
 *
 * <p><b>측정해서 정한 값이다</b>(2026-09-17). 9면 회전 89도 전 구간에서 <b>틈이 0</b>이고,
 * 1도 회전당 국기 폭 변화가 2.28px로 예전 접선 방식(2.36px)과 같아 <b>새로 생기는 떨림이
 * 없다.</b> 7이면 중국이 76도에서 0.58px 남고, 5는 77도에서 폭이 2.99px씩 튄다 — 뒷면 표본이
 * 빠지고 드는 단위가 커서 그렇다. 11은 9와 같아 더 키울 이유가 없다.
 */
const SAMPLE_GRID = 9;

const RAD = Math.PI / 180;

/** 한 표본 — 국기 이미지의 어느 자리가 지구의 어디에 앉는가. */
interface Sample {
  /** 이미지 안의 자리. 0~1로 정규화해 둔다 — 국기 원본 크기가 달라져도 그대로 쓴다. */
  readonly u: number;
  readonly v: number;
  readonly lonLat: [number, number];
  /**
   * 같은 점의 단위 벡터. <b>앞면인지 가리는 데만 쓴다.</b>
   *
   * <p>`geoDistance`로 재면 표본마다 하버사인이 돌아 <b>이 함수 비용의 90%를 혼자 먹는다</b>
   * (2026-09-17 실측 — 909µs 중 811µs). 각거리가 90도보다 작다는 것은 두 단위 벡터의 내적이
   * 양수라는 것과 <b>같은 말</b>이고, 그쪽은 곱셈 세 번이다. 바꾼 뒤 97µs가 되었다.
   */
  readonly vec: readonly [number, number, number];
}

/** 경위도를 단위 벡터로. 앞면 판정에만 쓰므로 축 방향은 일관되기만 하면 된다. */
function unitVector([lon, lat]: readonly [number, number]): [number, number, number] {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lambda), cosPhi * Math.sin(lambda), Math.sin(phi)];
}

/**
 * 중심 `c`에서 동쪽 `east`도·북쪽 `north`도(<b>대원호</b>) 떨어진 점.
 *
 * <p><b>경도에 `cos(위도)`를 나눠 넣는 어림을 쓰지 않는다.</b> 그 어림은 폭이 좁을 때만 맞고,
 * 미국(54도)·중국(50도)에서는 모서리가 수백 km 어긋난다. 실제로 그 어림으로 국기 네 귀퉁이를
 * 잡아 봤더니 정면에서도 틈이 40px 났다. 여기서는 방위각과 각거리로 구면 위를 제대로 걷는다.
 */
function offsetPoint(
  [lon0, lat0]: readonly [number, number],
  east: number,
  north: number,
): [number, number] {
  const rho = Math.hypot(east, north) * RAD;
  if (rho === 0) return [lon0, lat0];
  const azimuth = Math.atan2(east, north); // 북쪽이 0인 방위각
  const phi0 = lat0 * RAD;
  const lat = Math.asin(
    Math.sin(phi0) * Math.cos(rho) + Math.cos(phi0) * Math.sin(rho) * Math.cos(azimuth),
  );
  const lon =
    lon0 * RAD +
    Math.atan2(
      Math.sin(azimuth) * Math.sin(rho) * Math.cos(phi0),
      Math.cos(rho) - Math.sin(phi0) * Math.sin(lat),
    );
  return [lon / RAD, lat / RAD];
}

/**
 * 표본 격자는 <b>회전과 무관하다</b> — 중심점과 폭만으로 정해지므로 나라마다 한 번만 구한다.
 *
 * <p>매 프레임 81번씩 `asin`·`atan2`를 돌 이유가 없다. 프레임마다 달라지는 것은 이 점들을
 * <b>화면으로 옮기는 일</b>뿐이다.
 */
const footprints = new Map<string, Sample[]>();

function footprint(centroid: readonly [number, number], spanDeg: number): Sample[] {
  const key = `${centroid[0]},${centroid[1]},${spanDeg}`;
  const cached = footprints.get(key);
  if (cached) return cached;

  const heightDeg = spanDeg / FLAG_ASPECT;
  const samples: Sample[] = [];
  for (let i = 0; i < SAMPLE_GRID; i++) {
    for (let j = 0; j < SAMPLE_GRID; j++) {
      const u = i / (SAMPLE_GRID - 1);
      const v = j / (SAMPLE_GRID - 1);
      // 이미지 v는 아래로 자라고 북쪽은 위다 — 그래서 `0.5 - v`다.
      const lonLat = offsetPoint(centroid, (u - 0.5) * spanDeg, (0.5 - v) * heightDeg);
      samples.push({ u, v, lonLat, vec: unitVector(lonLat) });
    }
  }
  footprints.set(key, samples);
  return samples;
}

/** 3×3 연립방정식을 푼다(부분 피벗 가우스 소거). 못 풀면 `null`. */
function solve3(matrix: number[][], rhs: number[]): [number, number, number] | null {
  const m = matrix.map((row, i) => [...row, rhs[i]]);
  for (let i = 0; i < 3; i++) {
    let pivot = i;
    for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[pivot][i])) pivot = k;
    if (Math.abs(m[pivot][i]) < 1e-12) return null;
    [m[i], m[pivot]] = [m[pivot], m[i]];
    for (let k = i + 1; k < 3; k++) {
      const factor = m[k][i] / m[i][i];
      for (let j = i; j < 4; j++) m[k][j] -= factor * m[i][j];
    }
  }
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let sum = m[i][3];
    for (let j = i + 1; j < 3; j++) sum -= m[i][j] * out[j];
    out[i] = sum / m[i][i];
  }
  return out;
}

/**
 * 나라 중심에 국기를 얹는 행렬을 만든다. 구 뒤쪽이면 `null`.
 *
 * <h2>중심점의 접선으로는 림 근처에서 틈이 생긴다 (2026-09-17 오너 보고)</h2>
 *
 * <p>오너가 *"회전할 때 ... 잠깐 끝부분이 국기가 안 보이다가 국가가 중앙으로 올수록 그 부분이
 * 메워지는"* 것을 짚었다. 원인은 <b>정사영이 반지름 방향으로 `sin`만큼 눌린다</b>는 데 있다.
 * 중심점 한 곳의 미분(접선)으로 행렬을 만들면 그 눌림이 나라 안에서 변하는 것을 모르므로,
 * 중심이 림에 가까울수록 <b>화면 안쪽을 향한 변</b>이 실제 국경에 못 미친다. 재 보면 중국이
 * 60도에서 2.8px, 80도에서 17.9px 모자랐다.
 *
 * <p><b>그래서 한 점의 접선이 아니라 국기 자리 전체에 맞춘다.</b> 국기가 덮을 구면 조각을
 * 81점으로 표본해 모두 투영한 뒤, 이미지 좌표 → 화면 좌표 아핀을 <b>최소제곱</b>으로 푼다.
 * 한 점에서 정확한 대신 전체에서 고르게 맞는 행렬이 나오고, 위 틈이 회전 전 구간에서
 * <b>0px</b>이 된다(`__tests__/flags.test.ts`가 회전을 훑으며 잰다).
 *
 * <p><b>뒷면으로 넘어간 표본은 버린다.</b> 정사영은 뒷면 점도 앞면 좌표로 접어 돌려주므로,
 * 그대로 넣으면 지구 뒤쪽이 앞으로 접힌 좌표가 최소제곱을 끌어당긴다. 그 판정은 하버사인이
 * 아니라 <b>단위 벡터 내적</b>으로 한다 — 이유는 {@link Sample.vec}에 있다.
 *
 * <p><b>비용은 프레임당 다섯 나라 합쳐 97µs다</b>(2026-09-17 실측). 지구본이 매 프레임 육지
 * 177개를 스트리밍하는 데 쓰는 23.5ms의 0.4%라 예산(005 FR-036)에 영향이 없다.
 *
 * <p><b>회전 불변은 그대로다.</b> 국기 자리는 경위도에 못 박혀 있고 달라지는 것은 그것을
 * 화면에 옮기는 행렬뿐이다 — 나라를 정면에 두면 어느 각도에서 왔든 같은 크기로 그려진다.
 *
 * <h2>⚠️ 아직 남은 것 — 중심이 넘어오기 전에는 국기가 없다 (2026-09-17)</h2>
 *
 * <p>위 최소제곱은 <b>국기가 그려지기 시작한 뒤</b>의 틈을 없앴다. 그런데 이 함수는 여전히
 * <b>중심점이 뒷면이면 곧바로 `null`</b>을 내므로, 중심은 아직 뒤에 있고 영토만 앞에 걸친
 * 동안에는 그 조각이 <b>일반 육지로 남는다.</b> 오너가 처음 짚은 *"국기가 보이지 않는 상태에서
 * 넘어올 때"*가 이 구간이고, <b>고쳐지지 않았다.</b> 실측한 크기는 작지 않다:
 *
 * <table>
 *   <tr><th>나라</th><th>중심이 뒷면인데 영토가 보이는 회전 구간</th><th>그때 보이는 국경점</th></tr>
 *   <tr><td>중국</td><td>56.0도</td><td>최대 130/240점</td></tr>
 *   <tr><td>미국</td><td>45.5도</td><td>최대 135/233점</td></tr>
 *   <tr><td>일본</td><td>19.5도</td><td>29/65점</td></tr>
 *   <tr><td>한국</td><td>3.5도</td><td>11/19점</td></tr>
 *   <tr><td>독일</td><td>없음</td><td>—</td></tr>
 * </table>
 *
 * <p><b>`__tests__/flags.test.ts`의 회전 훑기는 이 구간을 건너뛴다</b>(`if (!m) continue`).
 * 그러니 그 테스트가 초록이라고 이 문제가 없는 것이 아니다 — 재려면 테스트부터 고쳐야 한다.
 *
 * <p><b>다음에 볼 때의 실마리.</b> 중심 판정을 걷어내고 표본 기반 판정(`n < 3`)에만 맡기면
 * 걸친 조각에도 행렬이 나온다. 다만 그때 살아남는 표본은 <b>림을 따라 거의 일직선으로 몰려
 * 있어</b> 최소제곱이 불안정해질 수 있다 — 조건수를 재 보고 결정한다. 중심을 "보이는 부분의
 * 중심"으로 옮기는 방법은 <b>쓰지 않는다</b>: 국기가 영토 위에서 미끄러져 회전 불변이 깨진다.
 */
export function flagTransform(
  projection: GeoProjection,
  lonLat: readonly [number, number],
  /** 국기가 덮을 지표 폭(도). {@link flagSpanDeg}가 준다. */
  spanDeg: number,
  /** 원본 이미지 크기(px). 행렬이 이미지 좌표계를 화면으로 보낸다. */
  image: { readonly width: number; readonly height: number },
): FlagTransform | null {
  const rotate = projection.rotate();
  const front: [number, number] = [-rotate[0], -rotate[1]];
  // 중심이 구 반대편이면 그리지 않는다. **이 판정을 없애지 않는다** — 없애면 중심은 뒤에 있고
  // 가장자리만 걸친 나라에 엉뚱한 행렬이 잡힌다(`render.ts`의 rim 주석).
  if (geoDistance(lonLat as [number, number], front) > Math.PI / 2) return null;

  /*
   * 정규 방정식을 쌓는다. 미지수는 `[a c e]`(화면 x)와 `[b d f]`(화면 y) 둘인데 **설계 행렬이
   * 같으므로** 좌변을 한 번만 만들고 우변만 둘로 나눈다.
   */
  const [fx, fy, fz] = unitVector(front);
  let uu = 0, vv = 0, uv = 0, su = 0, sv = 0, n = 0;
  let ux = 0, vx = 0, sx = 0, uy = 0, vy = 0, sy = 0;
  for (const sample of footprint(lonLat, spanDeg)) {
    // 내적이 0 이하면 뒷면이다 — `geoDistance(...) >= π/2`와 같은 말이고 훨씬 싸다.
    const [sx3, sy3, sz3] = sample.vec;
    if (sx3 * fx + sy3 * fy + sz3 * fz <= 0) continue;
    const point = projection(sample.lonLat);
    if (!point) continue;
    const { u, v } = sample;
    const [x, y] = point;
    uu += u * u; vv += v * v; uv += u * v; su += u; sv += v; n += 1;
    ux += u * x; vx += v * x; sx += x;
    uy += u * y; vy += v * y; sy += y;
  }
  // 앞면에 남은 표본이 너무 적으면 행렬이 서지 않는다. 그 나라는 이 프레임에 칠하지 않는다.
  if (n < 3) return null;

  const normal = [
    [uu, uv, su],
    [uv, vv, sv],
    [su, sv, n],
  ];
  const xs = solve3(normal, [ux, vx, sx]);
  const ys = solve3(normal, [uy, vy, sy]);
  if (!xs || !ys) return null;

  // 정규화 좌표(0~1) 기준으로 풀었으므로 이미지 픽셀 기준으로 되돌린다.
  const [au, cu, e] = xs;
  const [bu, du, f] = ys;
  const matrix = {
    a: au / image.width,
    b: bu / image.width,
    c: cu / image.height,
    d: du / image.height,
    e,
    f,
  };
  // 찌그러진 행렬은 `drawImage`를 통째로 날린다(국기가 한 줄로 눌린 경우).
  if (!Number.isFinite(matrix.a * matrix.d - matrix.b * matrix.c)) return null;
  return matrix;
}

/** 테스트·HMR 정리용 — 표본 격자 캐시를 비운다. */
export function __resetFootprints(): void {
  footprints.clear();
}

/**
 * 국기 이미지 다섯 장.
 *
 * <p><b>`geo.ts`와 같은 정책이다</b> — 첫 페인트를 막지 않고, 실패해도 지구본은 돈다.
 * 다섯 장 합쳐 3.3KB라 지형(105KB)과 달리 idle까지 미룰 이유는 없지만, 이미지 디코드가
 * 메인 스레드를 잡는 자리가 LCP 앞이 되지 않게 지형과 같은 시점에 받는다.
 *
 * <p><b>준비된 것부터 그린다.</b> 다섯이 다 올 때까지 기다리면 한 장이 404일 때 나머지 넷도
 * 영원히 안 나온다. `renderGlobe`는 이 맵을 보고 있는 것만 그린다.
 *
 * <p>⚠️ <b>도착을 {@link flagsVersion}으로 알린다.</b> 2026-09-21까지는 rAF 루프가 조건 없이
 * 매 프레임 `renderGlobe`를 불렀으므로 신호가 필요 없었다. 지금은 `engine.ts`의
 * `globeRenderSignature`가 같은 그림이면 그리기를 건너뛰는데, 이미지가 맵에 들어오는 것은
 * 그 서명의 어떤 값도 바꾸지 않는다 — 나라에 호버해 자전이 멈춘 화면에서는 국기가 영영
 * 그려지지 않는다. 그래서 한 장 도착할 때마다 판 번호를 올려 서명에 태운다.
 */
const images = new Map<CountryCode, HTMLImageElement>();

/**
 * 국기가 몇 번째 판인가 — `palette.ts`의 `paletteVersion()`과 같은 꼴이다.
 *
 * <p>맵의 내용을 서명에 풀어 넣는 대신 번호 하나만 올린다. 서명은 매 프레임 만들어지므로
 * 만드는 비용이 그리는 비용보다 훨씬 싸야 한다.
 */
let version = 0;

let started = false;

/** 국기가 있는 곳. `public/flags/`의 출처와 갱신 방법은 그 폴더의 README가 갖는다. */
const FLAG_URL = (code: CountryCode) => `/flags/${code}.svg`;

/**
 * 국기를 받기 시작한다. 여러 번 불러도 한 번만 받는다(`geo.ts`의 `pending`과 같은 이유 —
 * 화면을 옮길 때마다 다시 받으면 디코드가 반복된다).
 *
 * <p>SSR에는 `Image`가 없다. 엔진은 클라이언트에서만 도는데(`"use client"`), 테스트가
 * 이 모듈을 노드에서 import하므로 방어해 둔다.
 */
export function loadGlobeFlags(codes: readonly CountryCode[]): void {
  if (started || typeof window === "undefined") return;
  started = true;
  for (const code of codes) {
    const img = new Image();
    // 디코드가 끝난 뒤에 넣는다 — `naturalWidth`가 0인 이미지를 그리면 행렬이 0으로 나눠진다.
    img.onload = () => {
      images.set(code, img);
      // 그림이 바뀌었음을 알린다. 이 한 줄이 없으면 정지 상태에서 국기가 나오지 않는다.
      version += 1;
    };
    // 실패는 삼킨다. 그 나라만 국기 없이 테두리로 남고 나머지는 그대로 그려진다.
    img.onerror = () => {};
    img.src = FLAG_URL(code);
  }
}

/** 지금 그릴 수 있는 국기. 아직 안 왔거나 실패했으면 `null`. */
export function flagImage(code: CountryCode): HTMLImageElement | null {
  return images.get(code) ?? null;
}

/**
 * 지금까지 도착한 국기가 만든 판 번호.
 *
 * <p>`engine.ts`의 `globeRenderSignature`가 이 값을 넣는다. 실패한 국기는 맵에 들어가지
 * 않으므로 번호도 오르지 않는다 — 404 다섯 장이면 서명은 그대로이고 다시 그릴 이유도 없다.
 */
export function flagsVersion(): number {
  return version;
}

/** 테스트·HMR 정리용. */
export function __resetFlags(): void {
  images.clear();
  // 판 번호도 함께 되돌린다. 남겨 두면 다음 스위트가 이미 국기가 온 것으로 본다.
  version = 0;
  started = false;
}
