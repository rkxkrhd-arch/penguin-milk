import type { components } from "@/api/schema";

/** 종목 통화 — 계약이 정한 두 값(`KRW | USD`). 화면이 문자열로 다시 적지 않는다. */
type Currency = components["schemas"]["Currency"];

/**
 * 표시 포맷 — `screens.md §2-7`. 화면에 보이는 숫자는 전부 여기를 통과한다.
 *
 * Intl.NumberFormat 인스턴스는 만드는 비용이 크다(수 ms). 모듈 레벨에서 한 번만 만든다 —
 * 헤더는 리렌더가 잦아서 렌더마다 new 하면 T063의 1초 예산을 이것만으로 갉아먹는다.
 */
const KRW = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const RATE = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const USD = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 통화 기호를 붙일 수 없을 때 — 자릿수만 맞춘다(`formatLocalPrice` 참고). */
const PLAIN = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });

/** 총자산·손익 등 원 단위 정수(계약의 `Money`). `₩10,240,000` */
export function formatKrw(won: number): string {
  return `₩${KRW.format(Math.round(won))}`;
}

/** 부호를 붙인 원화. 손익 표시용 — `+₩120,000` / `-₩8,400` */
export function formatSignedKrw(won: number): string {
  return `${won < 0 ? "-" : "+"}${formatKrw(Math.abs(won))}`;
}

/** 환율은 소수 2자리 고정 — `₩1,384.20` */
export function formatRate(rate: number): string {
  return `₩${RATE.format(rate)}`;
}

/**
 * 달러 — **미국 종목 병기 전용** `$412.30` (`screens.md §2-5` · 002 FR-026).
 *
 * 지갑·랭킹은 원화만 쓴다(§5). 달러가 나오는 자리는 종목 화면(S5 헤더·S6 카드)과
 * 주문 흐름(S7)뿐이고, **셋이 같은 형식이어야 한다**(FR-026: *"통화 표시는 단일 규칙을
 * 모든 위치에서"*). 그래서 화면 옆이 아니라 여기 둔다.
 *
 * 003 `features/trade/format.ts`의 `usd`가 이걸 재수출한다(2026-09-04 통합) — 그전에는 같은
 * 형식을 두 벌로 구현하고 있었고, 한쪽만 고치면 확인 다이얼로그와 종목 헤더의 달러가 어긋났다.
 */
export function formatUsd(amount: number): string {
  return `$${USD.format(amount)}`;
}

/**
 * 표시용으로 반올림한 퍼센트.
 *
 * **색·부호·글자가 같은 숫자 하나에서 나와야 한다.** 원본값으로 색을 정하면 `-0.004`가
 * `-0.00%`라고 쓰인 채 분홍으로 칠해진다 — 0%인데 손실 색이다(§2-2 · AGENTS.md §1).
 * 그래서 색을 고르는 쪽도 이 값을 쓴다.
 */
export function roundedPct(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}

/**
 * 부호를 붙인 퍼센트 — `+2.40%` / `-2.08%` / `0.00%`.
 *
 * 등락률(002 FR-008, 소수 2자리)과 겹침 캡션의 주가(FR-016, 소수 1자리)가 같은 규칙을 쓴다.
 * 각자 만들면 한쪽만 반올림 처리를 놓쳐 위와 같은 거짓말이 생긴다.
 */
export function formatSignedPct(value: number, digits = 2): string {
  const shown = roundedPct(value, digits);
  return `${shown > 0 ? "+" : ""}${shown.toFixed(digits)}%`;
}

/**
 * 부호 없는 퍼센트 — `66.67%` / `0.00%`.
 *
 * 확인율·비중·최대 낙폭처럼 **방향이 없는 값**에 쓴다. 여기에 `formatSignedPct`를 쓰면
 * 확인율 66.67%가 `+66.67%`로 나와 "올랐다"로 읽힌다 — 그건 올라간 게 아니라 그냥 값이다.
 * 반올림은 `roundedPct`를 함께 지나 표시와 색이 갈리지 않게 한다.
 */
export function formatPct(value: number, digits = 2): string {
  return `${roundedPct(value, digits).toFixed(digits)}%`;
}

/**
 * 거래량 배수 — `3.2×`의 숫자 부분. **버림이다.**
 *
 * `toFixed(1)`로 반올림하면 `1.9987`이 **`2.0×`로 쓰이는데 급증 강조는 안 붙는다** — 서버 기준
 * (원본 ≥ 2)으로는 급증이 아니기 때문이다. 같은 화면에 `2.0×` 강조된 카드와 안 된 카드가
 * 나란히 서고, 사용자는 같은 숫자에 반대 의미를 본다(코드리뷰 2026-09-02).
 *
 * **반올림값으로 판정을 바꾸지 않는다** — 그러면 차트가 급증 아니라고 한 날을 카드가 급증으로
 * 말하게 되고(차트는 서버 `Bar.spike`를 쓴다) SC-005가 걱정하는 갈림이 생긴다.
 * 표시를 버림으로 낮춰 **판정과 같은 편에** 세운다: 과장하지 않는 쪽으로 틀린다.
 */
export function formatMultiple(ratio: number): string {
  return `${(Math.floor(ratio * 10) / 10).toFixed(1)}×`;
}

/**
 * 배수 지표 — PER·PBR처럼 소수 1자리로 읽는 값.
 *
 * 상세 화면의 참고 지표(US4 T054)도 PER을 그린다. 각자 `toFixed`를 쓰면 같은 종목이 카드에서
 * `17.4`, 상세에서 `17.43`으로 나온다 — AGENTS.md §5가 경고하는 그 어긋남이다.
 */
export function formatMetricValue(value: number): string {
  return value.toFixed(1);
}

/**
 * `2026-08-31` → `8/31`.
 *
 * 토픽 핀·관련 뉴스 행·겹침 캡션이 **같은 형식이어야 한다**(FR-016) — 같은 토픽이 화면 세
 * 군데에 나오므로 하나만 `08/31`이 되면 다른 날처럼 읽힌다.
 *
 * `Date`를 지나지 않는다 — `new Date("2026-08-31")`은 UTC 자정으로 파싱돼 한국 시간으로는
 * 9/1이 되고, 서버가 준 거래일이 하루 밀린다.
 */
export function formatMonthDay(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  return `${Number(month)}/${Number(day)}`;
}

/**
 * 고시 시각 `HH:MM`. 서버는 UTC ISO로 주고 사용자는 한국 시간으로 읽는다.
 * timeZone을 고정하지 않으면 해외 로케일 브라우저에서 다른 시각이 뜬다.
 */
export function formatHhmm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  });
}

/**
 * `2026-08-31` → `2026.08.31`.
 *
 * 차트 커서 읽음창이 쓴다. **`formatMonthDay`를 쓰지 않는 이유는 `1Y` 구간이 해를 넘기기
 * 때문이다** — `1/5`가 올해인지 작년인지 알 수 없고, 차트에서 그 구분은 곧 "어느 지점을
 * 보고 있는가"다. 핀·관련 뉴스·겹침 캡션의 `M/D`(FR-016)는 같은 토픽이 세 군데에 나오는
 * 자리라 그대로 둔다 — 여기는 그 셋과 짝지어 읽히는 자리가 아니다.
 *
 * `Date`를 지나지 않는 것은 `formatMonthDay`와 같은 이유다 — UTC 자정 파싱으로 하루 밀린다.
 */
export function formatYmd(isoDate: string): string {
  return isoDate.replaceAll("-", ".");
}

/** 주식 수·건수처럼 **단위가 붙지 않는 정수** — `42,812,000`. */
export function formatCount(value: number): string {
  return KRW.format(Math.round(value));
}

/**
 * 축 눈금용 축약 — `4,281만` · `1.2억` · `8,300`.
 *
 * **축에는 전체 자릿수를 쓸 수 없다.** 거래량 축 눈금이 `42,812,000`이면 56px 칸을 넘고,
 * 세 줄이 서로 붙어 읽히지 않는다. 정확한 값은 커서 읽음창이 `formatCount`로 준다 —
 * **축은 크기의 감을, 읽음창은 값을 준다.**
 *
 * 만·억으로 끊는 것은 한국어 수 읽기 단위다(`1.2억`을 `120M`으로 쓰면 한 번 더 번역해야 한다).
 * 억은 소수 1자리까지, 만은 정수까지 — `1.2억`과 `4,281만`이 같은 글자 수 안에 들어온다.
 */
export function formatCompactCount(value: number): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded);
  if (abs >= 100_000_000) return `${(rounded / 100_000_000).toFixed(1)}억`;
  if (abs >= 10_000) return `${KRW.format(Math.round(rounded / 10_000))}만`;
  return KRW.format(rounded);
}

/**
 * **종목 통화 그대로**의 가격 — 미국 `$412.30` · 국내 `₩71,200`.
 *
 * <h4>왜 원화로 환산하지 않나</h4>
 *
 * `screens.md §2-5`는 원화를 주 통화로 두지만 <b>차트는 예외다.</b> `Bar.close`는 종목 통화의
 * 그날 종가이고(`getCloseLocal`), 원화로 바꾸려면 <b>그날의 환율</b>이 있어야 한다. 우리가 가진
 * 것은 오늘의 기준환율 하나뿐이라, 그것으로 1년치를 곱하면 <b>환율이 움직인 만큼을 주가가
 * 움직인 것처럼 그리게 된다.</b> 헌법 III이 환율 통과 지점을 하나로 묶은 것도 이런 두 번째
 * 환산 경로를 막기 위해서다.
 *
 * 그래서 축과 읽음창은 종목 통화로 쓰고, <b>기호를 붙여</b> 어느 통화인지 말한다.
 * 원화 현재가는 헤더가 `DualCurrency`로 크게 보여 준다.
 *
 * <h4>통화를 아직 모를 때</h4>
 *
 * 통화는 `/chart`가 아니라 `/companies/{id}`가 준다 — 차트가 먼저 도착할 수 있다. 그때
 * <b>기호를 추측하지 않고</b> 숫자만 쓴다(`AGENTS.md §3` — 그럴듯한 값을 그리지 않는다).
 * `$`를 잠깐 붙였다가 `₩`로 바꾸는 것은 조용한 거짓말이다.
 */
export function formatLocalPrice(value: number, currency: Currency | undefined): string {
  if (currency === "USD") return formatUsd(value);
  if (currency === "KRW") return formatKrw(value);
  return PLAIN.format(value);
}
