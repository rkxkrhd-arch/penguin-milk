"use client";

import { GoogleLoginButton } from "@/components/shell/GoogleLoginButton";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

/**
 * 비로그인 방문자용 안내 카드 (005 FR-026 · US4).
 *
 * <p><b>문구는 지어내지 않는다.</b> 출발점은 `screens.md S11`의 로그인 카드 문구이고, 그 뒤로
 * 두 번 고쳤다(아래 두 문단). 고친 자리마다 <b>무엇을 왜 바꿨는지</b>가 남아 있어야 다음 사람이
 * 되돌리지 않는다 — 화면마다 다른 말이 나오면 같은 안내가 다른 안내로 읽힌다.
 *
 * <p><b>2026-09-08에 두 문장이 갈렸다.</b> 랭킹 순위표가 비로그인에게 열리면서(004 FR-005 개정 ·
 * AU-06) 종전 문구인 *"로그인하면 모의투자와 랭킹을 이용할 수 있어요"*가 반만 맞게 됐다.
 * 랭킹은 이제 <b>보는 것</b>과 <b>참여하는 것</b>이 다르고, 로그인이 가르는 쪽은 뒤다.
 *
 * <p><b>2026-09-18에 뒷문장을 걷었다</b>(오너 요청). *"뉴스와 랭킹은 로그인 없이도 볼 수 있어요"*는
 * <b>지금 하고 있는 일을 설명하는 말</b>이었다 — 이 카드를 보고 있는 사람은 로그인하지 않은 채로
 * 이미 뉴스를 보는 중이다. 카드가 할 일은 로그인하면 <b>무엇이 더 생기는지</b>를 말하는 것이고,
 * 안 해도 되는 일을 함께 적으면 그 말이 흐려진다.
 *
 * <p>⚠️ <b>그 문장이 지키던 것은 사라지지 않았다.</b> 2026-09-08의 갈림은 남은 첫 문장이 그대로
 * 들고 있다 — *"랭킹에 오를 수 있어요"*는 <b>참여</b>를 말하지 <b>열람</b>을 막지 않는다. 그러니
 * 종전 문구로 되돌리는 변경은 이 카드를 다시 반만 맞게 만든다.
 *
 * <p><b>이 카드는 우측 열의 마지막이다</b>(2026-09-15 오너 요청). 그 위에는 랭킹 미리보기가
 * 선다 — 아무것도 누르지 않은 방문자에게 첫 화면에서 로그인부터 요구하지 않는다(001 FR-007).
 * 순서는 {@link PersonalColumn}이 정한다.
 */

/**
 * 카드가 하는 말 (`screens.md S11`).
 *
 * 상수인 이유는 `AGENTS.md §3`이다 — 테스트가 문구를 다시 타이핑하면 문구를 고칠 때 테스트만
 * 옛말을 붙들고 통과한다. 2026-09-08에 이 문장이 갈리면서 실제로 두 곳이 어긋났다.
 */
export const SIGN_IN_PROMPT = "로그인하면 모의투자를 하고 랭킹에 오를 수 있어요.";

export function SignInPromptCard() {
  return (
    <InsightCard>
      <InsightCardHeader title="모의 투자 시작하기" />

      <p className="px-1 text-xs leading-relaxed text-ink-dim">{SIGN_IN_PROMPT}</p>

      {/* 버튼과 그 문구의 주인은 `GoogleLoginButton` 하나다 — 랭킹 화면 안내도 같은 것을 쓴다. */}
      <GoogleLoginButton />
    </InsightCard>
  );
}
