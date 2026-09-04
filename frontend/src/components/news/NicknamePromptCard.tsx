import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

/**
 * 닉네임 미확정 사용자용 안내 카드 (005 FR-026 · US4-5).
 *
 * <p><b>이 상태는 실제로 도달한다.</b> 구글 인증을 마치면 백엔드가 닉네임 화면으로 보내지만,
 * 그 화면에서 내비를 눌러 뉴스로 나올 수 있다. `/api/auth/me`는 그 사용자에게 200과
 * `nicknameConfirmed: false`를 주므로 리다이렉트가 걸리지 않는다.
 *
 * <p><b>이 사용자에게는 지갑이 아직 없다</b>(001 FR-024) — 지갑은 닉네임을 확정하는 순간
 * 생긴다. 그래서 {@link PersonalColumn}이 지갑을 부르지 않고 이 카드만 그린다. 부르면 403
 * `NICKNAME_REQUIRED`가 나고 `client.ts`가 닉네임 화면으로 하드 내비게이션한다.
 */
export function NicknamePromptCard() {
  return (
    <InsightCard>
      <InsightCardHeader title="닉네임 정하기" />

      <p className="px-1 text-xs leading-relaxed text-ink-dim">
        닉네임을 정하면 지갑이 만들어지고 모의투자를 시작할 수 있어요.
      </p>

      <Link href="/onboarding/nickname" className={buttonClass({ size: "sm", shape: "pill" })}>
        닉네임 정하러 가기
      </Link>
    </InsightCard>
  );
}
