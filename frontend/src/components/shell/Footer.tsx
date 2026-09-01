/**
 * FR-013 — 면책 문구는 모든 화면에 고정으로 뜬다. 문구를 줄이거나 화면별로 바꾸지 않는다.
 */
export const DISCLAIMER =
  "※ 본 서비스는 투자 조언이 아닌 데이터 기반 뉴스·재무 학습 및 모의 투자 훈련 목적입니다. 실제 투자와는 무관합니다.";

export function Footer() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-5">
      <p className="text-center text-xs leading-relaxed text-ink-faint">{DISCLAIMER}</p>
    </div>
  );
}
