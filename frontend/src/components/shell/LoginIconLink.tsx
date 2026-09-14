import { LogIn } from "lucide-react";
import { RAIL_ICON_SLOT, RAIL_ROW } from "@/lib/sidenav";

/** 사용자에게 보이는 문구는 상수다(`AGENTS.md §3`). 이름과 보이는 글자가 같은 말을 쓴다. */
const LABEL = "로그인";

/**
 * 로그인 진입 — 좌측 레일과 하단 탭 바가 **같은 것**을 쓴다(001 FR-012).
 *
 * <p>두 내비가 각자 조립하고 있었고 hover만 달랐다(레일에는 `hover:bg-neon-blue/90`, 탭 바에는
 * 없었다). 같은 버튼이 폭에 따라 다르게 반응할 이유가 없다.
 *
 * <p><b>`<a>`다.</b> 구글 인가로 나가는 하드 내비게이션이라 클라이언트 라우팅이 아니다.
 *
 * <p><b>`expanded`는 모양만 가른다</b>(`AGENTS.md §10` — `ui`·`shell`이 받는 props는
 * variant·size·shape다). 펼쳐진 레일에서만 켜지고, 탭 바는 그대로 동그란 아이콘이다.
 * 문구는 이쪽이 계속 갖는다 — 밖에서 넘기게 하면 자리마다 다른 말이 설 수 있다.
 *
 * <p>⚠️ <b>펼쳐도 동그라미는 그대로다.</b> 옆에 이름이 붙을 뿐이고 크기도 자리도 바뀌지 않는다 —
 * 폭을 채우는 알약으로 만들었더니 접는 순간 동그라미로 튀었다(2026-09-14). 그 자리를 잡는
 * 기하(`RAIL_ROW`·`RAIL_ICON_SLOT`)는 레일 폭과 같은 파일에 있다.
 *
 * <p><b>아이콘만일 때는 `aria-label`이 필수고 아이콘 자체는 `aria-hidden`이다</b>
 * (`AGENTS.md §6`). 펼친 모습에서는 글자가 보이므로 `aria-label`을 빼야 한다 — 두면 보이는
 * 값을 접근 가능한 이름이 통째로 덮는다.
 */
export function LoginIconLink({ href, expanded = false }: { href: string; expanded?: boolean }) {
  if (expanded) {
    return (
      <a href={href} className={RAIL_ROW + " text-sm text-ink-dim hover:text-ink"}>
        <span className={RAIL_ICON_SLOT}>
          <span
            className="flex size-9 items-center justify-center rounded-full bg-neon-blue
                       text-on-accent transition-colors hover:bg-neon-blue/90"
          >
            <LogIn aria-hidden className="size-[18px]" />
          </span>
        </span>
        <span className="truncate pr-3">{LABEL}</span>
      </a>
    );
  }

  return (
    <a
      href={href}
      aria-label={LABEL}
      className="flex size-9 items-center justify-center rounded-full bg-neon-blue text-on-accent
                 transition-colors hover:bg-neon-blue/90"
    >
      <LogIn aria-hidden className="size-[18px]" />
    </a>
  );
}
