import type { Feature, Geometry } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";
import { geoCentroid } from "d3-geo";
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

export interface GlobeGeo {
  /** 육지·윤곽선용 전체 feature (v2.0.2에서 177개). */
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
    if (hit) countries.push({ code, feature: hit, centroid: geoCentroid(hit) as [number, number] });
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
