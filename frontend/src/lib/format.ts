/**
 * 표시 포맷 — `screens.md §2-7`. 화면에 보이는 숫자는 전부 여기를 통과한다.
 *
 * Intl.NumberFormat 인스턴스는 만드는 비용이 크다(수 ms). 모듈 레벨에서 한 번만 만든다 —
 * 헤더는 리렌더가 잦아서 렌더마다 new 하면 T063의 1초 예산을 이것만으로 갉아먹는다.
 */
const KRW = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const RATE = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
