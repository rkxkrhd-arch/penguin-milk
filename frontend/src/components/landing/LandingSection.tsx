import type { ReactNode, Ref } from "react";
import { LANDING_FRAME } from "./frame";

/**
 * 랜딩의 칸 하나 — **여섯 칸이 같은 껍데기를 쓴다** (010 FR-002a·015·017).
 *
 * <p>2026-09-10까지는 히어로·나라 칸·마지막 칸·`StickySection`이 각자 `<section>`을 조립했다.
 * `min-h-svh snap-start`와 `aria-labelledby`, 프레임(`LANDING_FRAME`), 지구본 스크림이 네 곳에
 * 손으로 적혀 있었고, 실제로 나라 칸만 `relative`가 빠져 있었다. 껍데기를 한 곳에 두면 칸을
 * 더할 때 그 넷을 다시 적지 않는다.
 *
 * <h2>무엇을 정하나</h2>
 * <ul>
 *   <li><b>세로 한 화면, 스냅 지점.</b> `min-h-svh snap-start`로 스크롤을 내리면 칸이 한 번에
 *       하나씩 넘어간다(FR-017). 스냅 선언 자체는 문서 루트에 있다(`LandingRoot` → `landing.css`).</li>
 *   <li><b>이름.</b> `aria-labelledby`가 `${id}-title`을 가리킨다 — 그 칸의 `h1`·`h2`가 그 id를
 *       가져야 한다(`SectionHead`가 그렇게 만든다).</li>
 *   <li><b>프레임.</b> 내용은 `LANDING_FRAME` 안에 선다(`frame.ts`). 폭과 중심을 여섯 칸이 함께 쓴다.</li>
 *   <li><b>스크림</b>(`scrim`). 지구본이 무대에 떠 있는 채로 그 위에 맨몸 글자(`night-ink`)를 얹는
 *       칸은 지구본만 옅게 가리는 층을 한 겹 둔다(2026-09-10 오너 요청). 하늘을 어둡게 해도
 *       지구본은 어두워지지 않으므로(`landing.css`의 `landing-sky`) 별도 층이어야 한다. 히어로와
 *       나라 칸은 지구본이 그 칸의 주어라 스크림을 두지 않는다.</li>
 * </ul>
 *
 * <h2>⚠️ 스크림이 있으면 프레임에 `relative`가 붙는다</h2>
 * <p>`position: absolute`인 요소는 같은 쌓임 문맥에서 **보통 흐름의 형제보다 나중에 그려진다**
 * (DOM 순서와 무관하다). 스크림이 먼저 와도 프레임이 `position` 없는 보통 흐름이면 스크림이
 * 글자 **앞**에 선다. 프레임도 포지션드가 되어야 둘이 같은 무리에 들어가고, 그때는 DOM
 * 순서(스크림이 먼저, 프레임이 나중)가 그려지는 순서를 정한다. 스크림이 없는 칸의 프레임에는
 * 붙이지 않는다 — `LandingPage.test`가 두 경우의 클래스를 정확히 단언한다.
 *
 * <p>`<section>`의 `relative`는 스크림(`inset-0`)이 **이 칸 하나의 높이에만** 덮이게 하는
 * 기준이다. `main`(z-20)에 기대면 여섯 칸 전체를 덮어 버린다.
 *
 * <h2>프레임 밖에 두는 것 — `backdrop`·`foot`</h2>
 * <p>히어로만 쓴다. 오로라(`HeroAurora`)는 칸 전체의 위쪽에 깔리는 배경이고 아래로 내리라는
 * 안내는 칸의 바닥에 붙는 `absolute`라, 둘 다 프레임 안에 두면 프레임이 포지션드가 되는 순간
 * 기준이 바뀐다. 프레임 앞(`backdrop`)과 뒤(`foot`)에 형제로 둔다. 테스트가 히어로의 프레임을
 * "글자를 담은 `section > div`"로 찾는 이유가 이 형제들이다.
 *
 * <p>서버 컴포넌트다. 훅이 없고 배치만 하므로 부르는 쪽이 클라이언트여도 이 껍데기는 서버에
 * 남는다(`AGENTS.md §8`). `ref`는 React 19의 보통 prop이다 — 나라 칸이 `useOnScreen`으로 이
 * `<section>`을 관찰한다.
 */
export function LandingSection({
  id,
  ref,
  scrim = false,
  padded = false,
  backdrop,
  foot,
  children,
}: {
  /** 인디케이터의 링크 목적지. `landingPages.ts`의 값과 같아야 한다. */
  id: string;
  ref?: Ref<HTMLElement>;
  /** 지구본과 콘텐츠 사이에 `landing-globe-scrim` 한 겹을 둔다. 3~6번 칸이 켠다. */
  scrim?: boolean;
  /**
   * 위아래 여백(`py-10`). 가운데 한 덩어리만 있는 칸(히어로·마지막)이 켠다 — 짧은 화면에서
   * 덩어리가 위아래 가장자리에 닿지 않게.
   */
  padded?: boolean;
  /** 프레임보다 먼저 그려지는 형제 — 칸 전체에 깔리는 배경 층. */
  backdrop?: ReactNode;
  /** 프레임 뒤에 그려지는 형제 — 칸에 `absolute`로 붙는 것. */
  foot?: ReactNode;
  /** 프레임 안에 서는 내용. */
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      ref={ref}
      aria-labelledby={`${id}-title`}
      className={`relative flex min-h-svh snap-start flex-col justify-center${padded ? " py-10" : ""}`}
    >
      {backdrop}
      {scrim && <div aria-hidden className="landing-globe-scrim pointer-events-none absolute inset-0" />}
      <div className={scrim ? `relative ${LANDING_FRAME}` : LANDING_FRAME}>{children}</div>
      {foot}
    </section>
  );
}

/**
 * 칸의 설명 한 문단 — 밤 위에 표면 없이 앉는 2급 글자다(`text-night-ink-dim`).
 *
 * <p>`SectionHead`의 아래 줄이고, 제목 없이 설명만 두는 칸이 이것만 따로 쓴다 — 나라 칸이
 * 그렇다(그 칸의 제목은 오른쪽의 나라 이름이다). 2026-09-10까지 같은 클래스 묶음이 세 파일에
 * 따로 적혀 있었다.
 *
 * <p>`whitespace-pre-line` — 문구에 `\n`이 있으면 그 자리에서 줄을 바꾼다. 줄바꿈이 없는
 * 문구에는 아무 영향이 없다.
 *
 * <h2>접히는 자리 — `break-keep`과 `text-balance` (2026-09-11 요청 ㉚)</h2>
 * <p><b>기본 줄바꿈은 한국어를 낱말 안에서 끊는다.</b> 마지막 칸의 설명을 새로 쓴 뒤
 * 400px에서 `… 진행해보세` / `요`로 접혔다(실측 — 한 글자가 다음 줄에 홀로 남았다). 그
 * 문구가 한 줄보다 딱 한 글자만큼 길었기 때문이다.
 *
 * <p><b>`break-keep`이 어절 단위로 끊게 하고</b>(`word-break: keep-all`) <b>`text-balance`가
 * 줄 길이를 고르게 나눈다.</b> 둘을 함께 걸면 그 문구가 400px에서
 * `오늘의 토픽과 다양한 주식` / `정보로 모의 투자를 진행해보세요`로 접힌다. `text-balance`는
 * `onboarding/nickname`의 두 문단이 같은 이유로 이미 쓰고 있다.
 *
 * <p>⚠️ <b>`keep-all`은 낱말 하나가 줄보다 길면 넘친다.</b> 지금 가장 긴 어절은 판단 칸의
 * `뉴스·차트·거래량·재무를`이고, <b>320 · 360 · 400 · 640 · 1024 · 1440px에서 가로 넘침이
 * 0이다</b>(실측). 설명을 새로 쓸 때 <b>공백 없이 이어지는 토막</b>을 길게 만들면 이 계산이
 * 깨지므로, 그때는 좁은 폭에서 다시 재야 한다.
 *
 * <p>⚠️ <b>`\n`이 있는 문구에도 안전하다.</b> 강제 줄바꿈이 문단을 토막으로 가르고 균형은
 * 토막마다 따로 계산되므로 정해 둔 자리는 그대로 지켜진다. <b>접히지 않는 폭에서는 아무 일도
 * 하지 않는다</b> — 640px 이상에서 여섯 칸의 줄바꿈이 그대로인 것을 실측했다.
 */
export function SectionLead({ children }: { children: string }) {
  return (
    <p className="whitespace-pre-line text-base leading-relaxed break-keep text-balance text-night-ink-dim sm:text-lg">
      {children}
    </p>
  );
}

/**
 * 칸의 제목과 설명 한 벌 — 여섯 칸이 같은 급을 쓴다.
 *
 * <p>칸마다 제목 크기가 다르면 어느 칸이 더 중요한지를 사용자가 계산하게 된다. 랜딩의 칸들은
 * 순서만 있고 위계는 없다.
 *
 * <p>⚠️ <b>크기가 `AGENTS.md §2`의 앱 화면 사다리보다 한 단계 위다.</b> 그 사다리(제목
 * `text-2xl`, 본문 `text-sm`)는 정보 밀도가 높은 화면을 위한 것이고, 랜딩은 한 칸에 한 가지만
 * 말하는 화면이라 같은 크기로 두면 뷰포트 안에서 글자가 작아 보인다. 랜딩용 단계는 그 문서에
 * 따로 적어 두었다(010 FR-018).
 *
 * <p>⚠️ <b>밤의 사다리를 쓴다</b>(`night-ink`·`night-ink-dim` · 2026-09-10 오너 요청 ㉑·㉓). 이것을
 * 쓰는 칸의 하늘이 검정 100%이고 이 글자는 <b>표면 없이</b> 그 위에 놓인다 — `ink`는 거기서
 * 1.1:1이다. 두 열짜리 세 칸(흐름·판단·랭킹)은 `StickySection`의 왼쪽에, 마지막 칸은 가운데
 * 덩어리 안에 이것을 둔다 — 배치 껍데기만 다르고 글자는 같은 것이다. 2026-09-10까지 마지막
 * 칸이 같은 클래스를 따로 적고 있었다.
 *
 * <p>`whitespace-pre-line` — 문구에 `\n`이 있으면 그 자리에서 줄을 바꾼다(처음에는 흐름 칸의
 * `lead`뿐이었는데, 2026-09-10에 랭킹 칸의 `title`도 정해진 자리에서 줄을 바꿔야 해서
 * 제목에도 붙였다). 줄바꿈이 없는 다른 칸에는 아무 영향이 없다.
 *
 * <h2>`titleLabel` — 제목이 완결된 문장이 아닌 칸 (2026-09-11 요청 ㉛)</h2>
 * <p>마지막 칸의 제목은 `이제는 직접 펭귄밀크에서`이고 <b>설명의 첫 낱말로 이어지는 토막</b>
 * 이다(오너 표기 · `copy.ts`의 `ENTRY_SECTION`). 눈으로 보는 사람에게는 두 줄이 한 문장으로
 * 읽히지만, <b>보조 기술로 제목만 훑는 사람은 그 토막까지만 듣는다.</b>
 *
 * <p>그래서 <b>보이는 문구를 합치지 않고 읽히는 이름만 따로 준다.</b> 이 값을 `<h2>`의
 * `aria-label`에 두면 <b>제목을 훑을 때도 칸을 훑을 때도 완결된 문장이 들린다</b> — 칸의 이름은
 * `aria-labelledby`로 이 제목을 가리키고(`LandingSection`), 그 계산은 가리킨 요소의 <b>접근
 * 가능한 이름</b>을 쓰므로 `aria-label`이 그대로 전달된다. 속성 하나로 둘이 함께 고쳐진다.
 *
 * <p>⚠️ <b>부르는 쪽이 제목과 설명을 이어 만든다</b>(`EntryScene`). 같은 문장을 `copy.ts`에
 * 한 번 더 적으면 <b>둘 중 하나만 고쳐지는 자리</b>가 생긴다 — 문구의 주인은 여전히 `title`과
 * `lead` 둘이고, 이 인자는 그것을 잇는 방법만 정한다.
 *
 * <p>⚠️ <b>보이는 글자를 줄이는 데 쓰지 않는다.</b> 접근 가능한 이름은 보이는 글자를 <b>담고
 * 있어야</b> 한다 — 이 값은 제목으로 시작하는 더 긴 문장이라 그 조건을 지킨다.
 */
export function SectionHead({
  id,
  title,
  lead,
  titleLabel,
}: {
  id: string;
  title: string;
  lead: string;
  /** 제목이 문장의 토막일 때 읽히는 완결된 이름. 마지막 칸만 쓴다(위 문단). */
  titleLabel?: string;
}) {
  return (
    <>
      <h2
        id={`${id}-title`}
        aria-label={titleLabel}
        className="whitespace-pre-line text-2xl font-bold leading-snug text-night-ink sm:text-3xl"
      >
        {title}
      </h2>
      <SectionLead>{lead}</SectionLead>
    </>
  );
}
