"use client";

import { GoogleLoginButton } from "@/components/shell/GoogleLoginButton";
import { Surface } from "@/components/ui/Surface";

/**
 * 비로그인 방문자에게 없는 것을 그대로 적는다 — 내 행(FR-002)과 라이벌 탭(FR-012)이다.
 *
 * 문구를 상수로 두는 이유는 `AGENTS.md §3`이다. 지금은 한 곳에서 쓰지만 무엇이 보이고 무엇이
 * 안 보이는지를 정하는 것은 이 화면이라, 규칙을 고치는 사람이 문구를 같은 자리에서 본다.
 */
export const RANKING_SIGN_IN_NOTE =
  "로그인하면 내 순위가 이 표에 함께 오르고, 라이벌만 모아 겨룰 수 있어요";

/**
 * 순위표 위 로그인 안내 (004 FR-005 · 001 FR-007).
 *
 * <p><b>왜 있는가.</b> 순위표를 비로그인에게 열어 준 결과 그 화면에는 내 행도, `라이벌` 탭도,
 * 유저 검색창도 없다. 아무 말 없이 없으면 <b>기능이 고장 난 것</b>으로 읽힌다 — 무엇이 빠졌고
 * 어떻게 채우는지를 한 줄로 말해 두는 자리다.
 *
 * <p><b>다이얼로그가 아니다.</b> 001 FR-007은 로그인 다이얼로그를 <b>시도할 때</b> 띄우라고
 * 한다. 순위를 보러 온 사람은 아직 아무것도 누르지 않았으므로 화면을 덮지 않는다 —
 * 표 위에 한 줄로 앉고, 움직이는 것은 버튼을 누를 때뿐이다.
 *
 * <p>순위표 <b>위</b>에 두는 것은, 표를 다 읽고 내려온 사람이 아니라 자기 순위를 찾다가 못
 * 찾은 사람에게 하는 말이기 때문이다. 면책 문구는 그대로 표 아래에 남는다(001 FR-014).
 */
export function RankingSignInNote() {
  return (
    <Surface radius="sm" className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-ink-dim">{RANKING_SIGN_IN_NOTE}</p>
      <GoogleLoginButton />
    </Surface>
  );
}
