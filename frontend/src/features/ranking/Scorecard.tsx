"use client";

import type { Scorecard as ScorecardData } from "@/api/ranking";
import { formatPct, formatSignedPct, roundedPct } from "@/lib/format";

/**
 * 누적 성적표 (FR-022, `spec.md` — 내 포트폴리오 하단).
 *
 * <p><b>확인율이 수익률과 나란히 있는 것이 이 화면의 주장이다.</b> 수익률만 크게 보여 주면
 * 몰빵과 도박이 이기고, 확인율만 보여 주면 성과를 숨긴다. 둘을 같은 크기로 붙여 놓아야
 * "확인 안 하고 번 것"과 "확인하고 잃은 것"이 각각 그대로 읽힌다(`spec/plan.md §8-2`).
 *
 * <p><b>각주를 지우지 않는다.</b> 기여도 합과 총 손익은 매매 비용만큼 어긋난다 — 비용은 현금에서만
 * 빠지고 종목에 배분하지 않기 때문이다(003 `data-model.md §3`). 숫자를 맞추려고 비용을 나눠
 * 붙이면 "그 종목이 얼마를 벌어 줬나"의 답이 흐려진다. 어긋남을 밝히는 쪽을 골랐다.
 */
export function Scorecard({ scorecard }: { scorecard: ScorecardData }) {
  return (
    <section className="glass rounded-3xl p-5">
      <h2 className="mb-3 text-sm font-semibold text-ink-dim">누적 성적표</h2>

      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <Stat label="누적 수익률">
          <span className={`num ${tone(scorecard.cumulativeReturnPct)}`}>
            {formatSignedPct(scorecard.cumulativeReturnPct)}
          </span>
        </Stat>

        <Stat label="확인율">
          {/* 주문 0건은 0%가 아니다 — 확인 없이 산 사람과 구분해야 한다 */}
          <span className="num text-ink">
            {scorecard.checkRatePct === null ? "—" : formatPct(scorecard.checkRatePct)}
          </span>
        </Stat>

        <Stat label="최대 낙폭">
          {/* MDD는 정의상 양수로 오고, 손실이라는 사실은 부호를 붙여 보여 준다 */}
          <span className="num text-ink">
            {roundedPct(scorecard.mddPct) === 0 ? "—" : `-${formatPct(scorecard.mddPct)}`}
          </span>
        </Stat>
      </dl>

      {scorecard.contributions.length > 0 && (
        <>
          <h3 className="mt-5 mb-2 text-xs font-semibold text-ink-faint">종목별 기여도</h3>
          <ul className="flex flex-col gap-1">
            {scorecard.contributions.map((row) => (
              <li key={row.company.id} className="flex items-baseline gap-3 text-sm">
                <span className="text-ink">{row.company.name}</span>
                <span className={`num ml-auto ${tone(row.pctPoints)}`}>
                  {formatSignedPct(row.pctPoints)}p
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-faint">
            기여도 합과 총 손익은 매매 비용만큼 다릅니다
          </p>
        </>
      )}
    </section>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="text-base">{children}</dd>
    </div>
  );
}

/** 손익 색 — 반올림한 값으로 판정한다(`RankingRow`·`HoldingsList`와 같은 규칙). */
function tone(pct: number): string {
  const shown = roundedPct(pct);
  if (shown === 0) return "text-ink-dim";
  return shown < 0 ? "text-neon-pink" : "text-neon-emerald";
}
