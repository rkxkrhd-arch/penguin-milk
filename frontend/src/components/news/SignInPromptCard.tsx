"use client";

import { GoogleLoginButton } from "@/components/shell/GoogleLoginButton";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

/**
 * 비로그인 방문자용 안내 카드 (005 FR-026 · US4).
 *
 * <p><b>이 카드는 열의 폭을 지키려고 있다.</b> 005 FR-026은 데이터가 없으면 카드째 숨기라고
 * 하지만, 우측 열이 통째로 사라지면 지구본이 좌측으로 치우쳐 진입 화면의 균형이 무너진다.
 * 005 FR-026가 그 예외를 정의한다.
 *
 * <p><b>문구는 지어내지 않는다.</b> `screens.md S11`의 로그인 카드 문구를 그대로 쓴다 —
 * 화면마다 다른 말이 나오면 같은 안내가 다른 안내로 읽힌다.
 *
 * <p><b>2026-09-08에 두 문장이 갈렸다.</b> 랭킹 순위표가 비로그인에게 열리면서(004 FR-005 개정 ·
 * AU-06) 종전 문구인 *"로그인하면 모의투자와 랭킹을 이용할 수 있어요. 뉴스는 로그인 없이도 볼 수
 * 있어요"*가 반만 맞게 됐다 — 랭킹은 이제 <b>보는 것</b>과 <b>참여하는 것</b>이 다르고, 로그인이
 * 가르는 쪽은 뒤다. 그래서 첫 문장은 참여를, 둘째 문장은 열람을 말한다.
 *
 * <p>세로로 쌓일 때 이 카드는 지표 카드 <b>뒤</b>에 온다(005 FR-030). 아무것도 누르지 않은
 * 방문자에게 첫 화면에서 로그인을 요구하지 않는다 — 001 FR-007이 "필요할 때"라고 한다.
 * 순서는 {@link PersonalColumn}이 정한다.
 */
/**
 * 카드가 하는 말 (`screens.md S11`).
 *
 * 상수인 이유는 `AGENTS.md §3`이다 — 테스트가 문구를 다시 타이핑하면 문구를 고칠 때 테스트만
 * 옛말을 붙들고 통과한다. 2026-09-08에 이 문장이 갈리면서 실제로 두 곳이 어긋났다.
 */
export const SIGN_IN_PROMPT =
  "로그인하면 모의투자를 하고 랭킹에 오를 수 있어요. 뉴스와 랭킹은 로그인 없이도 볼 수 있어요.";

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
