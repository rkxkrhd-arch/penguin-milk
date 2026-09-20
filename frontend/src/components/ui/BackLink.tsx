"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

/**
 * 화면 첫 줄의 **나가는 길** — `목록으로`(S5) · `랭킹으로`(S9) · `뒤로`(S10).
 *
 * <p><b>화살표는 lucide다</b>(`AGENTS.md §6`). 글자 `←`로 쓰면 스크린리더가 링크 이름을
 * `leftwards arrow 랭킹으로`로 읽는다 — 아이콘은 `aria-hidden`이고 이름은 글자가 준다.
 *
 * <p><b>`self-start`가 있는 이유</b>: 이 링크는 `flex flex-col` 화면의 첫 자식이라 기본
 * 정렬(stretch)이면 상자가 화면 폭을 통째로 먹는다. 글자 옆 빈 자리가 전부 링크가 되어
 * 텍스트를 끌어 선택하려던 사람이 페이지를 옮기게 된다.
 *
 * <h2>두 가지 나가는 길이 있다</h2>
 * <b>목적지가 정해진 화면은 그 이름을 쓴다</b>(`랭킹으로`·`목록으로`). 들어오는 문이 하나뿐이라
 * 어디로 나가는지 미리 말할 수 있고, 주소로 직접 들어온 사람도 같은 곳으로 나간다.
 *
 * <p><b>`history`를 켜면 온 길로 되돌아간다</b>(`뒤로`). 지갑처럼 <b>어느 화면에서나</b> 열리는
 * 자리가 이쪽이다 — 계정 메뉴는 랭킹에서도 종목 상세에서도 열리는데, 거기서 `뉴스로` 한 곳으로
 * 보내면 보던 것을 잃는다.
 *
 * <p><b>그래도 `href`는 반드시 받는다.</b> `router.back()`만 부르면 주소로 직접 열었거나 새 탭으로
 * 연 사람에게는 돌아갈 자리가 없어 <b>눌러도 아무 일이 없는 버튼</b>이 된다(S9가 이 함정을
 * 주석으로 적어 두었다). 그래서 마크업은 언제나 진짜 링크이고, 돌아갈 자리가 있을 때만 그 기본
 * 동작을 가로챈다. 새 탭으로 열기(⌘·Ctrl·가운데 클릭)도 그대로 산다 — `href`가 그 자리에 있다.
 */
export function BackLink({
  href,
  history = false,
  children,
}: {
  /** 돌아갈 자리가 없을 때 갈 곳. `history`가 꺼져 있으면 언제나 이곳으로 간다. */
  href: string;
  /** 켜면 브라우저 히스토리를 우선한다 — 온 길이 있으면 그리로, 없으면 `href`로. */
  history?: boolean;
  children: ReactNode;
}) {
  const goBack = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!history) return;
    // 새 탭·새 창·다운로드로 여는 조작은 건드리지 않는다 — 사용자가 링크로 쓰겠다고 말한 것이다.
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // 이 탭에 앞 기록이 없다(주소로 직접 열었거나 새 탭이다) — `href`가 그대로 받는다.
    if (window.history.length <= 1) return;

    event.preventDefault();
    /*
     * `useRouter().back()`이 아니라 `window.history.back()`이다. 둘은 같은 일을 하는데
     * (App Router는 `popstate`를 듣는다) 훅 쪽은 **앱 라우터 컨텍스트를 요구한다** — 이 링크를
     * 쓰는 화면마다 테스트가 `next/navigation`을 모킹해야 하고, 안 하면 렌더가 통째로 죽는다
     * (`invariant expected app router to be mounted`). 나가는 길 하나 때문에 치를 값이 아니다.
     */
    window.history.back();
  };

  return (
    <Link
      href={href}
      onClick={goBack}
      className="inline-flex w-fit items-center gap-1.5 self-start text-sm text-ink-dim
                 transition-colors hover:text-ink"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}
