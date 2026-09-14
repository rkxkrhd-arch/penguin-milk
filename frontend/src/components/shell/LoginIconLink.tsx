import { LogIn } from "lucide-react";

/**
 * 아이콘만 있는 로그인 진입 — 좌측 레일과 하단 탭 바가 **같은 것**을 쓴다(001 FR-012).
 *
 * <p>두 내비가 각자 조립하고 있었고 hover만 달랐다(레일에는 `hover:bg-neon-blue/90`, 탭 바에는
 * 없었다). 같은 버튼이 폭에 따라 다르게 반응할 이유가 없다.
 *
 * <p><b>`<a>`다.</b> 구글 인가로 나가는 하드 내비게이션이라 클라이언트 라우팅이 아니다.
 *
 * <p><b>아이콘만 있으므로 `aria-label`이 필수고 아이콘 자체는 `aria-hidden`이다</b>
 * (`AGENTS.md §6`). 여기서는 링크에 보이는 텍스트가 아예 없으므로 `aria-label`이 값을 덮는
 * 문제가 생기지 않는다.
 */
export function LoginIconLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      aria-label="로그인"
      className="flex size-9 items-center justify-center rounded-full bg-neon-blue text-on-accent
                 transition-colors hover:brightness-95"
    >
      <LogIn aria-hidden className="size-[18px]" />
    </a>
  );
}
