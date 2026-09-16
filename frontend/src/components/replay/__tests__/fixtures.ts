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

const STAT = (average: number | null) => ({ average, count: average === null ? 0 : 5 });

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
      values: { per: 24.1, pbr: 14.2, revenueYoy: 8.9, opYoy: 12.1, opMargin: 28.3, debtRatio: 41.2, ocfSign: 1 },
      prev: { per: 25.0, pbr: 14.2, revenueYoy: 8.9, opYoy: 12.1, opMargin: 28.3, debtRatio: 41.2, ocfSign: 1 },
      industry: {
        per: STAT(22.5),
        pbr: STAT(6.1),
        revenueYoy: STAT(4.2),
        opYoy: STAT(3.3),
        opMargin: STAT(19.8),
        // 업종 평균이 없는 지표는 화면이 그리지 않는다(헌법 II)
        debtRatio: STAT(null),
        ocfSign: STAT(1),
      },
    },
  ],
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
