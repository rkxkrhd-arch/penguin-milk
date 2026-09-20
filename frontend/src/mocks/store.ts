import type { components } from "@/api/schema";
import {
  type MockCompany,
  type MockPreset,
  companyById,
  presetById,
  toCompanyRef,
  toScenarioPreset,
  weekEndOn,
} from "./catalog";
import {
  METRIC_HELP,
  asOfOnFor,
  closeOf,
  fxOf,
  industryStatsOf,
  linkedCompanies,
  metricValuesOf,
  topicsOf,
  tradableOf,
} from "./market";

/**
 * 목업의 <b>상태</b> — 세션 하나, 그 안의 현금·보유·주문·열람.
 *
 * <p>시장(`market.ts`)은 계산으로 나오지만 세션은 사용자가 만든다. 그래서 여기만 상태를 갖고,
 * 상태는 <b>`sessionStorage`</b>에 둔다. 새로 고칠 때마다 세션이 사라지면 주차 화면이 곧바로
 * "진행 중인 회차가 아닙니다"가 되어, 고친 화면을 다시 열어 보는 일이 매번 시나리오 선택부터
 * 시작된다. 탭을 닫으면 지워지므로 브라우저에 오래 남지도 않는다.
 *
 * <p><b>서버도 DB도 보지 않는다.</b> 목업은 브라우저 안에서만 산다.
 */

type ReplaySession = components["schemas"]["ReplaySession"];
type ReplayWeek = components["schemas"]["ReplayWeek"];
type ReplayRun = components["schemas"]["ReplayRun"];
type ReplayScorecard = components["schemas"]["ReplayScorecard"];
type ReplayOrderPanel = components["schemas"]["ReplayOrderPanel"];
type OrderPreview = components["schemas"]["OrderPreview"];
type OrderResult = components["schemas"]["OrderResult"];
type Costs = components["schemas"]["Costs"];
type Side = components["schemas"]["Side"];
type Saw = components["schemas"]["Saw"];

/** 시드 1,000만원 — 실제 서비스와 같은 값이다(009 FR-021). */
export const SEED_KRW = 10_000_000;

/** `TradingCostRates`와 같은 값이어야 한다. 목업이 다른 요율을 쓰면 비용 줄이 거짓이 된다. */
const RATE = {
  krCommission: 0.00015,
  krTransferTax: 0.0015,
  usCommission: 0.001,
  usSecFee: 0.0000278,
  usCapitalGainsTax: 0.22,
} as const;

type MockPosition = { companyId: number; qty: number; avgPriceLocal: number; avgFxRate: number };

type MockOrder = {
  orderId: number;
  weekNo: number;
  companyId: number;
  side: Side;
  qty: number;
  priceLocal: number;
  amountKrw: number;
  saw: Saw;
};

type MockSession = {
  id: number;
  presetId: number;
  runId: string;
  totalWeeks: number;
  currentWeek: number;
  status: "active" | "ended";
  startedAt: string;
  endedAt: string | null;
  cashKrw: number;
  positions: MockPosition[];
  orders: MockOrder[];
  /** `주차번호:토픽id` — 어느 주차에 무엇을 열었는지(FR-047). */
  views: string[];
  /** 주차별 총 평가자산. 지난주 대비와 최대 낙폭이 이 값을 본다. */
  assetByWeek: Record<number, number>;
};

type MockState = { nextSessionId: number; nextOrderId: number; sessions: MockSession[] };

const STORAGE_KEY = "pm:mock:replay";

function empty(): MockState {
  return { nextSessionId: 1, nextOrderId: 9_001, sessions: [] };
}

let state: MockState | null = null;

function load(): MockState {
  if (state !== null) return state;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    state = raw === null ? empty() : (JSON.parse(raw) as MockState);
  } catch {
    // 사생활 보호 모드처럼 저장소를 못 읽는 창이 있다. 그때는 메모리로만 돈다.
    state = empty();
  }
  return state;
}

function save(): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(load()));
  } catch {
    // 못 써도 이번 세션은 메모리에 남아 있으므로 화면은 그대로 돈다.
  }
}

/** 목업 상태를 처음으로 되돌린다 — 콘솔에서 부를 수 있게 `window.pmMock`에 걸어 둔다. */
export function resetMockState(): void {
  state = empty();
  save();
}

/*
 * ─────────────────────────── 오류 ───────────────────────────
 */

/** 계약 `Error` 스키마 그대로 던진다 — 화면의 오류 처리가 실제와 같은 값을 보게 한다. */
export class MockHttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: components["schemas"]["Error"],
  ) {
    super(body.message);
  }
}

function conflict(message: string, details?: Record<string, unknown>): MockHttpError {
  return new MockHttpError(409, {
    code: "MARKET_CLOSED",
    message,
    retryable: false,
    requestId: "mock",
    ...(details ? { details } : {}),
  });
}

function notFound(message: string): MockHttpError {
  return new MockHttpError(404, { code: "NOT_FOUND", message, retryable: false, requestId: "mock" });
}

/*
 * ─────────────────────────── 세션 ───────────────────────────
 */

function toSession(s: MockSession): ReplaySession {
  const preset = presetById(s.presetId);
  return {
    id: s.id,
    presetId: s.presetId,
    runId: s.runId,
    totalWeeks: s.totalWeeks,
    currentWeek: s.currentWeek,
    weekEndOn: preset ? weekEndOn(preset, s.currentWeek) : "1970-01-01",
    status: s.status,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
  };
}

function find(sessionId: number): MockSession {
  const hit = load().sessions.find((s) => s.id === sessionId);
  if (hit === undefined) throw notFound("찾을 수 없는 회차입니다");
  return hit;
}

function presetOf(s: MockSession): MockPreset {
  const preset = presetById(s.presetId);
  if (preset === undefined) throw notFound("찾을 수 없는 시나리오입니다");
  return preset;
}

export function currentSession(): ReplaySession | null {
  const active = load().sessions.find((s) => s.status === "active");
  return active === undefined ? null : toSession(active);
}

export function startSession(presetId: number): ReplaySession {
  const db = load();
  const active = db.sessions.find((s) => s.status === "active");
  // 진행 중인 회차가 있으면 409 + `details.sessionId`(FR-027) — 화면이 그 값으로 이어 붙는다.
  if (active !== undefined) {
    throw conflict("이미 진행 중인 회차가 있습니다", { sessionId: active.id });
  }
  const preset = presetById(presetId);
  if (preset === undefined) throw notFound("찾을 수 없는 시나리오입니다");

  const session: MockSession = {
    id: db.nextSessionId,
    presetId,
    runId: `mock-run-${db.nextSessionId}`,
    totalWeeks: preset.weeks,
    currentWeek: 1,
    status: "active",
    startedAt: new Date().toISOString(),
    endedAt: null,
    cashKrw: SEED_KRW,
    positions: [],
    orders: [],
    views: [],
    assetByWeek: {},
  };
  db.nextSessionId += 1;
  db.sessions.push(session);
  save();
  return toSession(session);
}

export function advance(sessionId: number, currentWeek: number): ReplaySession {
  const s = find(sessionId);
  if (s.status === "ended") throw conflict("이미 끝난 회차입니다");
  // 커서는 서버가 소유한다(FR-042) — 화면이 보던 주차가 다르면 거절한다.
  if (s.currentWeek !== currentWeek) {
    throw conflict("화면이 보고 있는 주차가 서버와 다릅니다", { currentWeek: s.currentWeek });
  }
  rememberAsset(s);
  if (s.currentWeek >= s.totalWeeks) {
    s.status = "ended";
    s.endedAt = new Date().toISOString();
  } else {
    s.currentWeek += 1;
  }
  save();
  return toSession(s);
}

/**
 * 회차를 끝낸다.
 *
 * <p><b>`reason`을 받지 않는다.</b> 계약은 `skip`과 `quit`을 가르지만 세션에 남는 결과는 같다 —
 * 어디로 보낼지는 화면이 정한다(`skip`은 채점표로, `quit`은 일반 화면으로). 목업이 쓰지 않는
 * 값을 받아 두면 "무언가 다르게 처리하는 모양"으로 읽힌다.
 */
export function finish(sessionId: number): ReplaySession {
  const s = find(sessionId);
  rememberAsset(s);
  s.status = "ended";
  s.endedAt = new Date().toISOString();
  save();
  return toSession(s);
}

export function recordView(sessionId: number, topicId: number): void {
  const s = find(sessionId);
  const key = `${s.currentWeek}:${topicId}`;
  if (!s.views.includes(key)) s.views.push(key);
  save();
}

function rememberAsset(s: MockSession): void {
  s.assetByWeek[s.currentWeek] = totalAssetOf(s, s.currentWeek);
}

/*
 * ─────────────────────────── 평가 ───────────────────────────
 */

function positionValueKrw(s: MockSession, p: MockPosition, weekNo: number): number {
  const company = companyById(p.companyId);
  if (company === undefined) return 0;
  const close = closeOf(presetOf(s), company, weekNo);
  const fx = company.currency === "USD" ? fxOf(presetOf(s), weekNo).rate : 1;
  return Math.round(close * p.qty * fx);
}

function totalAssetOf(s: MockSession, weekNo: number): number {
  const stock = s.positions.reduce((sum, p) => sum + positionValueKrw(s, p, weekNo), 0);
  return s.cashKrw + stock;
}

/*
 * ─────────────────────────── 주차 화면 ───────────────────────────
 */

export function week(sessionId: number): ReplayWeek {
  const s = find(sessionId);
  const preset = presetOf(s);
  const weekNo = s.currentWeek;
  const held = new Set(s.positions.filter((p) => p.qty > 0).map((p) => p.companyId));

  const shown = new Map<number, MockCompany>();
  for (const id of held) {
    const company = companyById(id);
    if (company !== undefined) shown.set(id, company);
  }
  for (const company of linkedCompanies(preset, weekNo)) shown.set(company.id, company);

  const prices = [...shown.values()].map((company) => {
    const close = closeOf(preset, company, weekNo);
    const prev = weekNo > 1 ? closeOf(preset, company, weekNo - 1) : null;
    return {
      company: toCompanyRef(company),
      tradeDate: weekEndOn(preset, weekNo),
      closeLocal: close,
      prevCloseLocal: prev,
      changePct: prev === null ? null : Math.round(((close / prev - 1) * 100) * 100) / 100,
      held: held.has(company.id),
    };
  });

  const viewed = new Set(
    s.views.filter((v) => v.startsWith(`${weekNo}:`)).map((v) => Number(v.split(":")[1])),
  );
  const topics = topicsOf(preset, weekNo).map((t) => ({ ...t, viewed: viewed.has(t.id) }));

  // ③은 보유 종목과 이번 주 토픽에 연결된 종목 중 앞 네 개만 — 실제 서비스도 전 종목을 싣지 않는다.
  const metrics = [...shown.values()].slice(0, 4).map((company) => ({
    company: toCompanyRef(company),
    asOfOn: asOfOnFor(preset, weekNo),
    values: metricValuesOf(company, weekNo),
    prev: weekNo > 1 ? metricValuesOf(company, weekNo - 1) : null,
    industry: industryStatsOf(company, weekNo),
  }));

  return {
    session: toSession(s),
    asOf: { weekNo, totalWeeks: s.totalWeeks, weekEndOn: weekEndOn(preset, weekNo) },
    tradable: tradableOf(preset, weekNo),
    prices,
    topics,
    metrics,
    // 설명 문구는 종목마다 같으므로 응답에 한 벌만 싣는다(계약 `metricHelp`).
    metricHelp: METRIC_HELP,
    portfolio: portfolioOf(s, weekNo),
  };
}

function portfolioOf(s: MockSession, weekNo: number): ReplayWeek["portfolio"] {
  const preset = presetOf(s);
  const live = s.positions.filter((p) => p.qty > 0);
  const positions = live.map((p) => {
    const company = companyById(p.companyId)!;
    const close = closeOf(preset, company, weekNo);
    const fx = company.currency === "USD" ? fxOf(preset, weekNo).rate : 1;
    const valueKrw = Math.round(close * p.qty * fx);
    const costKrw = Math.round(p.avgPriceLocal * p.qty * p.avgFxRate);
    return {
      company: toCompanyRef(company),
      qty: p.qty,
      avgPriceLocal: p.avgPriceLocal,
      avgFxRate: p.avgFxRate,
      priceLocal: close,
      valueKrw,
      pnlKrw: valueKrw - costKrw,
      pnlPct: costKrw === 0 ? 0 : Math.round(((valueKrw / costKrw - 1) * 100) * 100) / 100,
      weightPct: 0,
    };
  });

  const stockKrw = positions.reduce((sum, p) => sum + p.valueKrw, 0);
  const totalAssetKrw = s.cashKrw + stockKrw;
  for (const p of positions) {
    p.weightPct = totalAssetKrw === 0 ? 0 : Math.round((p.valueKrw / totalAssetKrw) * 10_000) / 100;
  }

  const prevTotal = weekNo > 1 ? (s.assetByWeek[weekNo - 1] ?? SEED_KRW) : SEED_KRW;
  const changeKrw = totalAssetKrw - prevTotal;

  return {
    totalAssetKrw,
    cashKrw: s.cashKrw,
    stockKrw,
    prevTotalAssetKrw: prevTotal,
    changeKrw,
    changePct: prevTotal === 0 ? null : Math.round((changeKrw / prevTotal) * 10_000) / 100,
    seedKrw: SEED_KRW,
    fx: live.some((p) => companyById(p.companyId)?.currency === "USD")
      ? fxOf(preset, weekNo)
      : null,
    positions,
  };
}

/*
 * ─────────────────────────── 주문 ───────────────────────────
 */

export function orderPanel(sessionId: number, companyId: number): ReplayOrderPanel {
  const s = find(sessionId);
  const preset = presetOf(s);
  const company = companyById(companyId);
  if (company === undefined) throw notFound("찾을 수 없는 종목입니다");

  const weekNo = s.currentWeek;
  const tradable = tradableOf(preset, weekNo);
  const close = tradable ? closeOf(preset, company, weekNo) : null;
  const us = company.currency === "USD";
  const fx = us ? fxOf(preset, weekNo) : null;
  const rate = fx?.rate ?? 1;
  const commission = us ? RATE.usCommission : RATE.krCommission;

  return {
    asOf: { weekNo, totalWeeks: s.totalWeeks, weekEndOn: weekEndOn(preset, weekNo) },
    tradable,
    company: toCompanyRef(company),
    closeLocal: close,
    fx,
    cashKrw: s.cashKrw,
    holdingQty: s.positions.find((p) => p.companyId === companyId)?.qty ?? 0,
    maxBuyQty: close === null ? null : Math.floor(s.cashKrw / (close * (1 + commission) * rate)),
  };
}

function costsOf(company: MockCompany, side: Side, qty: number, priceLocal: number, rate: number): Costs {
  const us = company.currency === "USD";
  const amountKrw = Math.round(priceLocal * qty * rate);
  const commissionRate = us ? RATE.usCommission : RATE.krCommission;
  const feeKrw = Math.round(amountKrw * commissionRate);
  const taxRate = side === "sell" ? (us ? RATE.usSecFee : RATE.krTransferTax) : 0;
  const taxKrw = Math.round(amountKrw * taxRate);
  const settleKrw = side === "buy" ? amountKrw + feeKrw : amountKrw - feeKrw - taxKrw;

  const fees: Costs["fees"] = [
    {
      key: "commission",
      label: `위탁수수료 ${us ? "0.1" : "0.015"}%`,
      amountKrw: feeKrw,
    },
  ];
  if (side === "sell") {
    fees.push(
      us
        ? { key: "secFee", label: "SEC 수수료 0.00278%", amountKrw: taxKrw }
        : { key: "transferTax", label: "증권거래세 0.15%", amountKrw: taxKrw },
    );
  }

  return { amountKrw, feeKrw, taxKrw, settleKrw, cashAfterKrw: 0, fees };
}

const KR_BUY_INFO = [
  "09:00–15:30(한국시간)에 거래되고, 그 밖의 시간에는 마지막으로 거래된 가격에 체결됩니다",
  "원화로 바로 결제됩니다",
  "팔 때 증권거래세 0.15%가 붙습니다",
];

const US_BUY_INFO = [
  "한국시간 밤 22:30–05:00에 거래되고, 그 밖의 시간에는 마지막으로 거래된 가격에 체결됩니다(서머타임 21:30–04:00)",
  "15분 지연 시세로 체결되고 환율이 적용됩니다",
  "팔아서 남은 이익에는 한국이 세금을 부과합니다",
];

export function previewOrder(
  sessionId: number,
  body: { companyId: number; side: Side; qty: number },
): OrderPreview {
  const s = find(sessionId);
  const preset = presetOf(s);
  const company = companyById(body.companyId);
  if (company === undefined) throw notFound("찾을 수 없는 종목입니다");
  const weekNo = s.currentWeek;
  if (!tradableOf(preset, weekNo)) throw conflict("이 주차에는 거래일이 없습니다");

  const us = company.currency === "USD";
  const fx = us ? fxOf(preset, weekNo) : null;
  const priceLocal = closeOf(preset, company, weekNo);
  const costs = costsOf(company, body.side, body.qty, priceLocal, fx?.rate ?? 1);
  const held = s.positions.find((p) => p.companyId === company.id);

  if (body.side === "buy" && costs.settleKrw > s.cashKrw) {
    throw new MockHttpError(409, {
      code: "INSUFFICIENT_CASH",
      message: "현금이 부족합니다",
      retryable: false,
      requestId: "mock",
    });
  }
  if (body.side === "sell" && (held?.qty ?? 0) < body.qty) {
    throw new MockHttpError(409, {
      code: "INSUFFICIENT_QTY",
      message: "보유 수량이 부족합니다",
      retryable: false,
      requestId: "mock",
    });
  }

  const cashAfterKrw = body.side === "buy" ? s.cashKrw - costs.settleKrw : s.cashKrw + costs.settleKrw;
  const gainKrw =
    held === undefined ? 0 : costs.settleKrw - Math.round(held.avgPriceLocal * body.qty * held.avgFxRate);

  return {
    ...costs,
    cashAfterKrw,
    clientOrderId: `mock-${sessionId}-${weekNo}-${company.id}-${body.side}-${body.qty}`,
    company: toCompanyRef(company),
    side: body.side,
    qty: body.qty,
    priceLocal,
    fx,
    marketInfo: body.side === "buy" ? (us ? US_BUY_INFO : KR_BUY_INFO) : [],
    capitalGains:
      us && body.side === "sell"
        ? {
            gainKrw,
            taxKrw: gainKrw > 0 ? Math.round(gainKrw * RATE.usCapitalGainsTax) : null,
            notes: [
              "미국이 아니라 한국이 부과합니다",
              "연 250만원까지 공제되고 이듬해 5월에 신고합니다",
              "잔고에서 바로 빠지지 않습니다",
            ],
          }
        : null,
    // 세션 매매는 언제나 그 주차 종가다(FR-030).
    priceBasis: "close",
  };
}

export function placeOrder(
  sessionId: number,
  body: { companyId: number; side: Side; qty: number; saw?: Saw },
): OrderResult {
  const s = find(sessionId);
  const preview = previewOrder(sessionId, body);
  const company = companyById(body.companyId)!;
  const db = load();
  const weekNo = s.currentWeek;
  const rate = preview.fx?.rate ?? 1;

  const before = s.positions.find((p) => p.companyId === company.id);
  const qtyBefore = before?.qty ?? 0;
  const qtyAfter = body.side === "buy" ? qtyBefore + body.qty : qtyBefore - body.qty;

  if (body.side === "buy") {
    s.cashKrw -= preview.settleKrw;
    if (before === undefined) {
      s.positions.push({
        companyId: company.id,
        qty: body.qty,
        avgPriceLocal: preview.priceLocal,
        avgFxRate: rate,
      });
    } else {
      // 평단은 수량 가중 평균이다 — 비용은 넣지 않는다(계약의 `avgPriceLocal` 주석).
      const totalQty = qtyBefore + body.qty;
      before.avgPriceLocal =
        Math.round(((before.avgPriceLocal * qtyBefore + preview.priceLocal * body.qty) / totalQty) * 100) / 100;
      before.avgFxRate =
        Math.round(((before.avgFxRate * qtyBefore + rate * body.qty) / totalQty) * 10) / 10;
      before.qty = totalQty;
    }
  } else {
    s.cashKrw += preview.settleKrw;
    if (before !== undefined) before.qty = qtyAfter;
  }
  s.positions = s.positions.filter((p) => p.qty > 0);

  const saw: Saw = body.saw ?? { news: false, chart: false, volume: false, fin: false };
  const orderId = db.nextOrderId;
  db.nextOrderId += 1;
  s.orders.push({
    orderId,
    weekNo,
    companyId: company.id,
    side: body.side,
    qty: body.qty,
    priceLocal: preview.priceLocal,
    amountKrw: preview.amountKrw,
    saw,
  });
  save();

  return {
    amountKrw: preview.amountKrw,
    feeKrw: preview.feeKrw,
    taxKrw: preview.taxKrw,
    settleKrw: preview.settleKrw,
    cashAfterKrw: s.cashKrw,
    fees: preview.fees,
    orderId,
    executedAt: `${weekEndOn(presetOf(s), weekNo)}T06:00:00Z`,
    company: toCompanyRef(company),
    side: body.side,
    qty: body.qty,
    priceLocal: preview.priceLocal,
    fx: preview.fx,
    qtyBefore,
    qtyAfter,
    saw,
    // 컷인은 판정 결과가 없을 때 null이어도 매매는 정상이다(003 FR-018).
    cutIn: null,
  };
}

/*
 * ─────────────────────────── 지난 회차·채점 ───────────────────────────
 */

export function runs(): ReplayRun[] {
  return load()
    .sessions.map((s) => ({
      runId: s.runId,
      sessionId: s.id,
      preset: toScenarioPreset(presetOf(s)),
      status: s.status,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      weeksPlayed: s.currentWeek,
      totalWeeks: s.totalWeeks,
    }))
    .reverse();
}

export function scorecard(runId: string): ReplayScorecard {
  const s = load().sessions.find((x) => x.runId === runId);
  if (s === undefined) throw notFound("찾을 수 없는 회차입니다");
  const preset = presetOf(s);
  const weekNo = s.currentWeek;

  const finalAssetKrw = totalAssetOf(s, weekNo);
  const returnPct = Math.round(((finalAssetKrw / SEED_KRW - 1) * 100) * 100) / 100;
  // 벤치마크는 그 구간 시장 등락을 그대로 곱한 값이다 — 목업에서는 그것이 곧 S&P500이다.
  let spx = 1;
  for (let w = 1; w <= weekNo; w += 1) spx *= 1 + (preset.drift[w - 1] ?? 0) / 100;
  const spxReturnPct = Math.round(((spx - 1) * 100) * 100) / 100;

  const series = [SEED_KRW, ...Array.from({ length: weekNo }, (_, i) => s.assetByWeek[i + 1] ?? SEED_KRW)];
  let peak = series[0];
  let mdd = 0;
  for (const value of series) {
    peak = Math.max(peak, value);
    mdd = Math.max(mdd, (peak - value) / peak);
  }

  const checked = s.orders.filter((o) => o.saw.news || o.saw.chart || o.saw.volume || o.saw.fin);

  return {
    runId: s.runId,
    preset: toScenarioPreset(preset),
    startedAt: s.startedAt,
    endedAt: s.endedAt ?? new Date().toISOString(),
    weeksPlayed: weekNo,
    totalWeeks: s.totalWeeks,
    seedKrw: SEED_KRW,
    finalAssetKrw,
    returnPct,
    benchmark: { spxReturnPct, cashReturnPct: 0, unavailableReason: null },
    excessReturnPct: Math.round((returnPct - spxReturnPct) * 100) / 100,
    mddPct: Math.round(mdd * 10_000) / 100,
    contributions: s.positions.map((p) => {
      const company = companyById(p.companyId)!;
      const valueKrw = positionValueKrw(s, p, weekNo);
      const costKrw = Math.round(p.avgPriceLocal * p.qty * p.avgFxRate);
      return {
        company: toCompanyRef(company),
        pctPoints: Math.round(((valueKrw - costKrw) / SEED_KRW) * 10_000) / 100,
      };
    }),
    fxEffectKrw: 0,
    checkRatePct: s.orders.length === 0 ? null : Math.round((checked.length / s.orders.length) * 100),
    timeline: Array.from({ length: weekNo }, (_, i) => {
      const w = i + 1;
      const viewedIds = s.views
        .filter((v) => v.startsWith(`${w}:`))
        .map((v) => Number(v.split(":")[1]));
      const all = topicsOf(preset, w);
      const orders = s.orders.filter((o) => o.weekNo === w);
      return {
        weekNo: w,
        weekEndOn: weekEndOn(preset, w),
        viewedTopics: viewedIds.map((id) => {
          const topic = all.find((t) => t.id === id);
          return {
            id,
            title: topic?.title ?? null,
            occurredOn: topic?.occurredOn ?? weekEndOn(preset, w),
          };
        }),
        orders: orders.map((o) => ({
          orderId: o.orderId,
          company: toCompanyRef(companyById(o.companyId)!),
          side: o.side,
          qty: o.qty,
          priceLocal: o.priceLocal,
          amountKrw: o.amountKrw,
        })),
        sawButDidNotTrade: viewedIds.length > 0 && orders.length === 0,
      };
    }),
    commentary: `${preset.title} 구간을 ${weekNo}주 진행했습니다. 이 해설은 목업이 만든 문장이며 실제 서비스의 해설과 다릅니다.`,
  };
}

/*
 * ─────────────────────────── 지갑 ───────────────────────────
 */

/**
 * 실시간 지갑(`GET /api/wallet`) — 헤더와 지갑 화면이 읽는 값이다.
 *
 * <p><b>세션 지갑과 섞이지 않는다</b>(FR-024). 과거 모의투자의 현금·보유는 위 `MockSession`에
 * 있고, 이것은 그것과 무관한 실시간 쪽 숫자다. 목업에서도 그 경계를 지켜야 두 화면이 서로의
 * 숫자를 보이는 실수를 잡아낼 수 있다.
 */
export function wallet(): components["schemas"]["Wallet"] {
  return {
    totalAssetKrw: 12_480_000,
    cashKrw: 4_180_000,
    stockKrw: 8_300_000,
    pnlKrw: 2_480_000,
    pnlPct: 24.8,
    priceEffectKrw: 2_310_000,
    fxEffectKrw: 170_000,
    cashRatioPct: 33.49,
    fx: { rate: 1_384.2, asOf: new Date().toISOString(), stale: false },
    asOf: new Date().toISOString(),
    positions: [],
  };
}
