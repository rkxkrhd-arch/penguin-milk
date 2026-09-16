/**
 * 세션 진행 중 화면 가장자리 글로우 (009 FR-026 · S44).
 *
 * <p>실시간 화면과 헷갈리면 사용자가 실제 자산을 움직였다고 오해한다 — 그래서 세션 안에서는
 * 뷰포트 테두리에 강조색 띠가 서 있다. <b>`/replay/[sessionId]` 페이지만 이것을 마운트한다</b>.
 * 세션은 "들어갔다 나오는 기능"이라(FR-018·FR-025) 그 주소를 벗어나면 흔적이 남지 않아야 하고,
 * 전역 셸에 두고 상태로 켜고 끄면 끄는 조건을 하나 빠뜨릴 때마다 다른 화면에 띠가 남는다.
 *
 * <p>색은 `neon-blue`(활성·강조) 하나다 — 새 색을 만들지 않는다(AGENTS.md §1). 호재·악재 색을
 * 쓰지 않는 것은 이 띠가 손익이 아니기 때문이다.
 *
 * <p>층은 `z-30`(헤더·푸터 층, `screens.md §3`)이다. `main`이 `z-20` 쌓임 문맥을 만들므로 실제로는
 * 콘텍츠 위·다이얼로그(z-40 포털) 아래에 선다 — 체결 확인 창을 띠가 덮으면 안 되니 그 자리가 맞다.
 * `z-50`은 전체화면 가림막 하나의 것이라 쓰지 않는다(AGENTS.md §7).
 *
 * <p>`pointer-events-none` — 화면을 덮는 상자가 클릭을 가져가면 아래 버튼이 전부 죽는다.
 * 보이는 것은 띠지만 스크린리더에는 `sr-only` 한 줄로 같은 사실을 알린다(S86).
 */
// 표기는 용어집(§8 · 2026-09-16)대로 `과거 모의투자`다 — `실시간 모의투자`와 짝을 맞춘다.
export const SESSION_GLOW_LABEL = "과거 모의투자 세션 진행 중";

export function SessionGlow() {
  return (
    <div role="status" className="pointer-events-none fixed inset-0 z-30" data-session-glow>
      <span className="sr-only">{SESSION_GLOW_LABEL}</span>
      {/* 안쪽으로 번지는 빛 + 얇은 테두리. 둘 다 같은 토큰이라 색 축이 늘지 않는다. */}
      <div
        aria-hidden
        className="absolute inset-0 shadow-[inset_0_0_72px_0_var(--color-neon-blue)] opacity-35"
      />
      <div aria-hidden className="absolute inset-0 ring-2 ring-inset ring-neon-blue/60" />
    </div>
  );
}
