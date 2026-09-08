/**
 * 비율 막대. **값은 서버가 준 것을 그대로 쓴다** — 화면이 더하거나 나누지 않는다(헌법 III).
 *
 * <p>세 곳이 각자 그리고 있었고 두께·농도가 갈렸다: 지갑 요약 카드 `h-1.5`+`/25`,
 * 지갑 화면 `h-2`+`/30`, 업종별 토픽 `h-1.5`+`/25`. <b>앞의 둘은 같은 지갑 데이터</b>다.
 *
 * <p><b>막대 자체에 테두리·배경 상자를 주지 않는다</b>(005 FR-027 — 카드 안에 카드를 두지
 * 않는다). 트랙이 곧 배경이다.
 *
 * <p><b>`role="img"` + `aria-label`</b>: 막대는 그림이라 스크린리더가 길이를 읽지 못한다.
 * 라벨이 없으면 이 정보가 통째로 사라진다(`AGENTS.md §6` — 색·모양만으로 전달하지 않는다).
 * 라벨이 필요 없는 자리(옆에 숫자가 이미 텍스트로 있는 경우)는 `aria-hidden`을 준다.
 */
const SIZE = {
  sm: "h-1.5",
  md: "h-2",
} as const;

export function Meter({
  percent,
  label,
  size = "sm",
  className = "",
}: {
  /** 0~100. 범위를 벗어난 값은 여기서 자른다 — 막대가 트랙을 넘으면 모양이 깨진다. */
  percent: number;
  /** 없으면 장식으로 보고 접근성 트리에서 뺀다. */
  label?: string;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`${SIZE[size]} overflow-hidden rounded-full bg-line-faint/25 ${className}`}
    >
      {/* 데이터가 정하는 기하는 인라인 style이다 — Tailwind JIT는 빌드 때 이 값을 못 본다. */}
      <div className="h-full rounded-full bg-neon-blue" style={{ width: `${width}%` }} />
    </div>
  );
}

/**
 * 현금 / 주식 비율 — S1 지갑 요약 카드와 S10 지갑 화면이 **같은 것**을 그린다.
 *
 * <p>두 곳이 `현금 N% · 주식 N%`라는 `aria-label` 문자열까지 따로 적고 있었다. 같은 응답
 * (`GET /api/wallet`)에서 온 같은 값이라 두 화면이 다르게 보일 수 없어야 한다(001 FR-023 · NF-01).
 *
 * @param size 카드는 `sm`, 지갑 화면은 `md`. 그 화면에서 이 막대가 갖는 무게가 다르다
 */
export function AssetRatio({
  cashRatioPct,
  size = "sm",
  textClass = "text-xs",
}: {
  cashRatioPct: number;
  size?: keyof typeof SIZE;
  /** 라벨 크기 — 카드는 `text-xs`, 지갑 화면은 `text-sm`. */
  textClass?: string;
}) {
  /*
   * ⚠️ **한 번만 반올림하고 나머지는 뺀다.** 둘을 각자 반올림하면 합이 100이 되지 않는다 —
   * `cashRatioPct`가 50.5면 현금 51%, 주식 50%로 **101%**가 쓰인다(49.5·2.5도 같다).
   * 돈을 다루는 화면에서 비율 두 개가 100을 넘으면 사용자는 숫자를 믿지 않는다.
   * 막대는 `cashRatioPct` 원본을 쓰므로 라벨과 1% 미만 어긋날 수 있지만, 그건 눈에 보이지
   * 않는 차이이고 여기서 지켜야 하는 것은 **쓰인 두 수의 합**이다.
   */
  const cashPct = Math.round(Math.max(0, Math.min(100, cashRatioPct)));
  const cash = String(cashPct);
  const stock = String(100 - cashPct);

  return (
    <>
      <div className={`flex items-baseline justify-between ${textClass}`}>
        <span className="text-ink-dim">현금</span>
        <span className="num text-ink">{cash}%</span>
      </div>
      <Meter percent={cashRatioPct} size={size} label={`현금 ${cash}% · 주식 ${stock}%`} />
      <div className={`flex items-baseline justify-between ${textClass}`}>
        <span className="text-ink-dim">주식</span>
        <span className="num text-ink">{stock}%</span>
      </div>
    </>
  );
}
