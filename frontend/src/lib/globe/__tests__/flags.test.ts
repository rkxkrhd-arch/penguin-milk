import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { geoCentroid, geoContains, geoDistance, geoOrthographic } from "d3-geo";
import { feature } from "topojson-client";
import type { Feature, Geometry } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";
import { COUNTRY_ORDER, type CountryCode } from "@/api/news";
import { __ISO_NUMERIC, mainlandOnly } from "../geo";
import {
  FLAG_ASPECT,
  FLAG_SPAN_DEG,
  __resetFlags,
  flagImage,
  flagSpanDeg,
  flagTransform,
  flagsVersion,
  loadGlobeFlags,
} from "../flags";

/**
 * 지구본 위의 국기 (2026-09-17 오너 결정) — 캔버스가 아니라 **행렬**을 잰다.
 *
 * <p>jsdom에는 캔버스 렌더가 없으므로 그림 자체는 브라우저 실측이 본다. 여기서 고정하는 것은
 * 2026-09-15에 이 기능을 되돌리게 만든 <b>바로 그 성질</b>이다 — 구체를 돌려도 국기가 같은
 * 크기여야 한다. 그때는 국기를 화면상 상자에 맞춰서 회전할 때마다 무늬 굵기가 출렁였고,
 * 캔버스 안에서 벌어진 일이라 테스트로 잡히지 않았다.
 */

/** 구체 반지름 400px, 중심 (500, 400) — 실제 화면에 가까운 값이면 픽셀 오차를 눈금으로 읽을 수 있다. */
const R = 400;
function projectionAt(lon: number, lat: number) {
  return geoOrthographic()
    .scale(R)
    .translate([500, 400])
    .rotate([-lon, -lat, 0]);
}

/** 원본 국기 크기 — flag-icons `4x3`. */
const IMAGE = { width: 640, height: 480 };

/** 행렬이 이미지 가로 변을 화면에서 얼마나 길게 만드는가(px). */
function widthPx(m: { a: number; b: number }): number {
  return Math.hypot(m.a, m.b) * IMAGE.width;
}

/** 행렬이 이미지 세로 변을 화면에서 얼마나 길게 만드는가(px). */
function heightPx(m: { c: number; d: number }): number {
  return Math.hypot(m.c, m.d) * IMAGE.height;
}

describe("국기를 경위도에 붙인다", () => {
  /**
   * ★ **2026-09-15을 되돌리게 만든 결함의 회귀 테스트다.**
   *
   * <p>나라를 정면에 두는 회전을 여러 개 만들어도 국기의 화면 크기가 같아야 한다. 화면상
   * 상자에 맞추던 구현은 여기서 값이 흩어졌다 — 나라의 투영된 폭이 회전마다 달랐기 때문이다.
   * 지금은 크기를 지표 도수에서 뽑으므로 위도·경도가 어디든 정면이면 같은 크기다.
   */
  it("★ 어느 각도에서 정면으로 와도 국기 크기가 같다", () => {
    const spots: [number, number][] = [
      [0, 0],
      [127.8, 36.4], // 한국
      [-98, 39], // 미국
      [10.4, 51.1], // 독일
      [138, 37.5], // 일본
      [-170, -55], // 극단 — 남반구 날짜변경선 근처
    ];
    const widths = spots.map(([lon, lat]) => {
      const m = flagTransform(projectionAt(lon, lat), [lon, lat], 40, IMAGE);
      expect(m).not.toBeNull();
      return widthPx(m!);
    });
    for (const w of widths) {
      // 첫 값과 0.5px 안에서 같다. 정확히 같지 않은 것은 유한 차분(STEP_DEG)의 곡률 오차다.
      expect(Math.abs(w - widths[0])).toBeLessThan(0.5);
    }
  });

  /**
   * ★ **경도 한 걸음을 `cos(위도)`로 나누는 이유.**
   *
   * <p>나누지 않으면 독일(51°N)에서 국기가 가로로 1.59배 늘어난다. 위도가 높아질수록 경도
   * 1도가 짧은 거리이기 때문인데, 적도에서 테스트하면 `cos(0) = 1`이라 이 결함이 통과한다.
   */
  it("★ 고위도에서도 국기가 4:3을 지킨다", () => {
    for (const lat of [0, 36, 51, 71]) {
      const m = flagTransform(projectionAt(0, lat), [0, lat], 20, IMAGE);
      expect(m).not.toBeNull();
      expect(widthPx(m!) / heightPx(m!)).toBeCloseTo(FLAG_ASPECT, 2);
    }
  });

  /**
   * ★ **화면 y는 아래로 자라므로 북쪽 벡터를 뒤집어야 한다.**
   *
   * <p>부호를 빠뜨리면 국기가 위아래로 뒤집혀 그려진다. 독일기처럼 가로 줄무늬 도안은
   * 뒤집혀도 티가 나지 않아 눈으로는 잡히지 않는다 — 검정과 노랑이 자리를 바꿀 뿐이다.
   */
  it("★ 국기 위쪽이 북쪽을 본다", () => {
    const m = flagTransform(projectionAt(0, 0), [0, 0], 20, IMAGE);
    expect(m).not.toBeNull();
    // 이미지 (가운데, 위) 점을 화면으로 보낸다.
    const topY = m!.b * (IMAGE.width / 2) + m!.d * 0 + m!.f;
    const bottomY = m!.b * (IMAGE.width / 2) + m!.d * IMAGE.height + m!.f;
    expect(topY).toBeLessThan(bottomY);
  });

  /**
   * 국기의 한가운데가 나라 중심점에 온다 — 한쪽으로 쏠리면 작은 나라에서 국기가 통째로 빗나간다.
   *
   * <p><b>정면일 때만 그렇다.</b> 행렬을 최소제곱으로 풀면서 중심을 정확히 지나지는 않게
   * 되었고(`flagTransform`), 림 쪽에서는 <b>일부러</b> 안쪽으로 당겨진다 — 그것이 틈을 메우는
   * 방법이다. 정면에서는 국기 자리가 대칭이라 픽셀 이하로 중심에 온다.
   */
  it("정면에서는 국기 한가운데가 중심점에 온다", () => {
    const projection = projectionAt(0, 0);
    const m = flagTransform(projection, [0, 0], 20, IMAGE);
    expect(m).not.toBeNull();
    const centerX = m!.a * (IMAGE.width / 2) + m!.c * (IMAGE.height / 2) + m!.e;
    const centerY = m!.b * (IMAGE.width / 2) + m!.d * (IMAGE.height / 2) + m!.f;
    const origin = projection([0, 0])!;
    expect(Math.hypot(centerX - origin[0], centerY - origin[1])).toBeLessThan(1);
  });

  /**
   * ★ **구 뒤쪽 나라에는 국기를 그리지 않는다.**
   *
   * <p>정사영은 뒷면 점에도 좌표를 주므로, 막지 않으면 지구 반대편 나라의 국기가 앞면에
   * 겹쳐 뜬다. `drawCountryCodes`가 국가 코드에 거는 것과 같은 판정이다.
   */
  it("★ 구 뒤쪽이면 그리지 않는다", () => {
    // 정면이 (0,0)일 때 (180,0)은 정확히 반대편이다.
    expect(flagTransform(projectionAt(0, 0), [180, 0], 20, IMAGE)).toBeNull();
    // 90도를 조금 넘으면 뒷면이다.
    expect(flagTransform(projectionAt(0, 0), [91, 0], 20, IMAGE)).toBeNull();
    // 90도 안쪽은 그린다.
    expect(flagTransform(projectionAt(0, 0), [89, 0], 20, IMAGE)).not.toBeNull();
  });

  /** 림 쪽으로 갈수록 국기가 좁아진다 — 구체에 붙인 스티커의 모습이다. */
  it("림 쪽으로 갈수록 가로로 좁아진다", () => {
    const projection = projectionAt(0, 0);
    const front = flagTransform(projection, [0, 0], 20, IMAGE)!;
    const edge = flagTransform(projection, [70, 0], 20, IMAGE)!;
    expect(widthPx(edge)).toBeLessThan(widthPx(front));
  });
});

describe("국기가 덮는 지표 폭", () => {
  /**
   * ★ 열람국 다섯이 모두 값을 갖는다. 빠지면 12도 기본값으로 떨어져 미국에 우표만 한 국기가
   * 붙는데, 지구본은 멀쩡히 돌고 에러도 나지 않아 눈으로만 알 수 있다.
   */
  it("★ 열람국 다섯이 모두 값을 갖는다", () => {
    for (const code of COUNTRY_ORDER) {
      expect(FLAG_SPAN_DEG[code]).toBeGreaterThan(0);
    }
  });

  /** 모르는 코드도 값을 준다 — `null`을 내면 부르는 쪽이 국기를 안 그릴지 말지를 또 정해야 한다. */
  it("모르는 코드에는 기본값을 준다", () => {
    expect(flagSpanDeg("zz")).toBeGreaterThan(0);
  });

  /**
   * 큰 나라가 큰 국기를 갖는다. 표를 손으로 채우므로 한 칸을 잘못 적으면 그 나라만 국기가
   * 영토를 못 덮거나 무늬가 안 보일 만큼 커진다.
   */
  it("미국·중국이 한국·독일보다 크다", () => {
    expect(FLAG_SPAN_DEG.us).toBeGreaterThan(FLAG_SPAN_DEG.de);
    expect(FLAG_SPAN_DEG.cn).toBeGreaterThan(FLAG_SPAN_DEG.kr);
    expect(FLAG_SPAN_DEG.kr).toBeLessThan(FLAG_SPAN_DEG.jp);
  });

  /**
   * ★ **국기가 영토를 덮는지 국경 좌표를 하나씩 넣어 잰다.**
   *
   * <p><b>화면 경계 상자끼리 견주는 것으로는 부족하다.</b> 국기는 경위도에 놓인 직사각형이라
   * 화면에서는 휜 사각형이 되고, 축에 나란한 상자는 그 모서리가 삐져나오는 것을 놓친다.
   * 처음 이 테스트를 상자 비교로 썼더니 `cn: 46`·`jp: 20`이 <b>통과하고도</b> 하이난과 홋카이도
   * 북단이 비어 있었다. 그래서 국기의 좌표계(중심에서 동·북으로 몇 도)로 옮겨 재기로 했다.
   *
   * <p>덜 덮이면 그 자리가 육지색으로 남는데 <b>지구본은 멀쩡히 돌고 에러도 나지 않는다</b> —
   * 나라를 하나씩 정면에 놓고 보기 전에는 알 수 없는 종류의 결함이라 테스트가 필요하다.
   */
  it("★ 국기가 다섯 나라의 본토를 빠짐없이 덮는다", () => {
    for (const code of COUNTRY_ORDER) {
      const { centroid, rings } = borderRings(code);
      const halfEast = flagSpanDeg(code) / 2;
      const halfNorth = flagSpanDeg(code) / FLAG_ASPECT / 2;
      // 가장 점이 많은 고리가 본토다 — 섬은 예외를 둘 수 있어도 본토는 둘 수 없다.
      const mainland = rings.reduce((a, b) => (a.length >= b.length ? a : b));
      for (const point of mainland) {
        const { east, north } = offsetDeg(point, centroid);
        expect(Math.abs(east), `${code} 본토 동서 [${point}]`).toBeLessThanOrEqual(halfEast);
        expect(Math.abs(north), `${code} 본토 남북 [${point}]`).toBeLessThanOrEqual(halfNorth);
      }
    }
  });

  /**
   * ★ **섬까지 모두 덮는다** (2026-09-17 오너 결정으로 미국 예외가 없어졌다).
   *
   * <p>그전에는 미국만 빠져 있었다 — 하와이와 알류샨을 덮으려면 국기 폭이 96도가 되어야 해서
   * 본토가 성조기로 안 읽혔기 때문이다. 오너가 *"하와이와 캐나다 옆에 있는 영토까지 영토로
   * 표기가 되는데 이 부분은 그냥 미국으로 표기하지 말자"*로 정하면서 그 둘이 열람 대상에서
   * 빠졌고(`geo.ts`의 `MAINLAND_ONLY`), 남은 본토는 54도로 넉넉히 덮인다.
   */
  it("★ 다섯 나라 모두 섬까지 덮는다", () => {
    for (const code of COUNTRY_ORDER) {
      const { centroid, rings } = borderRings(code);
      const halfEast = flagSpanDeg(code) / 2;
      const halfNorth = flagSpanDeg(code) / FLAG_ASPECT / 2;
      for (const point of rings.flat()) {
        const { east, north } = offsetDeg(point, centroid);
        expect(Math.abs(east), `${code} 동서 [${point}]`).toBeLessThanOrEqual(halfEast);
        expect(Math.abs(north), `${code} 남북 [${point}]`).toBeLessThanOrEqual(halfNorth);
      }
    }
  });


  /**
   * ★ **회전 전 구간에서 국경이 국기 밖으로 나가지 않는다** (2026-09-17 오너 보고 회귀).
   *
   * <p>오너가 *"회전할 때 ... 잠깐 끝부분이 국기가 안 보이다가 국가가 중앙으로 올수록 그
   * 부분이 메워지는"* 것을 짚었다. 위의 지표 폭 테스트들은 <b>경위도에서</b> 덮이는지만 보므로
   * 이 결함을 못 잡는다 — 덮이는 조각을 <b>화면으로 옮기는 행렬</b>이 림 근처에서 어긋났고,
   * 그건 투영을 거쳐야 보인다.
   *
   * <p>나라를 1도씩 89도까지 굴리며 <b>그 순간 보이는</b> 국경 좌표를 모두 국기 이미지 좌표로
   * 되돌려, 이미지 밖으로 나가는 점이 없는지 본다. 접선 한 점으로 풀던 구현은 여기서 중국이
   * 17.9px, 미국이 6.1px 밖으로 나갔다.
   */
  it("★ 회전 전 구간에서 국경이 국기 밖으로 나가지 않는다", () => {
    for (const code of COUNTRY_ORDER) {
      const { centroid, rings } = borderRings(code);
      const border = rings.flat();
      for (let turn = 0; turn <= 89; turn += 1) {
        const projection = projectionAt(centroid[0] + turn, centroid[1]);
        const m = flagTransform(projection, centroid, flagSpanDeg(code), IMAGE);
        /*
         * ⚠️ 중심이 뒷면이면 `render.ts`도 국기를 안 그리므로 여기서도 건너뛴다. **그래서 이
         * 테스트는 "중심이 넘어오기 전 구간"을 재지 않는다** — 그 구간에서 영토가 절반 넘게
         * 보이는데도 국기가 없는 문제가 아직 남아 있다(`flags.ts`의 "아직 남은 것").
         */
        if (!m) continue;
        const rotate = projection.rotate();
        const front: [number, number] = [-rotate[0], -rotate[1]];
        const det = m.a * m.d - m.b * m.c;
        for (const point of border) {
          // 지금 안 보이는 국경은 그릴 일이 없다.
          if (geoDistance(point, front) >= Math.PI / 2) continue;
          const screen = projection(point);
          if (!screen) continue;
          // 화면 좌표를 이미지 좌표로 되돌린다.
          const dx = screen[0] - m.e;
          const dy = screen[1] - m.f;
          const u = (dx * m.d - dy * m.c) / det;
          const v = (dy * m.a - dx * m.b) / det;
          const outside = Math.max(-u, u - IMAGE.width, -v, v - IMAGE.height);
          // 이미지 좌표의 초과분을 화면 px로 환산해 잰다. 0.5px은 반올림이 삼키는 폭이다.
          const gapPx = outside * Math.hypot(m.a, m.b);
          expect(gapPx, `${code} ${turn}도에서 [${point}]`).toBeLessThan(0.5);
        }
      }
    }
  });
});

describe("미국은 본토만 열람 대상이다", () => {
  /**
   * ★ **하와이와 알래스카가 열람 대상에서 빠진다** (2026-09-17 오너 결정).
   *
   * <p>Natural Earth의 미국 feature는 조각이 열 개고 그중 아홉이 하와이와 알래스카다. 아홉을
   * 함께 칠하면 지구본 반대편 두 자리에 성조기가 따로 떠서 한 나라가 세 덩어리로 흩어진다.
   *
   * <p><b>남는 위경도 범위로 잰다.</b> 조각 수만 세면 데이터가 갱신돼 본토가 둘로 쪼개졌을 때
   * 조용히 통과한다. 하와이(북위 22도 아래)와 알래스카(북위 54도 위)가 없어야 한다는 것이
   * 이 결정의 내용이다.
   */
  it("★ 미국에서 하와이와 알래스카가 빠진다", () => {
    const { rings } = borderRings("us");
    const lats = rings.flat().map(([, lat]) => lat);
    expect(Math.min(...lats), "남쪽 끝 — 하와이가 남아 있으면 22도 아래").toBeGreaterThan(24);
    expect(Math.max(...lats), "북쪽 끝 — 알래스카가 남아 있으면 54도 위").toBeLessThan(50);
  });

  /**
   * ★ **알래스카·하와이를 눌러도 미국이 잡히지 않는다.**
   *
   * <p>`hitCountry`가 `geoContains`로 판정하므로(`hit.ts`) 열람 대상에서 빠졌다는 말은 곧
   * <b>클릭이 안 먹는다</b>는 말이다. 칠하는 것만 빼고 판정이 남아 있으면 <b>아무 표시도 없는
   * 땅을 눌렀는데 미국 브리핑이 열리는</b> 상태가 되는데, 화면만 봐서는 원인을 알 수 없다.
   */
  it("★ 알래스카·하와이를 눌러도 미국이 잡히지 않는다", () => {
    const us = usFeature();
    expect(geoContains(us, [-104.99, 39.74]), "덴버 — 본토라 잡혀야 한다").toBe(true);
    expect(geoContains(us, [-149.9, 61.22]), "앵커리지").toBe(false);
    expect(geoContains(us, [-157.86, 21.31]), "호놀룰루").toBe(false);
  });

  /** 나머지 넷은 손대지 않는다 — 일본의 홋카이도·규슈와 중국의 하이난이 조용히 떨어져 나간다. */
  it("나머지 넷은 조각을 잃지 않는다", () => {
    // 일본은 섬이 여럿이고 중국에는 하이난이 있다. 잘라내기가 전 국가에 걸리면 여기서 걸린다.
    expect(borderRings("jp").rings.length).toBeGreaterThan(1);
    expect(borderRings("cn").rings.length).toBeGreaterThan(1);
  });
});

/**
 * 지구본이 런타임에 fetch하는 그 파일의 경로.
 *
 * <p><b>`process.cwd()` 하나에 걸지 않는다.</b> `pnpm test`는 `frontend/`에서 돌지만 레포
 * 루트에서 `vitest --root frontend`로 부를 수도 있고, 그때 cwd는 루트다. 처음에 cwd만 보고
 * 짰더니 그 호출에서 이 파일의 테스트 여섯 개가 한꺼번에 깨졌다. 둘 다 짚어 보고, 어느 쪽에도
 * 없으면 조용히 넘어가지 말고 던진다.
 */
function geoFile(): string {
  for (const base of [process.cwd(), resolve(process.cwd(), "frontend")]) {
    const candidate = resolve(base, "public/geo/countries-110m.json");
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`지형 파일을 찾지 못했습니다 (cwd: ${process.cwd()})`);
}

/** 지구본이 쓰는 것과 같은 미국 영토 — 본토만 남긴 feature다. */
function usFeature(): Feature<Geometry> {
  const file = geoFile();
  const topology = JSON.parse(readFileSync(file, "utf8")) as Topology<{
    countries: GeometryCollection;
  }>;
  const land = feature(topology, topology.objects.countries).features as Feature<Geometry>[];
  const raw = land.find((f) => String(f.id) === __ISO_NUMERIC.us);
  if (!raw) throw new Error("미국 feature를 찾지 못했습니다");
  return mainlandOnly(raw);
}

/** 지구본이 런타임에 fetch하는 바로 그 파일에서 국경 좌표를 꺼낸다. */
function borderRings(code: string): { centroid: [number, number]; rings: [number, number][][] } {
  // vitest는 `frontend/`에서 돈다(`vitest.config.ts`).
  const file = geoFile();
  const topology = JSON.parse(readFileSync(file, "utf8")) as Topology<{
    countries: GeometryCollection;
  }>;
  const land = feature(topology, topology.objects.countries).features as Feature<Geometry>[];
  const raw = land.find((f) => String(f.id) === __ISO_NUMERIC[code as CountryCode]);
  if (!raw) throw new Error(`${code} feature를 찾지 못했습니다`);
  // 지구본이 쓰는 것과 **같은 영토**여야 한다 — 미국은 본토만이다(`geo.ts`의 `MAINLAND_ONLY`).
  const hit = code === "us" ? mainlandOnly(raw) : raw;

  const g = hit.geometry;
  const polygons =
    g.type === "Polygon"
      ? [g.coordinates]
      : g.type === "MultiPolygon"
        ? g.coordinates
        : [];
  return {
    centroid: geoCentroid(hit) as [number, number],
    rings: polygons.map((poly) => poly.flat() as [number, number][]),
  };
}

/**
 * 한 점이 중심에서 동·북으로 몇 도인가 — **국기가 놓인 좌표계**다.
 *
 * <p>동서는 `cos(위도)`를 곱해 지표 거리로 환산한다. `flagTransform`이 경도 한 걸음을
 * `cos(위도)`로 나누는 것의 반대 연산이라, 이 둘이 어긋나면 테스트가 틀린 자를 들게 된다.
 */
function offsetDeg(
  [lon, lat]: [number, number],
  [cLon, cLat]: [number, number],
): { east: number; north: number } {
  let dLon = lon - cLon;
  // 날짜변경선을 넘는 미국 알류샨 때문에 필요하다 — 없으면 동서 거리가 300도로 나온다.
  while (dLon > 180) dLon -= 360;
  while (dLon < -180) dLon += 360;
  return {
    east: dLon * Math.cos((((lat + cLat) / 2) * Math.PI) / 180),
    north: lat - cLat,
  };
}

/**
 * 국기가 도착했음을 알리는 통로 (2026-09-21 · `engine.ts`의 `globeRenderSignature`).
 *
 * <p>⚠️ <b>이 판 번호가 없으면 정지 화면에서 국기가 영영 그려지지 않는다.</b> 엔진이
 * 그림이 그대로면 `renderGlobe`를 건너뛰게 되면서, 이미지가 맵에 들어오는 것만으로는
 * 서명의 어떤 값도 바뀌지 않는 상태가 되었다. 나라에 호버해 자전이 멈춘 화면과
 * `prefers-reduced-motion: reduce`가 그 상태다.
 *
 * <p>jsdom은 이미지를 실제로 받지 않으므로 `Image`를 바꿔 끼우고 `onload`를 손으로 부른다 —
 * 여기서 재는 것은 디코드가 아니라 <b>도착이 바깥에 알려지는가</b>다.
 */
describe("flagsVersion — 국기 도착을 밖에 알린다", () => {
  class StubImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = "";
    constructor() {
      made.push(this);
    }
  }

  let made: StubImage[] = [];

  beforeEach(() => {
    made = [];
    // `started` 때문에 두 번째 테스트부터 이미지가 안 만들어진다 — 먼저 비운다.
    __resetFlags();
    vi.stubGlobal("Image", StubImage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetFlags();
  });

  it("받기 시작한 것만으로는 오르지 않는다 — 그릴 것이 아직 없다", () => {
    loadGlobeFlags(["kr", "us"]);
    expect(made).toHaveLength(2);
    expect(flagsVersion()).toBe(0);
    expect(flagImage("kr")).toBeNull();
  });

  it("★ 한 장 도착할 때마다 판 번호가 오른다", () => {
    loadGlobeFlags(["kr", "us"]);

    made[0]?.onload?.();
    expect(flagsVersion()).toBe(1);

    made[1]?.onload?.();
    expect(flagsVersion()).toBe(2);
  });

  it("★ 도착한 국기는 그릴 수 있다 — 판 번호와 맵이 함께 움직인다", () => {
    loadGlobeFlags(["kr"]);
    expect(flagImage("kr")).toBeNull();

    made[0]?.onload?.();
    expect(flagImage("kr")).not.toBeNull();
    expect(flagsVersion()).toBe(1);
  });

  it("실패한 국기는 올리지 않는다 — 다시 그려도 달라질 것이 없다", () => {
    loadGlobeFlags(["kr"]);
    made[0]?.onerror?.();
    expect(flagsVersion()).toBe(0);
  });

  it("★ __resetFlags()가 판 번호도 되돌린다 — 남기면 다음 스위트가 이미 왔다고 본다", () => {
    loadGlobeFlags(["kr"]);
    made[0]?.onload?.();
    expect(flagsVersion()).toBe(1);

    __resetFlags();
    expect(flagsVersion()).toBe(0);
    expect(flagImage("kr")).toBeNull();
  });
});
