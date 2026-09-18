import type { ReplayScorecard, ReplaySession, ReplayWeek, ScenarioPreset } from "@/api/replay";

/**
 * replay 테스트 공용 픽스처. 타입을 계약(`@/api/schema`)에 맞춰 두어 계약이 바뀌면 여기서 먼저 깨진다.
 */

export const PRESETS: ScenarioPreset[] = [
  {
    id: 1,
    title: "코로나 급락",
    blurb: "감염병이 퍼지며 미국 시장이 한 달 만에 3분의 1을 잃었다.",
    startOn: "2020-02-03",
    endOn: "2020-04-24",
    weeks: 12,
  },
  {
    id: 2,
    title: "연준 금리 인상 시작",
    blurb: "물가가 오르자 연준이 금리를 올리기 시작했다.",
    startOn: "2022-02-28",
    endOn: "2022-05-20",
    weeks: 12,
  },
  {
    id: 3,
    title: "은행 연쇄 파산",
    blurb: "지역 은행 셋이 열흘 사이에 무너졌다.",
    startOn: "2023-02-20",
    endOn: "2023-04-14",
    weeks: 8,
  },
];

export const SESSION: ReplaySession = {
  id: 1,
  presetId: 1,
  runId: "run-1",
  totalWeeks: 12,
  currentWeek: 3,
  weekEndOn: "2020-03-13",
  status: "active",
  startedAt: "2026-09-16T00:00:00Z",
  endedAt: null,
};

const APPLE = {
  id: 10,
  market: "US",
  code: "AAPL",
  name: "Apple",
  industry: "semiconductor",
  currency: "USD",
} as const;

/** 보유하지 않은 둘째 종목 — ③이 고른 한 종목만 펼치는지 보려면 고를 것이 둘이어야 한다. */
const NVIDIA = {
  id: 11,
  market: "US",
  code: "NVDA",
  name: "NVIDIA",
  industry: "semiconductor",
  currency: "USD",
} as const;

const STAT = (average: number | null) => ({ average, count: average === null ? 0 : 5 });

/**
 * 지표 설명 3줄 — 실제 문구는 DB `metric_help` 7행이고 서버가 실어 준다. 여기서는 모양만 맞춘다.
 * `다만`(caveat)은 계약이 `minLength: 1`로 못박았다(헌법 II — 한계를 함께 말한다).
 */
const HELP = (label: string) => ({
  whatIs: `${label}가 무엇인지`,
  whatToLook: `${label}를 어떻게 보는지`,
  caveat: `${label}를 믿으면 안 되는 경우`,
});

export const WEEK: ReplayWeek = {
  session: SESSION,
  asOf: { weekNo: 3, totalWeeks: 12, weekEndOn: "2020-03-13" },
  tradable: true,
  prices: [
    {
      company: APPLE,
      tradeDate: "2020-03-13",
      closeLocal: 277.97,
      prevCloseLocal: 289.03,
      changePct: -3.83,
      held: true,
    },
    {
      company: NVIDIA,
      tradeDate: "2020-03-13",
      closeLocal: 6.82,
      prevCloseLocal: 7.45,
      changePct: -8.46,
      held: false,
    },
  ],
  topics: [
    {
      id: 501,
      occurredOn: "2020-03-11",
      country: { code: "us", name: "미국", viewOnly: false },
      industry: "semiconductor",
      direction: "down",
      impact: "direct",
      title: "WHO, 코로나19 팬데믹 선언",
      fallback: false,
      articleCount: 42,
      viewed: false,
    },
  ],
  metrics: [
    {
      company: APPLE,
      asOfOn: "2020-01-28",
      // 비율 넷은 서버가 0~1 소수로 준다(`financial_snapshot`·`replay_week_metric` 그대로).
      // 여기 8.9처럼 퍼센트 값을 적어 두었던 동안에는 화면이 100을 곱하지 않던 것과 맞아떨어져
      // 표기 오류가 드러나지 않았다(S15P21E103-275).
      values: {
        per: 24.1,
        pbr: 14.2,
        revenueYoy: 0.089,
        opYoy: 0.121,
        opMargin: 0.283,
        debtRatio: 0.412,
        ocfSign: 1,
      },
      prev: {
        per: 25.0,
        pbr: 14.2,
        revenueYoy: 0.089,
        opYoy: 0.121,
        opMargin: 0.283,
        debtRatio: 0.412,
        ocfSign: 1,
      },
      industry: {
        per: STAT(22.5),
        pbr: STAT(6.1),
        revenueYoy: STAT(0.042),
        opYoy: STAT(0.033),
        opMargin: STAT(0.198),
        // 업종 평균이 없는 지표는 화면이 그리지 않는다(헌법 II)
        debtRatio: STAT(null),
        // 양수 비율이다 — 다섯 종목 중 셋. 화면은 `업종 3/5 +` 분수로 쓴다
        ocfSign: STAT(0.6),
      },
    },
    {
      company: NVIDIA,
      asOfOn: "2020-01-28",
      values: {
        per: 58.2,
        pbr: 12.4,
        revenueYoy: -0.052,
        opYoy: -0.252,
        opMargin: 0.264,
        debtRatio: 0.419,
        ocfSign: 1,
      },
      prev: null,
      industry: {
        per: STAT(22.5),
        pbr: STAT(6.1),
        revenueYoy: STAT(0.042),
        opYoy: STAT(0.033),
        opMargin: STAT(0.198),
        debtRatio: STAT(null),
        ocfSign: STAT(0.6),
      },
    },
  ],
  metricHelp: {
    per: HELP("PER"),
    pbr: HELP("PBR"),
    revenue_yoy: HELP("매출"),
    op_yoy: HELP("영익"),
    op_margin: HELP("영익률"),
    debt_ratio: HELP("부채"),
    ocf_sign: HELP("현금흐름"),
  },
  portfolio: {
    totalAssetKrw: 9_800_000,
    cashKrw: 6_500_000,
    stockKrw: 3_300_000,
    prevTotalAssetKrw: 10_000_000,
    changeKrw: -200_000,
    changePct: -2.0,
    seedKrw: 10_000_000,
    fx: { rate: 1219.3, asOf: "2020-03-13T00:00:00Z", stale: false },
    positions: [
      {
        company: APPLE,
        qty: 10,
        avgPriceLocal: 289.03,
        avgFxRate: 1200.0,
        priceLocal: 277.97,
        valueKrw: 3_300_000,
        pnlKrw: -168_000,
        pnlPct: -4.85,
        weightPct: 33.67,
      },
    ],
  },
};

export const SCORECARD: ReplayScorecard = {
  runId: "run-1",
  preset: PRESETS[0],
  startedAt: "2026-09-16T00:00:00Z",
  endedAt: "2026-09-16T01:00:00Z",
  weeksPlayed: 12,
  totalWeeks: 12,
  seedKrw: 10_000_000,
  finalAssetKrw: 9_400_000,
  returnPct: -6.0,
  benchmark: { spxReturnPct: -12.4, cashReturnPct: 0, unavailableReason: null },
  excessReturnPct: 6.4,
  mddPct: 18.2,
  contributions: [{ company: APPLE, pctPoints: -5.1 }],
  fxEffectKrw: 120_000,
  checkRatePct: 50,
  timeline: [
    {
      weekNo: 3,
      weekEndOn: "2020-03-13",
      viewedTopics: [{ id: 501, title: "WHO, 코로나19 팬데믹 선언", occurredOn: "2020-03-11" }],
      orders: [],
      sawButDidNotTrade: true,
    },
    {
      weekNo: 4,
      weekEndOn: "2020-03-20",
      viewedTopics: [],
      orders: [
        { orderId: 9001, company: APPLE, side: "sell", qty: 10, priceLocal: 229.24, amountKrw: 2_800_000 },
      ],
      sawButDidNotTrade: false,
    },
  ],
  commentary: "2020년 3월, WHO의 팬데믹 선언 뒤 미국 시장은 서킷브레이커를 네 번 맞았다.",
};
