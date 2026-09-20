/**
 * 009 FR-049 — 2차 화면(시나리오 선택·주차·채점)의 면책 문구. **문구는 상수다**(S85 · AGENTS.md §3).
 *
 * <p>`shell/RankingDisclaimer`의 `RANKING_DISCLAIMER`(*"모의 투자 성적이며 실제 수익과 무관합니다"*)와
 * 다른 문장이라 재사용하지 않는다 — 저쪽은 순위표 옆에서 수익률을 실력으로 읽지 않게 하는 말이고,
 * 이쪽은 스펙이 글자 그대로 정한 학습·훈련 목적 고지다. 같은 문장이었다면 그 상수를 썼다.
 */
export const REPLAY_DISCLAIMER =
  "본 서비스는 투자 조언이 아닌 데이터 기반 뉴스·재무 학습 및 모의 투자 훈련 목적입니다. 실제 투자와는 무관합니다.";

export function ReplayDisclaimer() {
  return <p className="text-xs text-ink-faint">{REPLAY_DISCLAIMER}</p>;
}
