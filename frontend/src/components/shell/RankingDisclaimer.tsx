/** FR-014 — 랭킹 화면(004)이 순위표 옆에 삽입한다. 수익률을 실력으로 읽지 않게 하는 문구. */
export const RANKING_DISCLAIMER = "모의 투자 성적이며 실제 수익과 무관합니다";

export function RankingDisclaimer() {
  return <p className="text-xs text-ink-faint">{RANKING_DISCLAIMER}</p>;
}
