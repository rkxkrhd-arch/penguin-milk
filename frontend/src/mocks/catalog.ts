import type { components } from "@/api/schema";

/**
 * 목업이 쓰는 고정 자료 — 종목·시나리오·날짜·난수.
 *
 * <p><b>여기서 만드는 값은 전부 결정적이다.</b> 같은 (종목, 주차)에는 언제나 같은 종가가 나온다.
 * 새로고침할 때마다 숫자가 흔들리면 "아까 본 화면과 다른데 내 코드 때문인가"를 매번 의심하게
 * 되고, 화면을 눈으로 확인하는 일에는 그 의심이 가장 비싸다.
 *
 * <p><b>DB를 보지 않는다.</b> 목업은 브라우저 안에서만 살고 seed·마이그레이션에 손대지 않는다
 * (`AGENTS.md` — 데이터를 지우거나 고칠 때).
 */

type CompanyRef = components["schemas"]["CompanyRef"];
type Industry = components["schemas"]["Industry"];

/** 종목 하나. `basePrice`는 구간 첫 주의 종가이고 통화는 시장이 정한다. */
export type MockCompany = CompanyRef & { basePrice: number };

function kr(id: number, code: string, name: string, industry: Industry, basePrice: number): MockCompany {
  return { id, market: "KR", code, name, industry, currency: "KRW", basePrice };
}

function us(id: number, code: string, name: string, industry: Industry, basePrice: number): MockCompany {
  return { id, market: "US", code, name, industry, currency: "USD", basePrice };
}

/**
 * 종목 14개 — 계약 업종 여섯 개가 한국·미국에 하나씩 있다.
 *
 * <p>업종을 고르게 깐 것은 <b>업종 필터 칩</b>(FR-033-B) 때문이다. 한두 업종만 있으면 칩이 아예
 * 그려지지 않아(거를 게 없다) 그 조작을 눈으로 확인할 수 없다.
 */
export const COMPANIES: readonly MockCompany[] = [
  kr(1, "005930", "삼성전자", "semiconductor", 58_000),
  kr(2, "000660", "SK하이닉스", "semiconductor", 84_000),
  kr(3, "005380", "현대차", "auto", 118_000),
  kr(4, "000270", "기아", "auto", 44_000),
  kr(5, "010950", "S-Oil", "oil", 92_000),
  kr(6, "105560", "KB금융", "finance", 48_000),
  kr(7, "017670", "SK텔레콤", "telecom", 24_000),
  kr(8, "009830", "한화솔루션", "renewable", 27_000),
  us(9, "NVDA", "NVIDIA", "semiconductor", 62.5),
  us(10, "F", "Ford", "auto", 8.9),
  us(11, "XOM", "ExxonMobil", "oil", 61.4),
  us(12, "JPM", "JPMorgan Chase", "finance", 132.8),
  us(13, "VZ", "Verizon", "telecom", 57.2),
  us(14, "FSLR", "First Solar", "renewable", 51.6),
] as const;

/**
 * 계약의 `CompanyRef`로 깎는다 — `basePrice`는 목업만 아는 값이라 응답에 실리면 안 된다.
 *
 * <p>구조 분해로 버리지 않고 필드를 적는 것은, 계약에 필드가 늘었을 때 <b>여기가 컴파일에서
 * 깨지게</b> 하려는 것이다. 버리는 쪽으로 쓰면 새 필드가 조용히 빠진 채로 나간다.
 */
export function toCompanyRef(company: MockCompany): CompanyRef {
  return {
    id: company.id,
    market: company.market,
    code: company.code,
    name: company.name,
    industry: company.industry,
    currency: company.currency,
  };
}

export function companyById(id: number): MockCompany | undefined {
  return COMPANIES.find((c) => c.id === id);
}

export function companiesOf(industry: Industry): readonly MockCompany[] {
  return COMPANIES.filter((c) => c.industry === industry);
}

/** 계약 enum 순서 그대로. 주차마다 어느 업종의 토픽이 뜨는지를 이 순서로 돌린다. */
export const INDUSTRIES: readonly Industry[] = [
  "semiconductor",
  "auto",
  "oil",
  "finance",
  "telecom",
  "renewable",
];

/**
 * 시나리오 셋 — 실제 서비스의 프리셋과 같은 구간이다(`ScenarioList` 테스트 픽스처와 같은 값).
 *
 * <p>`drift`는 그 구간의 <b>주차별 시장 전체 등락률(%)</b>이다. 값이 손으로 적혀 있는 이유는
 * 난수로는 "코로나 급락"처럼 생긴 곡선이 나오지 않기 때문이다. 급락과 반등이 눈에 보여야
 * 주차를 넘기면서 포트폴리오가 움직이는 것을 확인할 수 있다.
 */
export type MockPreset = components["schemas"]["ScenarioPreset"] & { drift: readonly number[] };

export const PRESETS: readonly MockPreset[] = [
  {
    id: 1,
    title: "코로나 급락",
    blurb: "감염병이 퍼지며 미국 시장이 한 달 만에 3분의 1을 잃었다.",
    startOn: "2020-02-03",
    endOn: "2020-04-24",
    weeks: 12,
    drift: [0.4, -1.2, -11.5, -2.8, -9.4, -14.8, 10.2, -13.6, 12.4, 3.1, 8.6, 2.2],
  },
  {
    id: 2,
    title: "연준 금리 인상 시작",
    blurb: "물가가 오르자 연준이 금리를 올리기 시작했다.",
    startOn: "2022-02-28",
    endOn: "2022-05-20",
    weeks: 12,
    drift: [-1.4, 1.2, 6.1, 1.8, -2.2, -2.8, 0.6, -3.4, -5.7, 6.5, -3.1, -2.9],
  },
  {
    id: 3,
    title: "은행 연쇄 파산",
    blurb: "지역 은행 셋이 열흘 사이에 무너졌다.",
    startOn: "2023-02-20",
    endOn: "2023-04-14",
    weeks: 8,
    drift: [-2.7, -4.5, 1.4, -1.1, 3.2, 0.4, -0.8, 2.6],
  },
] as const;

/** 계약의 `ScenarioPreset`으로 깎는다 — `drift`는 목업이 시장을 만들 때만 쓰는 값이다. */
export function toScenarioPreset(preset: MockPreset): components["schemas"]["ScenarioPreset"] {
  return {
    id: preset.id,
    title: preset.title,
    blurb: preset.blurb,
    startOn: preset.startOn,
    endOn: preset.endOn,
    weeks: preset.weeks,
  };
}

export function presetById(id: number): MockPreset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/*
 * ─────────────────────────── 날짜 ───────────────────────────
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `YYYY-MM-DD`만 다룬다. 목업의 모든 날짜가 날짜 단위라 시각은 쓰지 않는다. */
export function addDays(isoDate: string, days: number): string {
  const at = new Date(`${isoDate}T00:00:00Z`).getTime() + days * DAY_MS;
  return new Date(at).toISOString().slice(0, 10);
}

/**
 * 주차 종료일 — 구간 시작일에서 `weekNo`번째 주의 금요일에 해당하는 자리다.
 *
 * <p>달력을 실제로 따지지는 않는다. 목업이 지켜야 하는 것은 <b>커서가 주마다 7일씩 앞으로만
 * 간다</b>는 성질이고(FR-042), 그 성질이 화면의 as-of 배지·`더 보기`·정렬을 전부 지난다.
 */
export function weekEndOn(preset: MockPreset, weekNo: number): string {
  return addDays(preset.startOn, weekNo * 7 - 3);
}

/*
 * ─────────────────────────── 결정적 난수 ───────────────────────────
 */

/**
 * 문자열 하나를 32비트 정수로 접는다(FNV-1a). 씨앗을 <b>손으로 관리하지 않으려고</b> 쓴다 —
 * `seed("price:9:3")`처럼 무엇을 뽑는지 그대로 적으면 값이 겹치지 않는다.
 */
function seed(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 0 이상 1 미만. 같은 키에는 언제나 같은 값이다. */
export function rand(key: string): number {
  let x = seed(key) || 1;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >> 17;
  x ^= x << 5;
  x >>>= 0;
  return x / 0x1_0000_0000;
}

/** `-spread` 이상 `+spread` 이하의 값. 종목별 노이즈를 만들 때 쓴다. */
export function jitter(key: string, spread: number): number {
  return (rand(key) * 2 - 1) * spread;
}

/** 배열에서 하나를 고른다. 같은 키에는 언제나 같은 것이 나온다. */
export function pick<T>(key: string, items: readonly T[]): T {
  return items[Math.floor(rand(key) * items.length) % items.length];
}
