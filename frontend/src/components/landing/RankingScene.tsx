"use client";

import { Badge } from "@/components/ui/Badge";
import { Surface } from "@/components/ui/Surface";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { pctTone } from "@/lib/tone";
import { DEMO_BADGE, RANKING_SECTION } from "./copy";
import { DEMO_RANKING } from "./demoScenario";
import { LandingCta } from "./LandingCta";
import { SectionHead, StickySection } from "./StickySection";
import { useReveal } from "./useReveal";
import { useSequence } from "./useSequence";

/**
 * 다섯 번째 절 — 판단 과정으로 줄을 세운다 (010 US4 · FR-009·011).
 *
 * <p><b>랭킹 실제 값을 쓰지 않는다.</b> `components/news/RankingPreviewCard`는 로그인과 닉네임
 * 확정을 요구하고(`enabled`), `/api/ranking`은 비로그인에 401을 내어 `client.ts`가 로그인
 * 다이얼로그를 띄운다. 아무것도 누르지 않은 방문자에게 그것이 뜨면 001 FR-007 위반이다.
 * 그래서 이 절은 `예시`로 표시한 세 줄을 직접 그린다(FR-008·009).
 *
 * <p><b>1위의 확인율이 가장 낮은 것이 이 표의 요점이다.</b> 수익률만으로 줄을 세우면 몰아넣어
 * 이긴 사람이 위에 서는데(`spec/plan.md §8-2`), 확인율을 병기하면 그 사실이 같은 줄에서 보인다.
 *
 * <p><b>마지막 절이라 여기서 나가는 길을 준다.</b> 상단 바에도 같은 목적지가 있지만, 끝까지
 * 읽은 사람이 위로 다시 올라가야 하면 그 자리에서 멈춘다.
 */
export function RankingScene() {
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.2 });
  const step = useSequence(DEMO_RANKING.length, shown);

  return (
    <StickySection
      id="landing-ranking"
      head={
        <>
          <SectionHead
            id="landing-ranking"
            title={RANKING_SECTION.title}
            lead={RANKING_SECTION.lead}
          />
          <p className="text-base text-ink-dim">{RANKING_SECTION.closing}</p>
          <LandingCta />
        </>
      }
    >
      {/* 관찰 대상은 평범한 `div`다 — `Surface`는 `ref`를 전달하는 계약을 갖고 있지 않다. */}
      <div ref={ref}>
        <Surface radius="lg" pad="lg" className="flex flex-col gap-3">
        <header className="flex items-baseline gap-2">
          <h3 className="text-base font-bold text-ink">랭킹</h3>
          <Badge tone="outline" size="sm">
            {DEMO_BADGE}
          </Badge>
        </header>

        {/*
          진짜 표를 쓴다 — 행과 열이 있는 데이터이므로 `div`로 흉내내면 스크린리더가 열 제목을
          읽지 못한다. 좁은 폭에서는 표가 자기 상자 안에서 가로로 스크롤한다(`AGENTS.md §7` —
          넘치는 것은 상자 안에서 넘친다).
        */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] text-base">
            <thead>
              <tr className="text-sm text-ink-faint">
                <th scope="col" className="py-1 text-left font-normal">
                  {RANKING_SECTION.columns.rank}
                </th>
                <th scope="col" className="py-1 text-left font-normal">
                  {RANKING_SECTION.columns.nickname}
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  {RANKING_SECTION.columns.asset}
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  {RANKING_SECTION.columns.sawRate}
                </th>
              </tr>
            </thead>
            <tbody>
              {DEMO_RANKING.map((row, index) => (
                <tr
                  key={row.rank}
                  data-reveal={index < step ? "shown" : "pending"}
                  className={
                    "border-t border-glass-border " +
                    // 내 줄은 배경으로 알린다(`screens.md §5 S8`).
                    (row.me === true ? "bg-neon-blue/10" : "")
                  }
                >
                  <td className="num py-3 text-ink-dim">{row.rank}</td>
                  <td className="py-3 text-ink">{row.nickname}</td>
                  <td className="num py-3 text-right text-ink">
                    <span className="block font-bold">{formatKrw(row.assetKrw)}</span>
                    <span className={`block text-sm ${pctTone(row.returnPct)}`}>
                      {formatSignedPct(row.returnPct)}
                    </span>
                  </td>
                  {/* 확인율은 방향이 없는 값이라 의미색을 쓰지 않는다(`lib/tone`). */}
                  <td className="num py-3 text-right text-ink-dim">
                    {formatPct(row.sawRatePct, 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </Surface>
      </div>
    </StickySection>
  );
}
