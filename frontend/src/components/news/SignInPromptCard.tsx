"use client";

import { buttonClass } from "@/components/ui/Button";
import { useLoginHref } from "@/lib/loginHref";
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
 * <p>세로로 쌓일 때 이 카드는 지표 카드 <b>뒤</b>에 온다(005 FR-030). 아무것도 누르지 않은
 * 방문자에게 첫 화면에서 로그인을 요구하지 않는다 — 001 FR-007이 "필요할 때"라고 한다.
 * 순서는 {@link PersonalColumn}이 정한다.
 */
export function SignInPromptCard() {
  const loginHref = useLoginHref();

  return (
    <InsightCard>
      <InsightCardHeader title="모의 투자 시작하기" />

      <p className="px-1 text-xs leading-relaxed text-ink-dim">
        로그인하면 모의투자와 랭킹을 이용할 수 있어요. 뉴스는 로그인 없이도 볼 수 있어요.
      </p>

      {/* 구글로 나가는 하드 내비게이션이라 <a>다 — 그래서 Button이 아니라 buttonClass()다. */}
      <a href={loginHref} className={buttonClass({ size: "sm", shape: "pill" })}>
        Google로 계속하기
      </a>
    </InsightCard>
  );
}
