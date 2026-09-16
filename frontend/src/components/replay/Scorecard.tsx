import type { ReplayScorecard as ReplayScorecardData } from "@/api/replay";
import { Stat } from "@/components/ui/Stat";
import { SectionCard } from "@/components/ui/Surface";
import { formatKrw, formatPct, formatSignedKrw, formatSignedPct, formatYmd, roundedPct } from "@/lib/format";
import { pctTone, signTone } from "@/lib/tone";

/** 벤치마크가 없을 때의 머리말(FR-044). 사유는 서버가 준 문장을 뒤에 그대로 붙인다. */
export const NO_BENCHMARK = "벤치마크 없음";

/**
 * 회차 채점표 (009 FR-043~FR-046·FR-048 · S81).
 *
 * <p>1차 `features/ranking/Scorecard`와 **줄 구성이 같다** — 수익률·확인율·최대 낙폭을 같은 크기로
 * 나란히 두고, 기여도 목록과 각주도 같다. 그 컴포넌트를 그대로 쓰지 못한 것은 받는 타입이 1차
 * `Scorecard`(누적)이고 이쪽은 구간 단위 `ReplayScorecard`라 필드 이름부터 다르기 때문이다.
 * 표기 규칙(`—`·`pctTone`·MDD의 부호)은 그쪽 주석의 것을 그대로 따른다.
 *
 * <p><b>순위·등수가 없다</b>(FR-048). 계약에 필드가 없고 화면도 만들지 않는다 — 플레이 결과는
 * 기록으로만 남는다.
 *
 * <p><b>벤치마크는 보간하지 않는다</b>(FR-044). 지수에 구멍이 있으면 `spxReturnPct`가 `null`이고
 * 사유가 실린다 — 그때 초과수익률도 `null`이라 두 자리가 함께 `벤치마크 없음`이 된다.
 */
export function Scorecard({ scorecard }: { scorecard: ReplayScorecardData }) {
  const { benchmark } = scorecard;
  const mdd = roundedPct(scorecard.mddPct);

  return (
    <SectionCard title="회차 성적표">
      <header className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-lg font-bold text-ink">{scorecard.preset.title}</h3>
        <span className="num text-sm text-ink-dim">
          {formatYmd(scorecard.preset.startOn)} ~ {formatYmd(scorecard.preset.endOn)}
        </span>
        <span className="num text-sm text-ink-faint">
          {scorecard.weeksPlayed} / {scorecard.totalWeeks}주 진행
        </span>
      </header>

      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <Stat label="수익률">
          <span className={`num ${pctTone(scorecard.returnPct)}`}>
            {formatSignedPct(scorecard.returnPct)}
          </span>
        </Stat>

        <Stat label="초과수익률 (S&P500 대비)">
          {scorecard.excessReturnPct === null ? (
            <span className="text-sm text-ink-dim">
              {NO_BENCHMARK}
              {benchmark.unavailableReason && `: ${benchmark.unavailableReason}`}
            </span>
          ) : (
            <span className={`num ${pctTone(scorecard.excessReturnPct)}`}>
              {formatSignedPct(scorecard.excessReturnPct)}
            </span>
          )}
        </Stat>

        <Stat label="최대 낙폭">
          {/* MDD는 정의상 양수로 오고, 손실이라는 사실은 부호를 붙여 보여 준다(1차와 같다) */}
          <span className="num text-ink">{mdd === 0 ? "—" : `-${formatPct(scorecard.mddPct)}`}</span>
        </Stat>

        <Stat label="환율 효과">
          <span className={`num ${signTone(scorecard.fxEffectKrw)}`}>
            {formatSignedKrw(scorecard.fxEffectKrw)}
          </span>
        </Stat>

        <Stat label="확인율">
          {/* 주문 0건은 0%가 아니다 — 확인 없이 산 사람과 구분해야 한다 */}
          <span className="num text-ink">
            {scorecard.checkRatePct === null ? "—" : formatPct(scorecard.checkRatePct)}
          </span>
        </Stat>

        <Stat label="시드 → 최종 평가자산">
          <span className="num text-ink">
            {formatKrw(scorecard.seedKrw)} → {formatKrw(scorecard.finalAssetKrw)}
          </span>
        </Stat>
      </dl>

      <h4 className="mt-5 mb-2 text-xs font-semibold text-ink-faint">같은 기간 벤치마크</h4>
      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex items-baseline justify-between">
          <dt className="text-ink-dim">내 회차</dt>
          <dd className={`num ${pctTone(scorecard.returnPct)}`}>{formatSignedPct(scorecard.returnPct)}</dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-ink-dim">S&P500 매수 후 보유</dt>
          <dd className={benchmark.spxReturnPct === null ? "text-ink-dim" : `num ${pctTone(benchmark.spxReturnPct)}`}>
            {benchmark.spxReturnPct === null
              ? `${NO_BENCHMARK}${benchmark.unavailableReason ? `: ${benchmark.unavailableReason}` : ""}`
              : formatSignedPct(benchmark.spxReturnPct)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between">
          <dt className="text-ink-dim">전액 현금</dt>
          <dd className={`num ${pctTone(benchmark.cashReturnPct)}`}>{formatSignedPct(benchmark.cashReturnPct)}</dd>
        </div>
      </dl>

      {scorecard.contributions.length > 0 && (
        <>
          <h4 className="mt-5 mb-2 text-xs font-semibold text-ink-faint">종목별 기여도</h4>
          <ul className="flex flex-col gap-1">
            {scorecard.contributions.map((row) => (
              <li key={row.company.id} className="flex items-baseline gap-3 text-sm">
                <span className="text-ink">{row.company.name}</span>
                <span className={`num ml-auto ${pctTone(row.pctPoints)}`}>
                  {formatSignedPct(row.pctPoints)}p
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-faint">기여도 합과 총 손익은 매매 비용만큼 다릅니다</p>
        </>
      )}
    </SectionCard>
  );
}
