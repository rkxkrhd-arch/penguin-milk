import type { Feature, Geometry } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";
import { geoArea, geoCentroid } from "d3-geo";
import { feature } from "topojson-client";
import type { CountryCode } from "@/api/news";

/**
 * 지구본 지형 (T014 · FR-001·003).
 *
 * `public/geo/countries-110m.json`(world-atlas v2 · Natural Earth 110m)을 디코드한다.
 * 출처·버전·갱신 방법은 `public/geo/README.md`가 갖는다 — JSON에는 주석을 못 단다.
 */

const GEO_URL = "/geo/countries-110m.json";

/**
 * **ISO 3166-1 숫자 코드로 찾는다. 이름 문자열로 찾지 않는다.**
 * `properties.name`은 데이터셋 버전마다 흔들린다(`South Korea` / `Korea, Rep.` / …).
 * 숫자 코드는 표준이라 안정적이다.
 */
const ISO_NUMERIC: Record<CountryCode, string> = {
  kr: "410",
  us: "840",
  cn: "156",
  jp: "392",
  de: "276",
};

/**
 * 본토만 열람 대상으로 삼는 국가 (2026-09-17 오너 결정 — *"하와이와 캐나다 옆에 있는 영토까지
 * 영토로 표기가 되는데 이 부분은 그냥 미국으로 표기하지 말자"*).
 *
 * <p>Natural Earth의 미국 feature는 조각이 열 개고 그중 아홉이 <b>하와이와 알래스카</b>다.
 * 아홉을 함께 칠하면 지구본 반대편 두 자리에 성조기가 따로 떠서, 한 나라가 세 덩어리로
 * 흩어져 보인다. 클릭 판정도 같이 붙어 알래스카를 눌러도 미국 브리핑이 열렸다.
 *
 * <p><b>땅이 사라지는 것은 아니다.</b> {@link GlobeGeo.land}는 원본 feature를 그대로 쓰므로
 * 하와이와 알래스카는 <b>일반 육지</b>로 계속 그려진다. 달라지는 것은 열람국 표시 — 국기·
 * 테두리·클릭 판정 — 뿐이다.
 *
 * <p>미국에만 건다. 일본은 혼슈·홋카이도·규슈가 다 본토고, 중국은 하이난이 붙어 있다.
 * 전 국가에 걸면 그것들이 조용히 떨어져 나간다.
 */
const MAINLAND_ONLY: ReadonlySet<CountryCode> = new Set<CountryCode>(["us"]);

/**
 * 가장 넓은 조각 하나만 남긴다.
 *
 * <p><b>넓이로 고른다. 점 개수나 위경도 창이 아니다.</b> 점 개수는 해안선이 복잡한 쪽이
 * 이기므로 본토를 보장하지 못하고, `lat 24~50` 같은 창은 데이터가 갱신되면 조용히 어긋난다.
 * 미국 본토는 알래스카보다 5.4배 넓어 이 기준에서 흔들릴 여지가 없다(2026-09-17 실측).
 */
export function mainlandOnly(f: Feature<Geometry>): Feature<Geometry> {
  if (f.geometry.type !== "MultiPolygon") return f;
  const polygons = f.geometry.coordinates;
  if (polygons.length <= 1) return f;

  let widest = polygons[0];
  let widestArea = -1;
  for (const polygon of polygons) {
    const area = geoArea({ type: "Polygon", coordinates: polygon });
    if (area > widestArea) {
      widestArea = area;
      widest = polygon;
    }
  }
  // `id`·`properties`를 지키고 기하만 바꾼다 — `geo.ts` 밖에서는 같은 feature로 보여야 한다.
  return { ...f, geometry: { type: "Polygon", coordinates: widest } };
}

export interface GlobeGeo {
  /**
   * 육지·윤곽선용 전체 feature (v2.0.2에서 177개).
   *
   * <p><b>원본 그대로다.</b> {@link MAINLAND_ONLY}가 잘라내는 것은 아래 `countries`뿐이므로,
   * 하와이와 알래스카는 여기에 남아 일반 육지로 그려진다.
   */
  land: Feature<Geometry>[];
  /**
   * 열람 5개국만 — 국가색으로 덧그리고 히트 테스트에 쓴다.
   * `centroid`는 클릭 시 정면 회전 목표다(FR-006) — 국경에서 계산하므로
   * 수도 좌표를 따로 들고 다니지 않는다.
   */
  countries: { code: CountryCode; feature: Feature<Geometry>; centroid: [number, number] }[];
}

/**
 * 로드는 **한 번만** 한다. 화면 전환마다 105KB를 다시 파싱하면 지구본이 매번 깜빡인다.
 * 실패한 프로미스는 버려서 다음 호출이 재시도할 수 있게 한다.
 */
let pending: Promise<GlobeGeo> | null = null;

async function fetchGeo(): Promise<GlobeGeo> {
  const res = await fetch(GEO_URL);
  if (!res.ok) throw new Error(`지형 데이터를 받지 못했습니다 (${res.status})`);

  const topology = (await res.json()) as Topology<{ countries: GeometryCollection }>;
  const collection = feature(topology, topology.objects.countries);
  const land = collection.features as Feature<Geometry>[];

  const byId = new Map(land.map((f) => [String(f.id), f]));
  const countries: GlobeGeo["countries"] = [];
  for (const [code, iso] of Object.entries(ISO_NUMERIC) as [CountryCode, string][]) {
    const hit = byId.get(iso);
    // 하나라도 없으면 그 국가만 조용히 빠진다 — 지구본은 그려지고 그 나라만 선택이 안 된다.
    // 전체를 던지면 데이터셋 갱신 한 번에 뉴스 페이지가 통째로 죽는다.
    if (!hit) continue;
    /*
     * ⚠️ **`centroid`는 잘라낸 뒤에 구한다.** 원본으로 구하면 알래스카가 중심을 북서로 끌어
     * `[-103.6, 44.8]`이 되는데, 이 값은 **국기가 놓이는 자리**(`flags.ts`)이자 나라를 클릭했을 때
     * 정면으로 돌아오는 목표(FR-006)다. 본토만 칠하면서 중심은 알래스카가 정하면 성조기가
     * 본토에서 북서로 밀리고, 미국을 눌렀을 때 화면 가운데 오는 것도 본토가 아니게 된다.
     */
    const feat = MAINLAND_ONLY.has(code) ? mainlandOnly(hit) : hit;
    countries.push({ code, feature: feat, centroid: geoCentroid(feat) as [number, number] });
  }

  return { land, countries };
}

/**
 * 지형을 얻는다. **첫 페인트를 막지 않는다** — 105KB 파싱이 LCP 앞에 끼면
 * 지구본이 뜨기 전에 화면 전체가 늦어진다. idle까지 기다렸다가 받는다.
 */
export function loadGlobeGeo(): Promise<GlobeGeo> {
  if (pending) return pending;
  pending = whenIdle()
    .then(fetchGeo)
    .catch((cause) => {
      pending = null; // 재시도 가능하게 비운다
      throw cause;
    });
  return pending;
}

/** `requestIdleCallback`이 없는 브라우저(Safari)에서는 다음 매크로태스크로 미룬다. */
function whenIdle(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return new Promise((resolve) => {
    const ric = window.requestIdleCallback;
    if (typeof ric === "function") ric(() => resolve(), { timeout: 2000 });
    else window.setTimeout(resolve, 0);
  });
}

/** 테스트·갱신 검증용. */
export const __ISO_NUMERIC = ISO_NUMERIC;
