import type { components } from "@/api/schema";
import type { Saw } from "@/lib/saw";

type Costs = components["schemas"]["Costs"];

/**
 * 랜딩 네 번째·다섯 번째 절이 재생하는 **예시 시나리오** (010 FR-009·010).
 *
 * <h2>왜 상수인가</h2>
 * <p><b>화면에서 요율을 곱하지 않는다.</b> 비용의 주인은 서버(`TradingCostRates`)이고 헌법 III과
 * 003 FR-025가 그 통과 지점을 하나로 묶어 두었다. 랜딩이 곱셈을 하면 프런트에 비용 계산 경로가
 * 하나 더 생기고, 요율이 바뀔 때 두 곳을 고쳐야 한다. 그래서 <b>이미 계산된 값</b>을 적고
 * 계산 과정을 주석으로 남긴다.
 *
 * <h2>계산 근거 — `spec/plan.md §14` 확정 상수</h2>
 * <pre>
 * 시드                          ₩10,000,000  (계정당 1회, 영속)
 * 예시 가격 × 수량   ₩71,200 × 10주 = ₩712,000
 * 국내 위탁수수료    712,000 × 0.015% = 106.8 → ₩107   (항목별 원 단위 사사오입)
 * 총 출금액                        ₩712,107
 * 주문 후 현금   10,000,000 − 712,107 = ₩9,287,893
 * 하루 뒤 종가                      ₩73,000
 * 평가액                    73,000 × 10 = ₩730,000
 * 주가 등락률        1,800 ÷ 71,200 = +2.5281% → +2.53%
 * </pre>
 *
 * <p>증권거래세(0.15%)는 <b>매도에만</b> 붙으므로 이 매수 예시에서는 0이다.
 *
 * <h2>종목이 가상인 이유</h2>
 * <p><b>실제 상장사 이름에 지어낸 가격을 붙이지 않는다</b>(010 FR-009). 그렇게 하면 사실이 아닌
 * 시세를 그 회사의 것으로 보이게 만든다. 이름 자체에 가상임이 드러나야 하고, 종목 코드도 KRX가
 * 배정하지 않는 값을 쓴다.
 */

/** 예시 종목. 이름과 코드 모두 실재하지 않는다. */
export const DEMO_COMPANY = {
  name: "예시반도체",
  /** KRX가 배정하지 않는 코드다. 실제 종목으로 검색되지 않아야 한다. */
  code: "000000",
  industry: "semiconductor",
  country: "kr",
} as const;

/** 예시 토픽. 실제 기사가 아니라 이 절이 설명하려는 흐름을 위한 문장이다. */
export const DEMO_TOPIC = {
  title: "반도체 수출 규제 완화 논의",
  /** `lib/topicMeta`의 코드다 — `up`이 호재다. 화면에서 라벨을 다시 타이핑하지 않는다. */
  direction: "up",
  keywords: ["수출규제", "완화", "파운드리"],
} as const;

export const DEMO_ORDER = {
  qty: 10,
  priceKrw: 71_200,
} as const;

/**
 * `features/trade/FeeBreakdown`에 그대로 넘기는 비용 내역.
 *
 * <p><b>계약 타입을 쓰는 것이 의도다.</b> 예상·확인·결과 세 자리가 이미 그 컴포넌트를
 * 공유하므로(T006 · SC-011), 랜딩이 비용 줄을 따로 그리면 네 번째 사본이 생긴다. 타입을
 * 빌려 오면 계약이 바뀔 때 이 예시가 먼저 컴파일에서 걸린다.
 */
export const DEMO_COSTS: Costs = {
  amountKrw: 712_000,
  feeKrw: 107,
  // 증권거래세는 매도에만 붙는다(`spec/plan.md §14` 경고 3).
  taxKrw: 0,
  settleKrw: 712_107,
  cashAfterKrw: 9_287_893,
  fees: [{ key: "commission", label: "위탁수수료 0.015%", amountKrw: 107 }],
};

/**
 * 확인 항목의 최종 상태 — **넷 중 셋이다**(확인율 75%).
 *
 * <p>일부러 하나를 비웠다. 네 개를 모두 채우면 확인율이라는 값이 늘 100%인 장식으로 보이고,
 * 이 절이 설명하려는 것(무엇을 안 봤는지도 남는다)이 드러나지 않는다.
 */
export const DEMO_SAW: Saw = { news: true, chart: true, volume: true, fin: false };

/** 네 항목 중 확인한 비율. `DEMO_SAW`에서 세지 않고 적어 두는 것이 화면과 같은 이유다. */
export const DEMO_SAW_RATE_PCT = 75;

/** 하루 뒤(T+1 종가 기준). 채점 시점이 T+1인 것은 `spec/plan.md §14`가 정했다. */
export const DEMO_RESULT = {
  closeKrw: 73_000,
  valueKrw: 730_000,
  changePct: 2.53,
} as const;

/**
 * 예시 랭킹 세 줄 (010 FR-009).
 *
 * <p><b>1위의 확인율이 가장 낮은 것이 이 표의 요점이다.</b> 수익률만으로 줄을 세우면 몰아넣어
 * 이긴 사람이 위에 서는데(`plan.md §8-2`), 확인율을 병기하면 그 사실이 같은 줄에서 보인다.
 * 숫자는 `screens.md §5 S8`의 예시와 같은 값을 쓴다 — 같은 서비스의 같은 예시가 문서와 화면에서
 * 다르면 어느 쪽이 진짜인지 묻게 된다.
 */
export const DEMO_RANKING: readonly {
  rank: number;
  nickname: string;
  assetKrw: number;
  returnPct: number;
  sawRatePct: number;
  me?: boolean;
}[] = [
  { rank: 1, nickname: "펭귄왕", assetKrw: 14_320_000, returnPct: 43.2, sawRatePct: 18 },
  { rank: 2, nickname: "차트마스터", assetKrw: 13_910_000, returnPct: 39.1, sawRatePct: 92 },
  { rank: 47, nickname: "나", assetKrw: 10_240_000, returnPct: 2.4, sawRatePct: 76, me: true },
];
