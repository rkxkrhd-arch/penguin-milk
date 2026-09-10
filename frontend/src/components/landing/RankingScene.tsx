"use client";

import { Surface } from "@/components/ui/Surface";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { pctTone } from "@/lib/tone";
import { CardHead } from "./CardHead";
import { RANKING_SECTION } from "./copy";
import { DEMO_RANKING } from "./demoScenario";
import { SectionHead } from "./LandingSection";
import { StickySection } from "./StickySection";
import { revealState, useReveal } from "./useReveal";
import { revealStagger } from "./useSequence";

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
 * <p><b>나가는 길은 여기에 없다</b>(2026-09-09 오너 요청). 마무리 문구와 버튼 두 개가 이 칸의
 * 왼쪽에 함께 서 있었는데, 표를 읽는 내내 버튼이 시야 안에 있으면 <b>이 칸이 읽으라는 것인지
 * 누르라는 것인지가 흐려진다.</b> 다음 칸(`EntryScene`)이 그 몫을 통째로 가져갔다.
 *
 * <p><b>세 줄은 차례로 나타난다</b> — 차례는 CSS가 만든다(`revealStagger`). 2026-09-10까지는
 * `useSequence`로 타이머를 돌려 줄마다 `data-reveal`을 따로 바꿨는데, 여기서 단계를 따라
 * 바뀌는 것은 보이는지 여부뿐이라 리렌더 세 번이 하는 일이 전환 지연 하나와 같았다.
 *
 * <p>⚠️ <b>그 줄들은 밝아지기만 하고 움직이지는 않는다</b>(2026-09-11 · `landing.css`의 `tr`
 * 규칙). 표가 넘침 상자 안에 있어 행을 옮기면 스크롤 막대가 생겼다 사라지고 카드 높이가 함께
 * 뛴다. 규칙이 CSS에 있는 이유는 이 함정이 <b>표의 행이라는 사실</b>에서 오기 때문이다.
 *
 * <p><b>`예시` 배지를 떼었다</b>(2026-09-11 오너 요청 ㉗). ⚠️ <b>`FR-009`가 이 카드에 그 표시를
 * 요구하던 자리다</b> — 닉네임과 수익률이 지어낸 값인데 그것을 알리는 표시가 이 칸에서
 * 없어졌다. 오너가 뗄 것을 지시했고, 판단 칸의 배지 둘은 그대로이므로 랜딩에서 <b>예시라는 말이
 * 사라진 것은 아니다.</b> 되살릴 때는 `CardHead`의 `demo`를 다시 켜면 된다.
 */
export function RankingScene() {
  const { ref, shown } = useReveal<HTMLDivElement>({ threshold: 0.2 });

  return (
    <StickySection
      id="landing-ranking"
      head={
        <SectionHead
          id="landing-ranking"
          title={RANKING_SECTION.title}
          lead={RANKING_SECTION.lead}
        />
      }
    >
      {/* 관찰 대상은 평범한 `div`다 — `Surface`는 `ref`를 전달하는 계약을 갖고 있지 않다. */}
      <div ref={ref}>
        <Surface radius="lg" pad="lg" className="flex flex-col gap-3">
          <CardHead>{RANKING_SECTION.tableHeading}</CardHead>

          {/*
            진짜 표를 쓴다 — 행과 열이 있는 데이터이므로 `div`로 흉내내면 스크린리더가 열 제목을
            읽지 못한다. 좁은 폭에서는 표가 자기 상자 안에서 가로로 스크롤한다(`AGENTS.md §7` —
            넘치는 것은 상자 안에서 넘친다).
          */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[26rem] text-base">
              <thead>
                <tr className="text-sm text-ink-faint">
                  {/*
                    ⚠️ **첫 열과 끝 열은 안쪽으로 들여쓴다**(2026-09-11 오너 요청 ㉗). 내 줄은
                    배경으로 알리는데(`bg-neon-blue/10`) 그 배경이 표의 좌우 끝까지 차므로,
                    여백이 없으면 **순위와 확인율이 그 배경의 가장자리에 붙는다.** 값은 세로로
                    이미 `py-3`(12px)을 갖고 있어 가로도 같은 값으로 맞춘다.
                  */}
                  <th scope="col" className="py-1 pl-3 text-left font-normal">
                    {RANKING_SECTION.columns.rank}
                  </th>
                  <th scope="col" className="py-1 text-left font-normal">
                    {RANKING_SECTION.columns.nickname}
                  </th>
                  <th scope="col" className="py-1 text-right font-normal">
                    {RANKING_SECTION.columns.asset}
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-normal">
                    {RANKING_SECTION.columns.sawRate}
                  </th>
                </tr>
              </thead>
              <tbody>
                {DEMO_RANKING.map((row, index) => (
                  <tr
                    key={row.rank}
                    data-reveal={revealState(shown)}
                    className={
                      `border-t border-glass-border ${revealStagger(index)}` +
                      // 내 줄은 배경으로 알린다(`screens.md §5 S8`).
                      (row.me === true ? " bg-neon-blue/10" : "")
                    }
                  >
                    <td className="num py-3 pl-3 text-ink-dim">{row.rank}</td>
                    <td className="py-3 text-ink">{row.nickname}</td>
                    <td className="num py-3 text-right text-ink">
                      <span className="block font-bold">{formatKrw(row.assetKrw)}</span>
                      <span className={`block text-sm ${pctTone(row.returnPct)}`}>
                        {formatSignedPct(row.returnPct)}
                      </span>
                    </td>
                    {/* 확인율은 방향이 없는 값이라 의미색을 쓰지 않는다(`lib/tone`). */}
                    <td className="num py-3 pr-3 text-right text-ink-dim">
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
