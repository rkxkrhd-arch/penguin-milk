/**
 * 003 거래 화면 공용 표시 포맷. 계산은 서버가 하고 여기서는 표기만 한다(헌법 III).
 *
 * 원화·환율·시각은 **001 셸의 `lib/format`을 그대로 쓴다** — 같은 숫자가 헤더에서는 `₩10,240,000`,
 * 다이얼로그에서는 다른 모양으로 보이면 사용자는 다른 값으로 읽는다. 여기 남은 것은
 * 거래 화면에만 필요한 표기(달러 병기·퍼센트)뿐이다.
 */
import { formatHhmm, formatKrw, formatRate, formatSignedPct } from "@/lib/format";

/** 원화 — 항상 정수(서버가 원 단위로 반올림해 준다). */
export const won = formatKrw;

/** 환율 — 소수 2자리(`₩1,384.20`). 헤더의 환율 표기와 같은 함수다. */
export const rate = formatRate;

/**
 * `장 마감 · 다음 개장 HH:MM (한국시간)` 의 HH:MM — 서버가 준 ISO를 **한국시간으로** 표기한다.
 * 미국 종목이어도 사용자는 한국시간으로 본다(FR-004).
 */
export const hhmmKst = formatHhmm;

/** 달러 — 미국 종목 병기용. 소수 2자리. */
export function usd(amount: number): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 종목 통화에 맞춘 가격 표기. */
export function price(amount: number, currency: string): string {
  return currency === "USD" ? usd(amount) : won(amount);
}

/**
 * 퍼센트 — 부호 포함. 001 셸의 것을 그대로 쓴다.
 *
 * 자체 구현이었을 때는 반올림 전 값으로 부호를 정해, `-0.004`가 `-0.00%`로 쓰이면서 손실 색을
 * 받는 구멍이 있었다(`lib/format`의 `roundedPct` 주석). 004 랭킹·포트폴리오가 세 번째 소비처가
 * 되면서 그 파일의 *"쓰는 곳이 늘면 `lib`으로 올린다"*는 규칙대로 넘겼다 —
 * `won`·`rate`·`hhmmKst`가 이미 그렇게 넘어가 있다.
 */
export const pct = formatSignedPct;
