"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { loginHref } from "@/lib/loginHref";
import { HERO } from "./copy";

/**
 * 랜딩의 CTA 두 개 (010 FR-011).
 *
 * <p><b>버튼처럼 보이는 링크는 `buttonClass()`를 쓴다</b>(`AGENTS.md` 인벤토리). `<button>`으로
 * 감싸면 새 탭 열기와 주소 복사가 사라진다 — 로그인은 외부 흐름으로 나가는 링크이므로 특히
 * 그렇다.
 *
 * <p><b>주소는 `lib/loginHref`가 만든다</b>(001 FR-007). 랜딩이 직접
 * `/oauth2/authorization/google`을 적으면 `returnTo`를 빠뜨리게 된다.
 *
 * <p><b>다만 `useLoginHref()`를 쓰지 않는다.</b> 그 훅은 <b>지금 경로</b>를 실어 보내는데,
 * 랜딩에서 그러면 로그인을 마친 사람이 소개 화면으로 되돌아온다. 앱에 들어오려고 누른
 * 버튼이므로 도착지를 `/news`로 못박는다(010 FR-011·013).
 *
 * <p><b>크기는 `xl`이다</b>(FR-018 · 2026-09-09 오너 결정). 예전에는 `lg`에 글자 크기만
 * `text-base sm:text-lg`로 덮어써 두었는데, 그러면 <b>글자만 커지고 여백은 그대로</b>여서
 * 글자가 테두리에 닿아 보였다. 크기 한 단계를 `Button`에 두고 두 버튼이 그것을 부른다 —
 * 랜딩에서만 쓰는 값이라도 <b>버튼의 치수는 버튼이 갖는다</b>(`AGENTS.md §10`).
 *
 * <p><b>1차와 보조는 채움으로 가른다.</b> 둘을 같은 무게로 두면 <b>처음 온 사람이 무엇을
 * 눌러야 하는지 고민한다.</b> 이 화면에서 눌러야 하는 것은 지구본을 여는 쪽이고, 로그인은
 * 그것을 본 다음의 선택이다.
 *
 * <p><b>보조의 글자는 변형이 정한 2급을 그대로 쓴다.</b> 표면이 없는 자리라 한때 1급으로
 * 올릴까 계산했는데, <b>이 두 자리에서는 지구본이 버튼 뒤에 오지 않는다</b> — 히어로에서는
 * 지구본이 아래로 잠기고(`HeroGlobeSink`) 마지막 칸에서는 16%로 흐려진 배경이다. 밤 위
 * `night-ink-dim`은 그 배경에서도 안전한 대비를 낸다(`outline-night` 변형이 갖는 값).
 *
 * <p>⚠️ <b>올리려 했다면 클래스를 덧붙이는 방법으로는 안 된다.</b> `text-night-ink`와
 * `text-night-ink-dim`은 특이도가 같고, 생성된 CSS에서 <b>먼저 선언된 쪽이 이긴다</b>(토큰
 * 선언 순서를 따른다). 덧붙인 쪽이 조용히 무시되므로 <b>지워도 화면이 그대로다</b> — 실제
 * CSS를 확인하고 되돌린 자리다. 필요해지면 `Button`에 색을 정하는 인자를 두어야 한다.
 */
export function LandingCta({
  className = "",
  tone = "night",
}: {
  className?: string;
  /**
   * 어떤 표면 위에 앉는가 (2026-09-09 오너 요청 · 2026-09-10 요청 ㉓로 사실상 `night` 하나다).
   *
   * <p>**두 칸(히어로·마지막 칸) 모두 밤이다.** 2026-09-10 요청 ㉓ 전에는 마지막 칸이
   * `void`(대낮)라 이 값이 둘로 갈렸는데, 지금은 하늘이 문서 끝까지 검정이라 두 칸 다
   * `"night"`를 넘긴다. <b>`"day"`를 남겨 둔 것은 다음에 밝은 표면 위에서 이 컴포넌트를
   * 다시 쓸 일이 생길 수 있어서다</b> — 지금은 쓰는 자리가 없다. **부르는 쪽이 자기 표면을
   * 안다**는 원칙은 그대로다(`ShellFrame`이 내비를 끄는 판단과 같다).
   */
  tone?: "day" | "night";
}) {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      {/*
        ⚠️ **보조가 먼저다**(2026-09-09 오너 요청 ⑱). 읽는 순서로는 로그인이 앞에 오고 지구본이
        뒤에 온다 — DOM 순서를 바꿨으므로 **탭 순서도 함께 바뀐다.**

        그래서 **1급을 가리키는 일이 채움 하나에 온전히 걸린다.** 종전에는 자리(앞)와 채움이
        같은 방향을 가리켰는데 이제 자리는 반대를 가리킨다. 채움을 옅게 만드는 변경은 이
        화면에서 **무엇을 눌러야 하는지를 지우는 것**이 된다.
      */}
      <a
        href={loginHref("/news", "")}
        className={buttonClass({
          variant: tone === "night" ? "outline-night" : "outline",
          size: "xl",
          shape: "pill",
        })}
      >
        {HERO.secondaryCta}
      </a>
      {/*
        1차는 **펭귄 부리색**이다(2026-09-09 오너 요청 ⑱). 채움이라 두 자리에서 그대로인 것은
        `neon-blue` 때와 같지만, **경계를 만드는 것이 면이 아니라 테두리다** — 밝은 채움이라
        면 대비로는 밤 위에서도 `void` 위에서도 통과하지 못하고, `beak-edge` 테두리가
        `void` 위 4.63:1 · 밤 위 3.96:1로 그 몫을 한다(WCAG 1.4.11의 3:1). 두 값을 함께 재 둔
        이유는 `Button`의 `beak` 주석에 있다 — 지금은 두 자리 다 밤이지만 원래는 밤·`void` 둘을
        같이 지켜야 했다.
      */}
      <Link href="/news" className={buttonClass({ variant: "beak", size: "xl", shape: "pill" })}>
        {HERO.primaryCta}
        <ArrowRight aria-hidden className="size-5" />
      </Link>
    </div>
  );
}
