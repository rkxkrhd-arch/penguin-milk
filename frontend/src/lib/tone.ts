import { roundedPct } from "./format";

/**
 * 부호가 정하는 **의미색** — 양수 `neon-emerald` · 음수 `neon-pink` · 0 중립.
 *
 * <p><b>같은 세 줄이 아홉 벌이었다.</b> `HoldingsList`·`MyOrdersList`·`RankingRow`·`Scorecard`·
 * `portfolio/page`·`WalletCard`·`WalletSummaryCard`가 각자 `tone()`을 갖고 있었고,
 * `CompanyCard`·`PriceHeader`는 `ChangePct` 안에 인라인으로 들고 있었다.
 *
 * <p><b>0에 의미색을 칠하지 않는다</b>(`screens.md §2-2` · `AGENTS.md §1`). 오르지도 내리지도
 * 않은 것이라, 초록으로 칠하면 사용자가 이익으로 읽는다 — 돈을 다루는 화면에서 그건 거짓말이다.
 * 손익(원 단위 정수)·등락률·톤 평균이 모두 이 규칙을 쓴다: <b>방향이 있는 값</b>이면 같다.
 *
 * <p>확인율·비중처럼 <b>방향이 없는 값</b>에는 쓰지 않는다. 그건 오른 게 아니라 그냥 값이라
 * `text-ink`·`text-ink-dim`이다(`lib/format.formatPct`가 같은 구분을 한다).
 */
export function signTone(value: number): string {
  if (value === 0) return "text-ink-dim";
  return value < 0 ? "text-neon-pink" : "text-neon-emerald";
}

/**
 * 퍼센트의 의미색 — **화면에 보이는 값으로 판정한다.**
 *
 * <p>원본값으로 색을 정하면 `-0.004`가 <b>`-0.00%`라고 쓰인 채 분홍</b>으로 칠해진다.
 * 사용자는 "0%인데 왜 손실 색이지"를 보게 되고, 그건 `signTone`이 하지 않겠다고 말한 바로
 * 그것이다. 색·부호·글자가 <b>같은 숫자 하나</b>에서 나와야 어긋나지 않는다
 * (`lib/format.roundedPct`).
 *
 * @param digits 표시 자릿수. 함께 쓰는 `formatSignedPct`에 넘긴 값과 **같아야 한다** —
 *               다르면 판정과 표기가 다시 갈린다
 */
export function pctTone(value: number, digits = 2): string {
  return signTone(roundedPct(value, digits));
}
