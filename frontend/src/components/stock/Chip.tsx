"use client";

/**
 * 토글 칩 — 002의 탭 네 묶음이 공유한다 (기간 · 업종 · 시장 · 정렬).
 *
 * ### 왜 하나로 모았나 (코드리뷰 2026-09-02)
 *
 * `RangeTabs`(T024)와 `ScreenerTabs`(T044)가 **같은 버튼을 두 벌** 갖고 있었다 — 같은
 * `rounded-full px-3 py-1`, 같은 `bg-neon-blue text-white`, 같은 `aria-pressed`, 그리고
 * *"검정은 2.33:1로 AA 미달"*이라는 §2-9 근거까지 각자 주석에 복사돼 있었다. 차이는
 * `text-xs`/`text-sm` 하나뿐이었다.
 *
 * AGENTS.md §10이 *"만들기 전에 `components/shell/`을 먼저 본다. 비슷한 걸 새로 만들지
 * 않는다"*를 요구한다. 대비 토큰을 한쪽만 고치면 다른 쪽이 낡고, **둘이 같아야 하는 이유가
 * 주석에만 남는다.**
 *
 * `components/shell/`이 아니라 여기 둔 이유: 지금 소비처가 002 넷뿐이다. 004 랭킹 탭이
 * 쓰기 시작하면 그때 승격한다(§10 — *"한 화면에서만 쓰는 것은 그 화면 옆에 둔다"*).
 *
 * ### `aria-pressed`를 쓰는 이유
 *
 * 내비게이션이 아니라 **같은 화면을 다시 그리는 토글**이다. `aria-current="page"`는 현재
 * 페이지를 가리키는 말이라 거짓이 되고, `role="tab"`은 `tabpanel`·`aria-controls` 짝을
 * 요구하는데 차트도 카드 그리드도 별도 패널이 아니다.
 *
 * ### 활성 배경 위에는 **흰 글자**다
 *
 * `neon-blue`(#1462cf) 위 검정은 **2.33:1로 AA 미달**이고 흰색이 9.03:1이다(§2-9).
 * 이 조합을 바꾸려면 그 표를 먼저 본다.
 */
export function Chip({
  active,
  onClick,
  size = "sm",
  children,
}: {
  active: boolean;
  onClick: () => void;
  /** `xs` = 기간 탭(차트 안, 작게) · `sm` = 스크리너 탭. */
  size?: "xs" | "sm";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-3 py-1 transition-colors ${
        size === "xs" ? "num text-xs" : "text-sm"
      } ${active ? "bg-neon-blue text-white" : "text-ink-dim hover:bg-void-2 hover:text-ink"}`}
    >
      {children}
    </button>
  );
}
