import type { components } from "@/api/schema";
import {
  COMPANIES,
  INDUSTRIES,
  type MockCompany,
  type MockPreset,
  companiesOf,
  jitter,
  pick,
  rand,
  weekEndOn,
} from "./catalog";

/**
 * 시장이 주차마다 무엇을 내놓는지 — 종가·환율·토픽·재무.
 *
 * <p>전부 <b>(프리셋, 주차)에서 계산</b>한다. 어디에도 저장하지 않으므로 주차를 오가도 값이
 * 달라지지 않고, 세션을 새로 시작해도 같은 구간이면 같은 시장을 다시 만난다.
 */

type Industry = components["schemas"]["Industry"];
type Direction = components["schemas"]["Direction"];
type Impact = components["schemas"]["Impact"];
type FxRate = components["schemas"]["FxRate"];
type ReplayWeekTopic = components["schemas"]["ReplayWeek"]["topics"][number];
type ReplayMetricValues = components["schemas"]["ReplayMetricValues"];
type IndustryStat = components["schemas"]["IndustryStat"];

/** 원화는 정수, 달러는 소수점 둘째 자리 — 계약이 종목 통화로 주는 값이라 표기도 통화를 따른다. */
function roundPrice(value: number, currency: string): number {
  return currency === "KRW" ? Math.round(value) : Math.round(value * 100) / 100;
}

/**
 * 종가 — 구간 시작가에서 주차별 등락을 곱해 나간다.
 *
 * <p>등락은 <b>그 구간의 시장 등락(프리셋의 `drift`) + 종목별 노이즈</b>다. 업종마다 시장에
 * 반응하는 정도를 다르게 두어(`BETA`) 같은 주차에도 오르는 업종과 내리는 업종이 함께 나온다.
 * 그래야 업종 필터로 걸러 보는 일이 뜻을 갖는다.
 */
const BETA: Record<Industry, number> = {
  semiconductor: 1.35,
  auto: 1.1,
  oil: 1.2,
  finance: 0.95,
  telecom: 0.55,
  renewable: 1.45,
};

export function closeOf(preset: MockPreset, company: MockCompany, weekNo: number): number {
  let price = company.basePrice;
  for (let w = 1; w <= weekNo; w += 1) {
    const market = preset.drift[Math.min(w, preset.drift.length) - 1] ?? 0;
    const pct = market * BETA[company.industry] + jitter(`ret:${preset.id}:${company.id}:${w}`, 3.2);
    price *= 1 + pct / 100;
  }
  // 목업이라도 가격이 0 아래로 내려가면 안 된다 — 수량·비용 계산이 전부 음수가 된다.
  return roundPrice(Math.max(price, company.basePrice * 0.05), company.currency);
}

/** 그 주차의 환율. 구간 안에서 완만하게만 움직인다 — 환율이 주인공인 화면이 아니다. */
export function fxOf(preset: MockPreset, weekNo: number): FxRate {
  const rate = 1_180 + jitter(`fx:${preset.id}:${weekNo}`, 55) + weekNo * 2.4;
  return {
    rate: Math.round(rate * 10) / 10,
    asOf: `${weekEndOn(preset, weekNo)}T15:30:00Z`,
    stale: false,
  };
}

/**
 * 그 주차에 거래일이 있는가(FR-030). 12주에 한 번쯤 쉬는 주를 만든다.
 *
 * <p><b>일부러 만든다.</b> 거래일이 없는 주차에서는 매매가 막히고 `NOT_TRADABLE_MESSAGE`가
 * 뜨는데, 그 화면은 실제 데이터로는 좀처럼 만나지지 않아 눈으로 확인할 기회가 없었다.
 */
export function tradableOf(preset: MockPreset, weekNo: number): boolean {
  return !(preset.id === 1 && weekNo === 5);
}

/*
 * ─────────────────────────── 토픽 ───────────────────────────
 */

const HEADLINE: Record<Direction, readonly string[]> = {
  up: [
    "{industry} 수요가 살아나며 주문이 밀린다",
    "정부, {industry}에 세제 혜택을 확대한다",
    "{industry} 재고가 넉 달 만에 정상 수준으로 내려왔다",
    "{company}, 분기 실적이 시장 예상을 웃돌았다",
  ],
  down: [
    "{industry} 업황 전망이 하향 조정됐다",
    "{company}, 주력 공장 가동을 일시 중단한다",
    "{industry} 수출 물량이 두 달째 줄었다",
    "원자재값이 뛰며 {industry} 원가 부담이 커졌다",
  ],
  mixed: [
    "{industry}, 지역마다 회복 속도가 갈린다",
    "{company} 실적은 늘었지만 가이던스는 낮췄다",
    "{industry} 구조조정 논의가 다시 나왔다",
  ],
};

const COUNTRIES = [
  { code: "us" as const, name: "미국", viewOnly: false },
  { code: "kr" as const, name: "한국", viewOnly: false },
  { code: "cn" as const, name: "중국", viewOnly: true },
  { code: "jp" as const, name: "일본", viewOnly: true },
];

const INDUSTRY_WORD: Record<Industry, string> = {
  semiconductor: "반도체",
  auto: "자동차",
  oil: "정유",
  finance: "금융",
  telecom: "통신",
  renewable: "재생에너지",
};

/**
 * 그 주차의 토픽 — 업종마다 한두 건씩, 정렬 점수 순으로 이미 줄을 세워서 준다(FR-033-A).
 *
 * <p>건수를 <b>업종 수보다 넉넉하게</b> 잡는 것은 `더 보기`와 업종 칩을 둘 다 눌러 볼 수 있게
 * 하기 위해서다. 실제 서비스에서도 한 주에 열 건 넘게 나온다.
 */
export function topicsOf(preset: MockPreset, weekNo: number): ReplayWeekTopic[] {
  const occurredBase = weekEndOn(preset, weekNo);
  const topics: ReplayWeekTopic[] = [];

  INDUSTRIES.forEach((industry, index) => {
    const count = 1 + Math.floor(rand(`n:${preset.id}:${weekNo}:${industry}`) * 2);
    for (let k = 0; k < count; k += 1) {
      const key = `topic:${preset.id}:${weekNo}:${industry}:${k}`;
      const market = preset.drift[Math.min(weekNo, preset.drift.length) - 1] ?? 0;
      /*
       * 방향은 그 주차 시장을 따라간다. 급락 주에 호재 토픽만 뜨면 화면이 거짓말을 하는
       * 셈이라, 뉴스를 읽고 판단하는 흐름을 확인할 수 없다.
       */
      const roll = rand(`${key}:dir`);
      const direction: Direction = market < -3 ? (roll < 0.75 ? "down" : "mixed")
        : market > 3 ? (roll < 0.75 ? "up" : "mixed")
        : roll < 0.4 ? "up" : roll < 0.8 ? "down" : "mixed";
      const impact: Impact = rand(`${key}:imp`) < 0.55 ? "direct" : "indirect";
      const company = pick(`${key}:co`, companiesOf(industry));
      const title = pick(`${key}:ttl`, HEADLINE[direction])
        .replace("{industry}", INDUSTRY_WORD[industry])
        .replace("{company}", company.name);

      topics.push({
        id: preset.id * 100_000 + weekNo * 100 + index * 10 + k,
        occurredOn: addWithin(occurredBase, `${key}:day`),
        country: pick(`${key}:ctry`, COUNTRIES),
        industry,
        direction,
        impact,
        title,
        fallback: false,
        articleCount: 3 + Math.floor(rand(`${key}:cnt`) * 40),
        // 열람 여부는 세션이 안다 — 여기서는 언제나 거짓이고 `store`가 덮어쓴다.
        viewed: false,
      });
    }
  });

  // 정렬 점수는 서버가 매긴다(FR-033-A). 목업은 영향·기사 수로 같은 모양의 줄만 세운다.
  return topics.sort((a, b) =>
    a.impact === b.impact ? b.articleCount - a.articleCount : a.impact === "direct" ? -1 : 1,
  );
}

/** 주차 종료일에서 0~4일 앞으로 — 토픽은 그 주 안에서 흩어져 발생한다(발생일 ≤ 커서). */
function addWithin(weekEnd: string, key: string): string {
  const back = Math.floor(rand(key) * 5);
  const at = new Date(`${weekEnd}T00:00:00Z`).getTime() - back * 24 * 60 * 60 * 1000;
  return new Date(at).toISOString().slice(0, 10);
}

/** 그 주차 토픽에 연결된 종목 — ① 목록이 보유 종목과 함께 싣는 것이다. */
export function linkedCompanies(preset: MockPreset, weekNo: number): MockCompany[] {
  const industries = new Set(topicsOf(preset, weekNo).map((t) => t.industry));
  return COMPANIES.filter((c) => industries.has(c.industry));
}

/*
 * ─────────────────────────── 재무 ───────────────────────────
 */

/** 공시 재무는 분기에 한 번 바뀐다 — 주차가 아니라 <b>분기</b>를 씨앗에 넣는 이유다. */
function quarterOf(weekNo: number): number {
  return Math.floor((weekNo - 1) / 13);
}

/**
 * 지표 일곱 값.
 *
 * <p>⚠️ <b>비율 지표는 0~1 소수다</b>(`lib/format`의 `RATIO_METRICS`). 매출·영익 증가율, 영익률,
 * 부채비율이 그렇고, 퍼센트로 바꾸는 일은 화면이 한다. 목업이 퍼센트를 그대로 실었더니 화면이
 * 거기에 100을 다시 곱해 <b>영익률 720%</b>가 나왔다. 1차와 같은 실수를 반대 방향으로 한
 * 것이다(S15P21E103-275는 100을 곱하지 않아 `+0.17%`가 됐다).
 *
 * <p>`per`·`pbr`은 배수라 그대로다. `ocfSign`은 부호뿐이라 +1 또는 -1이다.
 */
export function metricValuesOf(company: MockCompany, weekNo: number): ReplayMetricValues {
  const q = `${company.id}:${quarterOf(weekNo)}`;
  return {
    per: round1(8 + rand(`per:${q}`) * 26),
    pbr: round1(0.6 + rand(`pbr:${q}`) * 4.2),
    revenueYoy: ratio(jitter(`rev:${q}`, 0.22)),
    opYoy: ratio(jitter(`op:${q}`, 0.34)),
    opMargin: ratio(0.02 + rand(`opm:${q}`) * 0.24),
    debtRatio: ratio(0.28 + rand(`debt:${q}`) * 1.2),
    ocfSign: rand(`ocf:${q}`) < 0.78 ? 1 : -1,
  };
}

/** 공시일 — 그 분기가 시작된 즈음이고 언제나 커서 이하다(SC-013). */
export function asOfOnFor(preset: MockPreset, weekNo: number): string {
  return weekEndOn(preset, Math.max(1, weekNo - 6));
}

/**
 * 같은 업종·시장의 평균. <b>`renewable`의 부채비율만 일부러 비운다</b> — 업종 평균이 없으면
 * 그 지표를 아예 그리지 않는 규칙(헌법 II)이 화면에서 실제로 도는지 보려면 빈 값이 있어야 한다.
 */
export function industryStatsOf(company: MockCompany, weekNo: number) {
  const peers = companiesOf(company.industry).filter((c) => c.market === company.market);
  const values = peers.map((c) => metricValuesOf(c, weekNo));
  const stat = (key: keyof ReplayMetricValues): IndustryStat => {
    const nums = values.map((v) => v[key]).filter((v): v is number => v !== null);
    if (nums.length === 0) return { average: null, count: 0 };
    /*
     * ⚠️ `ocfSign`의 업종 평균만 뜻이 다르다. 화면은 `업종 3/5 +`로 그리려고
     * `round(average × count)`를 쓰므로(`lib/format`의 `formatIndustryAverage`) **양수인 종목의
     * 비율(0~1)**이 와야 한다. ±1의 산술 평균을 넣으면 음수가 섞인 업종에서 분자가 음수가 된다.
     */
    if (key === "ocfSign") {
      const positive = nums.filter((v) => v > 0).length;
      return { average: positive / nums.length, count: nums.length };
    }
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    return { average: key === "per" || key === "pbr" ? round1(mean) : ratio(mean), count: nums.length };
  };
  const blank: IndustryStat = { average: null, count: 0 };
  return {
    per: stat("per"),
    pbr: stat("pbr"),
    revenueYoy: stat("revenueYoy"),
    opYoy: stat("opYoy"),
    opMargin: stat("opMargin"),
    debtRatio: company.industry === "renewable" ? blank : stat("debtRatio"),
    ocfSign: stat("ocfSign"),
  };
}

/**
 * ③의 지표 설명 7종 — 실제로는 DB `metric_help` 7행이 원천이고 1차 참고 지표 스트립과 같은
 * 행을 쓴다(002 FR-021). 목업은 그 행을 흉내만 낸다.
 *
 * <p><b>`caveat`을 비우지 않는다.</b> 계약이 `다만`을 생략 불가로 적어 두었고(헌법 II), 화면은
 * 세 줄을 모두 그린다. 빈 문자열을 넣으면 툴팁이 두 줄짜리로 보여서, 실제 데이터에서 세 줄이
 * 어떻게 서는지를 목업으로는 확인할 수 없게 된다.
 */
export const METRIC_HELP = {
  per: {
    whatIs: "주가를 주당 순이익으로 나눈 값입니다.",
    whatToLook: "같은 업종 평균보다 낮으면 이익 대비 싸게 거래되는 중입니다.",
    caveat: "다만 이익이 일시적으로 줄면 PER이 높아 보이므로 추세와 함께 봅니다.",
  },
  pbr: {
    whatIs: "주가를 주당 순자산으로 나눈 값입니다.",
    whatToLook: "1보다 낮으면 장부상 자산보다 싸게 거래되는 중입니다.",
    caveat: "다만 업종마다 자산의 성격이 달라 업종 평균과 함께 봐야 합니다.",
  },
  revenue_yoy: {
    whatIs: "매출이 1년 전 같은 분기보다 얼마나 늘었는지입니다.",
    whatToLook: "꾸준히 양수면 사업이 커지고 있다는 뜻입니다.",
    caveat: "다만 1년 전이 특별히 나빴으면 증가율이 부풀려 보입니다.",
  },
  op_yoy: {
    whatIs: "영업이익이 1년 전 같은 분기보다 얼마나 늘었는지입니다.",
    whatToLook: "매출 증가율보다 높으면 남기는 힘이 좋아지고 있습니다.",
    caveat: "다만 일회성 비용이 빠진 분기는 증가율이 크게 튑니다.",
  },
  op_margin: {
    whatIs: "매출에서 영업이익이 차지하는 비율입니다.",
    whatToLook: "업종 평균보다 높으면 같은 매출로 더 많이 남깁니다.",
    caveat: "다만 업종마다 정상 범위가 크게 달라 업종 밖 비교는 뜻이 없습니다.",
  },
  debt_ratio: {
    whatIs: "자기자본 대비 부채의 비율입니다.",
    whatToLook: "낮을수록 빚에 덜 기대어 사업합니다.",
    caveat: "다만 금융업처럼 빚이 곧 재료인 업종은 높은 것이 정상입니다.",
  },
  ocf_sign: {
    whatIs: "영업활동으로 현금이 들어왔는지 나갔는지입니다.",
    whatToLook: "이익이 나는데 현금도 함께 들어오면 이익의 질이 좋습니다.",
    caveat: "다만 투자를 늘리는 시기에는 한두 분기 음수가 될 수 있습니다.",
  },
} as const;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 비율 지표는 소수 넷째 자리까지 — 화면이 100을 곱해 정수 퍼센트로 반올림한다. */
function ratio(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
