/**
 * 표시 포맷 — `screens.md §2-7`. 화면에 보이는 숫자는 전부 여기를 통과한다.
 *
 * Intl.NumberFormat 인스턴스는 만드는 비용이 크다(수 ms). 모듈 레벨에서 한 번만 만든다 —
 * 헤더는 리렌더가 잦아서 렌더마다 new 하면 T063의 1초 예산을 이것만으로 갉아먹는다.
 */
const KRW = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const RATE = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const USD = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
 * ⚠️ 003이 `features/trade/format.ts`에 같은 일을 하는 `usd()`를 갖고 있다. 그쪽을 이걸로
 * 바꾸는 건 003 오너 판단이라 002가 건드리지 않았다 — 지금은 형식이 같지만 한쪽만 고치면
 * 확인 다이얼로그와 종목 헤더의 달러가 어긋난다.
 */
export function formatUsd(amount: number): string {
  return `$${USD.format(amount)}`;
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
