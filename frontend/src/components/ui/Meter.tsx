import { Tooltip } from "./Tooltip";
import { CASH_KEY, industryFillClass } from "@/lib/industryColor";
import { formatKrw, formatPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";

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
  fillClass = "bg-neon-blue",
  className = "",
}: {
  /** 0~100. 범위를 벗어난 값은 여기서 자른다 — 막대가 트랙을 넘으면 모양이 깨진다. */
  percent: number;
  /** 없으면 장식으로 보고 접근성 트리에서 뺀다. */
  label?: string;
  size?: keyof typeof SIZE;
  /**
   * 채움색. 기본은 **활성·강조의 `neon-blue`**다 — 하나뿐인 값을 읽는 막대(진행률·비중)가
   * 그 자리다.
   *
   * <p><b>업종을 가리키는 막대는 업종 포인트 컬러를 받는다</b>(2026-09-16 · `AGENTS.md §1`) —
   * `news/IndustryStatCard`가 `industryFillClass()`를 넘긴다. 여섯 업종이 전부 파랑이면
   * 막대가 어느 업종인지를 말하지 못하고, 그 말은 왼쪽 라벨 혼자 지고 있었다.
   *
   * <p><b>완성된 클래스를 받는다</b> — 여기서 `` `bg-${...}` ``로 조립하면 Tailwind가 빌드 때
   * 못 보고 채움이 통째로 빠진다(§1).
   */
  fillClass?: string;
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
      <div className={`h-full rounded-full ${fillClass}`} style={{ width: `${width}%` }} />
    </div>
  );
}

/**
 * **자산 구성 한 줄** — 현금과 업종이 한 막대에 이어 붙고, 아래 색 점 범례가 어느 색이
 * 무엇인지 말한다. S9 포트폴리오와 S10 지갑이 **사용자 정보 카드 안에서** 같은 것을 쓴다.
 *
 * <p>줄마다 막대를 하나씩 두던 목록을 2026-09-08에 이 모양으로 합쳤다(사용자 요청). 조각이
 * 한 줄에 붙어 있으면 <b>서로의 크기를 견주는 데 눈이 움직이지 않아도 되고</b>, 카드 하나가
 * 통째로 줄어 화면이 사용자 정보 + 보유 종목 두 장이 된다.
 *
 * <p>⚠️ <b>조각 색은 세 번째 색 축이다</b> — `AGENTS.md §1`이 허용한 두 축(의미색·국가색)
 * 밖이다. 경위와 색 고른 기준은 `lib/industryColor.ts`와 `globals.css`에 있고, <b>스펙 정정이
 * 필요하다</b>. 색만으로 말하지 않도록 범례가 이름과 비율을 글자로 함께 준다(§6).
 *
 * <p><b>범례의 업종 이름은 2급 글자 그대로 둔다</b>(업종색으로 칠하지 않는다) — 바로 왼쪽
 * 색 점이 이미 그 색이고, 같은 정보를 두 번 칠하면 여섯 줄이 전부 유채색 글자가 되어
 * 오른쪽의 비율 숫자(1급)가 묻힌다. 색 점이 없는 자리에서만 글자가 색을 받는다
 * (`industryTextClass` · `AGENTS.md §1`).
 *
 * <p><b>보유가 없는 업종은 조각도 범례도 없다.</b> 계약 enum 여섯 개를 미리 깔면 폭 0짜리
 * 조각과 `0%` 범례가 남는다 — `screens.md §7`이 금지하는 `0`으로 채우기다.
 *
 * <h2>화면이 하는 계산은 <b>같은 분모의 퍼센트 더하기</b> 하나다</h2>
 * `weightPct`는 서버가 <b>총자산</b>으로 나눠 준 값이고(`AssetValuationService` —
 * `pct(valueKrw, totalAssetKrw)`), `cashRatioPct`도 같은 분모다. 그래서 업종별로 모으는 것은
 * 나눗셈을 다시 하는 것이 아니라 <b>서버가 정한 몫을 묶는 것</b>이다 — 금액도 환율도 여기서
 * 만들지 않는다(헌법 III). 서버가 업종 합계를 직접 주게 되면 이 함수가 사라진다.
 *
 * <p><b>반올림은 표시할 때 한 번만 한다.</b> 조각마다 먼저 반올림해 더하면 합이 100에서
 * 어긋난다 — 현금/주식 두 조각만 그리던 시절에도 `50.5`가 현금 51% · 주식 50%로 쓰여 합이
 * **101%**가 됐다. 조각이 늘면 더 자주 난다.
 * <b>막대 폭은 반올림하지 않은 값</b>을 쓴다: 눈에 보이는 것은 길이지 소수점이 아니다.
 *
 * <p><b>`Map`으로 모은다.</b> 객체 리터럴에 `industry`를 키로 쌓으면 `constructor` 같은 값이
 * 왔을 때 상속된 함수와 더해진다(`lib/lookup` 참고). `Map`은 프로토타입을 상속하지 않는다.
 */
export function AssetMix({
  cashRatioPct,
  cashKrw,
  holdings,
}: {
  cashRatioPct: number;
  /**
   * 현금 **금액**. 지갑(S10)과 S1 요약 카드만 넘긴다 — 남의 포트폴리오에서는 계약이 주지
   * 않는다(004 FR-015). 없으면 현금 조각의 읽음말에 금액 줄이 없다.
   */
  cashKrw?: number;
  /** 지갑의 `Position[]`과 포트폴리오의 `Holding[]`이 그대로 들어온다 — 둘 다 이 셋을 갖는다. */
  holdings: readonly { company: { industry: string }; weightPct: number; valueKrw: number }[];
}) {
  /*
   * 현금이 마지막 조각인 것은 `HoldingsList`와 같은 규칙이다 — 업종이 아니라 **아직 아무 데도
   * 들어가지 않은 나머지**라, 비중이 크다고 앞에 서면 방문마다 자리가 바뀐다.
   */
  const segments = [
    ...industryMix(holdings),
    { key: CASH_KEY, label: "현금", percent: cashRatioPct, valueKrw: cashKrw },
  ];

  return (
    <div className="flex w-full flex-col gap-2">
      {/*
        조각 폭은 데이터가 정하는 기하라 인라인 `style`이다(AGENTS.md §0의 유일한 예외) —
        Tailwind JIT는 빌드 때 이 값을 못 본다.

        **`overflow-hidden`을 쓰지 않는다.** 조각이 포커스를 받는 요소가 되면서 초점 테두리가
        상자에 잘리기 때문이다. 양 끝은 첫·마지막 조각이 스스로 둥글게 만든다.

        **조각마다 툴팁을 직접 조립하지 않는다** — `overflow`에 잘리고 `position: fixed`로도
        못 빠져나온다(`AGENTS.md §6`). 공용 `Tooltip`이 `#tooltip-root`로 포털한다.
      */}
      <div className="flex h-2.5 w-full rounded-full bg-line-faint/25">
        {segments.map((segment, index) => {
          const reading = segmentReading(segment);
          return (
            <Tooltip
              key={segment.key}
              content={reading}
              anchorStyle={{ width: `${clamp(segment.percent)}%` }}
            >
              {/*
                **호버로만 되는 정보는 없는 정보다**(`AGENTS.md §6`). 조각이 초점을 받고
                자기 이름으로 읽음말을 그대로 갖는 이유다 — 마우스가 없어도 값에 닿는다.
                이름과 툴팁이 같은 말이므로 패널은 `aria-hidden`이 된다(노드 `children` 규칙).
              */}
              <span
                tabIndex={0}
                aria-label={reading}
                className={`h-2.5 w-full ${industryFillClass(segment.key)} ${
                  index === 0 ? "rounded-l-full" : ""
                } ${index === segments.length - 1 ? "rounded-r-full" : ""}`}
              />
            </Tooltip>
          );
        })}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {segments.map((segment) => (
          <li key={segment.key} className="flex items-center gap-1.5 text-xs">
            <span
              aria-hidden
              className={`size-2 shrink-0 rounded-full ${industryFillClass(segment.key)}`}
            />
            <span className="text-ink-dim">{segment.label}</span>
            <span className="num text-ink">{formatPct(segment.percent)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Segment = { key: string; label: string; percent: number; valueKrw?: number };

/**
 * 업종별로 몫을 묶고 큰 것부터 세운다. 보유가 없는 업종은 애초에 키가 생기지 않는다.
 *
 * <p>비중과 <b>평가액을 함께</b> 묶는다 — 둘 다 서버가 준 값이고, 더하는 것은 같은 분모의
 * 몫과 같은 통화의 금액뿐이다. 환율은 이미 서버가 지났다(헌법 III).
 */
function industryMix(
  holdings: readonly { company: { industry: string }; weightPct: number; valueKrw: number }[],
): Segment[] {
  const byIndustry = new Map<string, { percent: number; valueKrw: number }>();
  for (const holding of holdings) {
    const industry = holding.company.industry;
    const sum = byIndustry.get(industry) ?? { percent: 0, valueKrw: 0 };
    byIndustry.set(industry, {
      percent: sum.percent + holding.weightPct,
      valueKrw: sum.valueKrw + holding.valueKrw,
    });
  }
  return [...byIndustry]
    .map(([industry, sum]) => ({ key: industry, label: industryLabel(industry), ...sum }))
    .sort((a, b) => b.percent - a.percent);
}

/**
 * 조각 하나의 읽음말 — `반도체 · 비중 22.66% · ₩2,320,588`.
 *
 * <p>금액을 모르는 조각(남의 현금)은 <b>비중까지만</b> 쓴다. `0`이나 `—`로 채우지 않는다 —
 * 모르는 것과 없는 것은 다르고, 채우면 남의 현금 금액을 안다는 뜻이 된다(FR-015).
 */
function segmentReading(segment: Segment): string {
  const shown = `${segment.label} · 비중 ${formatPct(segment.percent)}`;
  return segment.valueKrw === undefined ? shown : `${shown} · ${formatKrw(segment.valueKrw)}`;
}

/** 막대를 넘치게 하지 않는다 — `Meter`가 자기 폭에 하는 것과 같은 방어다. */
function clamp(percent: number): number {
  return Math.max(0, Math.min(100, percent));
}
