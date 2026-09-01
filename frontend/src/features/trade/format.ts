/** 003 거래 화면 공용 표시 포맷. 계산은 서버가 하고 여기서는 표기만 한다(헌법 III). */

/** 원화 — 항상 정수(서버가 원 단위로 반올림해 준다). */
export function won(amount: number): string {
  return `₩${Math.round(amount).toLocaleString("ko-KR")}`;
}

/** 달러 — 미국 종목 병기용. 소수 2자리. */
export function usd(amount: number): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 종목 통화에 맞춘 가격 표기. */
export function price(amount: number, currency: string): string {
  return currency === "USD" ? usd(amount) : won(amount);
}

/** 퍼센트 — 부호 포함. */
export function pct(value: number, digits = 2): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

/**
 * `장 마감 · 다음 개장 HH:MM (한국시간)` 의 HH:MM — 서버가 준 ISO를 **한국시간으로** 표기한다.
 * 미국 종목이어도 사용자는 한국시간으로 본다(FR-004).
 */
export function hhmmKst(iso: string): string {
  return new Date(iso).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Seoul",
  });
}
