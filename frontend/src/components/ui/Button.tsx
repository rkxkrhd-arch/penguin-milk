import type { ReactNode } from "react";

/**
 * 버튼 — 1차(`primary`·`beak`) · 위험(`danger`) ·
 * 보조(`outline`·`outlineStrong`·`outline-night`) · 제공자(`google`).
 *
 * <p>보조가 둘인 것은 <b>글자색이 자리에 매여 있기 때문이다</b> — 표면 위에서는 2급,
 * 표면 없이 지구본 위에 설 때는 1급이다. 근거는 `VARIANT`의 `outlineStrong`에 있다.
 *
 * <p>`ghost`는 두지 않는다. 2026-09-04 정리에서 <b>쓰는 자리가 없어</b> 뺐다 —
 * `AGENTS.md §10` ①이 "지금 화면에 있는 값에만 이름을 붙인다"고 정해 둔 그 경우다.
 *
 * <p>`bg-neon-blue` 1차 버튼이 열여섯 곳에서 각자 조립되고 있었다. 모양이 갈린 자리:
 *
 * <ul>
 *   <li><b>다이얼로그 취소 버튼의 테두리가 두 종류였다</b> — `WithdrawDialog`는
 *       `border-line-faint`, `TradeConfirmDialog`는 `border-glass-border`. `screens.md §2-1`이
 *       `line-faint`를 <b>"비텍스트 전용 — 차트 보조선·평시 거래량 바·구분선"</b>으로,
 *       `glass-border`를 <b>"패널 테두리"</b>로 정의한다. 버튼은 눌리는 표면이므로
 *       <b>`glass-border`</b>가 맞다. `outline`은 그쪽으로 모았다.</li>
 *   <li>반경이 `rounded-xl`과 `rounded-full`로 갈렸다 — `shape`로 둘 다 남긴다.
 *       다이얼로그·주문은 `rounded`, 카드 안 행동 유도와 `더 보기`는 `pill`이다.</li>
 * </ul>
 *
 * <p><b>활성/1차 배경 위에는 `on-accent`(= `void`) 글자다</b> (S15P21E103-224, 2026-09-11).
 * 다크가 기본이 되면서 채움색이 밝은 값(`neon-blue #38bdf8`)으로 바뀌었고, 그 위의 흰 글자는
 * <b>2.14:1</b>로 AA에 크게 미달한다. 어두운 글자는 <b>9.27:1</b>(파랑) · 7.72:1(진홍)이다.
 * 색 이름이 아니라 <b>"채움 위 글자"</b>라는 역할로 토큰을 둔 이유는 채움색이 다시 바뀔 때
 * 한 곳만 고치면 되게 하려는 것이다 — 2026-08-28(라이트 전환)과 이번(다크 전환) 두 번 다
 * 채움 위 글자색이 뒤집혔다.
 *
 * <p>라이트 때의 근거를 기록으로 남긴다: `neon-blue #1462cf` 위 검정 3.68:1(미달) · 흰색 5.71:1.
 * 그 두 값은 2026-09-09에 정정된 것이고(9.03·2.33으로 적혀 있었다), 같은 계산기로 표의 다섯
 * 행을 재현해 방법을 검증했다. <b>규칙이 색이 아니라 밝기에 매여 있다</b>는 것은 아래 `beak`
 * 변형이 먼저 드러냈고, 이번 전환이 그것을 확인했다.
 *
 * <p>hover는 그대로 <b>어둡게</b>(`brightness-95`)다 — 다크에서는 어둡게 하는 것이 배경 쪽으로
 * 가는 방향이지만 여유가 커서(파랑 9.27 → 8.41, 진홍 7.72 → 6.99) 통과한다. 아래 `buttonClass()`
 * 주석에 계산이 있다.
 *
 * <p><b>hover와 press를 세 변형이 함께 갖는다</b>(2026-09-09). `transition-colors`를 선언해
 * 두고 바뀌는 색이 없던 자리다 — 자세한 근거는 `buttonClass()` 안의 주석에 있다.
 *
 * <p><b>`disabled`는 `opacity-50`이다.</b> 40%였던 자리가 셋 있었는데, 3급 텍스트 대비가
 * 4.93:1이라 40%면 2:1 아래로 떨어진다(§1 ⑥).
 *
 * <p>로그인처럼 <b>구글로 나가는 하드 내비게이션</b>은 `<a>`여야 한다(클라이언트 라우팅이
 * 아니다). 그 자리는 이 컴포넌트를 쓰지 않고 `buttonClass()`만 가져다 쓴다 — 버튼처럼 보이는
 * 링크에 `<button>`을 씌우면 새 탭으로 열기·주소 복사가 사라진다.
 */
const VARIANT = {
  primary: "bg-neon-blue text-on-accent",
  danger: "bg-neon-pink text-on-accent",

  /**
   * 펭귄 부리색 1차 — 랜딩의 `펭귄밀크 둘러보기`(`/news`) 하나뿐이다 (2026-09-09 오너 요청 ⑱).
   *
   * <h2>★ 2026-09-11 요청 ㉛ — 테두리를 걷었다</h2>
   * <p><b>경계를 채움이 만든다.</b> 이 버튼이 서는 두 자리(히어로·마지막 칸)가 <b>둘 다 밤</b>
   * 이므로(2026-09-10 요청 ㉓) 면만으로 충분하다 — <b>면 대 밤이 9.80:1</b>이고, WCAG 1.4.11이
   * 요구하는 3:1을 훨씬 넘는다. 걷어낸 테두리(밤 위 3.96:1)보다 <b>오히려 높다.</b>
   *
   * <p>⚠️ <b>밝은 표면에서는 이 변형을 그대로 쓰지 못한다.</b> 테두리가 있던 이유가 그것이었다 —
   * 밝은 주황 위에서 4.5:1을 넘는 글자는 `ink`뿐이고(흰 글자는 2.03:1) <b>`ink`가 통과하는
   * 밝기와 면이 `void`와 3:1로 갈리는 밝기는 겹치지 않는다.</b> 그래서 <b>면 대 `void`는
   * 1.87:1</b>이고 경계가 사라진다. 요청 ㉓ 전까지 마지막 칸이 `void`였기에 테두리가 필요했다.
   * <b>밝은 화면에 이 버튼을 세우려면 테두리를 되살린다</b> — 값은 `--color-beak-edge`가 그대로
   * 갖고 있고(`void` 위 4.63:1), `LandingPage.test`가 이 조건을 단언한다.
   *
   * <p>⚠️ <b>무대 지구본 위에서는 면도 테두리도 통과하지 못한다.</b> 마지막 칸의 지구본이
   * 무대에 올라온 뒤(요청 ㉙) 그 자리의 면 대비는 <b>1.49:1</b>이고, 테두리가 있었을 때도
   * <b>1.67:1</b>이었다 — 테두리를 걷은 것이 이 값을 만든 것이 아니다. 같은 자리에서 글자도
   * 함께 미달이고, 고칠 자리는 지구본 스크림의 농도다(`LandingCta`의 주석에 실측 표가 있다).
   *
   * <p><b>면 대비로 풀려고 하면 색을 잃는다.</b> 그 길은 휘도를 `[0.113, 0.183]`에 갇히게 하고,
   * 남는 것은 <b>탄 주황</b>뿐이다 — 부리색이 아니다. 2026-09-16까지는 그 구간이 업종색
   * `asset-auto`(`#c2410c`)와 1.08:1이라 "부리색 버튼이 업종 막대와 같은 색이 된다"가 두 번째
   * 이유였는데, 업종 포인트 컬러가 밝아지면서(`industry-auto` `#f2a86b`) 그 충돌만 사라졌다.
   * 계산은 `globals.css`의 토큰 주석에 있다.
   *
   * <p><b>글자는 `on-accent`(= `void`)다</b> (-224). 라이트 때는 `ink`(#0d2b57, 채움 위 6.91:1)였고
   * 그때 `primary`의 "채움 위에는 흰 글자" 규칙의 유일한 예외였다 — 그 규칙은 `neon-blue`가
   * <b>어두운</b> 채움이던 때의 것이고, 이 채움은 처음부터 밝았다. 다크 전환으로 `ink`가 밝은
   * 글자색(#e8ecff)이 되면서 이 채움 위에서 <b>2.0:1</b>로 떨어지므로 `ink`를 그대로 둘 수 없고,
   * 채움 셋(`primary`·`danger`·`beak`)이 전부 어두운 글자로 모였다 — `void` 위 <b>9.80:1</b>.
   * 규칙이 색이 아니라 <b>밝기</b>에 매여 있다는 것을 이 변형이 먼저 드러냈고, 이번 전환이
   * 그것을 확인했다.
   *
   * <p>hover는 세 채움 변형과 같은 `brightness-95`다 — 어둡게 가는 방향이라 글자 대비가
   * 9.80에서 8.87로 <b>내려가지만 여전히 통과한다.</b> 면이 어두워지면 밤과의 대비도 9.80에서
   * 내려가지만 3:1과는 여유가 크다.
   */
  beak: "bg-beak text-on-accent",
  outline: "sheen border border-glass-border text-ink-dim hover:text-ink",
  /**
   * 표면 없이 지구본 위에 서는 보조 버튼 (010 FR-014 · 2026-09-09).
   *
   * <p>`outline`과 <b>글자색 한 가지만</b> 다르다. 그 2급 글자는 표면 위에서만 4.5:1을 넘는데,
   * 랜딩의 나라 칸이 배경을 걷으면서 버튼이 지형 위에 직접 서게 되었다 — 지구본의 음영진
   * 자리에서 `ink-dim`은 <b>2.69:1</b>이고 `ink`는 5.39:1이다.
   *
   * <p>⚠️ <b>덧붙이는 방법으로는 안 되므로 변형이 하나 늘었다.</b> `text-ink`와 `text-ink-dim`은
   * 특이도가 같고 생성된 CSS에서 `.text-ink`가 먼저 오므로(토큰 선언 순서), `outline` 뒤에
   * `text-ink`를 붙이면 <b>조용히 무시된다</b>. 색은 고르는 것이지 덮는 것이 아니다
   * (`LandingCta`의 주석에 그 확인 기록이 있다).
   *
   * <p>hover에 색을 두지 않는다 — 이미 1급이라 올릴 자리가 없고, 눌리는 느낌은 세 변형이
   * 함께 갖는 `brightness-95`와 `active:scale`이 만든다.
   */
  outlineStrong: "sheen border border-glass-border text-ink",

  /**
   * 밤 표면 위의 보조 — 랜딩 첫 칸의 CTA 하나뿐이었다 (2026-09-09 오너 요청).
   *
   * <p>⚠️ <b>2026-09-11 요청 ㉜부터 쓰는 곳이 없다.</b> 그 자리가 `google`로 갔다. `ghost`를
   * 뺐던 근거(`AGENTS.md §10` ① · 쓰는 자리가 없다)가 이 변형에도 그대로 걸리지만, <b>오너가
   * 이번 티켓의 범위 밖으로 두기로 정했다</b>(2026-09-11). 따로 걷어 내는 작업으로 남긴다.
   * 밤 표면 위에 채움 없는 보조 버튼이 다시 필요해지면 그때 이 값이 답이다.
   *
   * <p><b>`outline`을 그대로 쓸 수 없어서 생겼다.</b> 그 변형의 테두리 `glass-border`는
   * `rgb(31 74 143 / 0.16)`이라 검정 위에서 <b>보이지 않고</b>, 글자 `ink-dim`은 <b>1.4:1</b>이다.
   * 색을 덧붙여 고칠 수 없는 자리이기도 하다 — `text-ink-dim`과 덧붙인 클래스는 특이도가 같아
   * <b>생성된 CSS의 순서가 이기므로 조용히 무시된다</b>(`LandingCta`의 주석에 그 사례가 있다).
   *
   * <p><b>hover는 `brightness-95`가 아니라 채움이다.</b> 어둡게 하는 hover는 밝은 배경 위에서
   * 대비를 올리는 방향이었는데(위 문단), 검정 위에서는 반대로 버튼이 배경에 녹는다.
   */
  // hover 채움은 `night-ink`(밤 사다리의 1급 글자색) 10%다. 2026-09-17까지 `bg-white/10`이라는
  // 토큰 밖 리터럴이었다 — 값은 거의 같지만, 흰색은 팔레트에 없는 색이라 밤 사다리가 움직여도
  // 따라오지 않는다(`AGENTS.md §1`). 이제 lint가 `bg-white`를 막는다.
  "outline-night":
    "border border-night-border text-night-ink-dim hover:bg-night-ink/10 hover:text-night-ink",

  /**
   * 구글 로그인 — 구글로 나가는 버튼 전부가 이것을 쓴다 (010 FR-011 · 2026-09-11 요청 ㉜).
   *
   * <p><b>2026-09-18부터 소비처가 둘이다</b>(오너 요청). 랜딩의 `Google로 시작하기`와, 뉴스·랭킹의
   * `shell/GoogleLoginButton`(`Google로 계속하기`)이다. 뒤엣것은 `primary`(시안 채움)였는데,
   * 같은 곳으로 나가는 버튼이 화면마다 다르게 보였다. <b>치수는 여전히 갈린다</b> — 랜딩은 `xl`,
   * 카드 안은 `sm`이다. 같게 만드는 것은 색과 마크이지 크기가 아니다.
   *
   * <p>⚠️ 아래 대비 계산은 <b>면과 글자의 관계</b>라 크기와 무관하게 두 자리에 모두 적용된다.
   *
   * <p><b>`outline-night`을 대신해서 생겼다.</b> 그 변형은 테두리와 2급 글자만으로 서 있어서
   * <b>꺼져 있는 버튼처럼 읽혔고</b>, 옆에 채움을 가진 `beak`가 나란히 서면서 그 차이가 더
   * 커졌다. 소셜 로그인 버튼은 <b>제공자를 알아보게 하는 것이 일</b>이므로 구글이 자기 화면에서
   * 쓰는 모습(흰 면 · 어두운 글자 · 왼쪽 G 마크)을 그대로 가져왔다.
   *
   * <h2>두 표면을 한 벌로 선다 — 면과 윤곽선이 일을 나눠 맡는다 ★</h2>
   * <p>`beak`가 부딪혔던 "양립 불가"(`globals.css`의 토큰 주석)가 여기서는 <b>일어나지 않는다.</b>
   * 흰 면은 밝은 쪽 끝이라 글자를 고를 여유가 넓다:
   *
   * <ul>
   *   <li><b>밤 위에서는 면이 경계를 만든다</b> — 흰 면 대 밤 <b>19.87:1</b>. 윤곽선이 없어도
   *       1.4.11의 3:1을 한참 넘는다.</li>
   *   <li><b>밝은 표면에서는 면이 사라진다</b> — 라이트 때 흰 면 대 `void`(#f2f6fd)가 <b>1.08:1</b>
   *       이어서 윤곽선(`ink-faint`)이 경계를 넘겨받았다. 다크(-224)에서는 `void`가 밤과 같은
   *       값이라 이 경우가 없어졌지만 <b>윤곽선은 그대로 둔다</b> — 흰 면 위 3.2:1로 해가 없고,
   *       밝은 표면이 다시 생기면 그때 경계가 필요하다.</li>
   *   <li>글자는 <b>`on-accent`</b>(채움 위 글자 토큰) — 흰 면 위 <b>19.87:1</b>, hover 면(`ink`)
   *       위 16.9:1. 라이트 때는 `ink`(어두운 파랑, 14.00:1)였는데 다크의 `ink`는 밝은 글자색이라
   *       흰 면 위에서 1.2:1로 사라진다 — -225가 라이트 값으로 들어오고 -224가 바닥을 뒤집은 자리다.</li>
   * </ul>
   *
   * <p>⚠️ <b>윤곽선을 걷지 않는다.</b> `beak`는 요청 ㉛에서 걷었지만 그쪽은 <b>면이 밤과
   * 9.80:1</b>이라 걷을 수 있었던 것이고, 이쪽 면은 밝은 표면과 1.08:1이다. 걷는 순간 밝은
   * 화면에서 버튼의 윤곽이 사라진다 — `LandingPage.test`가 이 조건을 단언한다.
   *
   * <h2>★ `border`가 아니라 `inset-ring`인 이유 — 높이가 2px 어긋난다</h2>
   * <p>이 버튼은 랜딩에서 <b>`beak`와 나란히 서고</b>, `beak`는 요청 ㉛ 이후 테두리가 없다.
   * 높이는 두 버튼 모두 `xl` 한 단계가 정하는데(`text-base` 24px + `py-3.5` 28px = 52px),
   * <b>`border`는 거기에 위아래 1px씩을 더한다</b> — `box-sizing: border-box`라도 높이가
   * `auto`이면 테두리가 바깥으로 자란다. 그러면 알약 두 개의 높이가 <b>54px과 52px</b>로
   * 갈린다.
   *
   * <p>`inset-ring`은 그림자라서 <b>자리를 차지하지 않는다.</b> 같은 굵기의 선을 안쪽에 그리고
   * 높이는 52px 그대로다. <b>`outline-*`으로 풀지 않는다</b> — 작성자 스타일의 `outline`이
   * 브라우저 기본 포커스 링을 이겨서 <b>키보드로 어디 있는지 보이지 않게 된다.</b> 이 버튼은
   * `outline-none`을 두지 않아 기본 포커스 링을 그대로 쓰고 있다.
   *
   * <p><b>무대 지구본 위에서는 이 버튼이 지금까지 중 가장 낫다.</b> 버튼 상자 안 가장 밝은
   * 지점(실측 휘도 0.304 · `LandingCta`의 표)에서 흰 면은 <b>2.97:1</b>로 3:1에 조금 못 미친다.
   * 글자는 불투명한 흰 면 위에 있어 뒤의 지구본과 무관하다 — 라이트 때 `ink`로 <b>4.72:1</b>(2026-09-11
   * -225 실측), 다크(-224)의 `on-accent`로 19.87:1. 같은 자리에서 `beak`의 면은 1.49:1, `outline-night`의
   * 글자는 1.75:1이었다. <b>그래도 고칠 자리는 여전히 지구본 스크림의 농도다</b> — 이 버튼 하나로
   * 풀 문제가 아니다.
   *
   * <p><b>hover는 `brightness-95`가 아니라 채움이다.</b> 밝기 필터는 <b>자식까지 물들여</b>
   * 왼쪽 G 마크의 원색을 함께 어둡게 만든다 — 제공자 마크는 건드리지 않는다. hover 면은 `ink`다
   * (다크에서 가장 밝은 토큰, #e8ecff) — 라이트 때의 `void-2`는 다크에서 #0a0d1f라 hover 순간 버튼이
   * 검게 뒤집힌다. 흰 면에서 한 단 어두워지는 방향은 그대로다(§2-2 "채움 위 hover는 어둡게").
   */
  // 흰 면은 구글 브랜드 가이드가 정하는 값이다. 우리 팔레트의 색이 아니라 **남의 자산**이라
  // 토큰으로 옮기면 안 된다 — 사다리가 움직일 때 따라오면 오히려 규정을 어긴다. 같은 이유로
  // `GoogleMark`의 원색 네 개도 hex 리터럴로 남는다.
  // eslint-disable-next-line no-restricted-syntax -- 구글 브랜드 자산 (위 문단)
  google: "bg-white text-on-accent inset-ring inset-ring-ink-faint hover:bg-ink",
} as const;

const SIZE = {
  /** 칩 크기의 행동 — `더 보기`·`해제` */
  xs: "px-2.5 py-1 text-xs",
  /** 카드 안 행동 유도 */
  sm: "px-4 py-2 text-xs",
  /** 다이얼로그 푸터·폼 제출 */
  md: "px-4 py-2.5 text-sm",
  /** 주문 확정처럼 화면의 1급 조작 */
  lg: "px-4 py-3 text-sm",
  /**
   * 랜딩(S12)의 CTA — 화면에 버튼이 둘뿐인 자리다 (010 FR-018).
   *
   * <p>`lg`는 정보가 빽빽한 화면에서 1급 조작을 가리키는 크기다. 랜딩은 한 칸에 한 가지만
   * 말하고 그 칸의 결론이 이 버튼이므로, 같은 크기로 두면 주변 글자(제목 `text-5xl`)에 눌려
   * 부차적으로 보인다. **`AGENTS.md §2`의 랜딩 사다리와 같은 이유의 한 단계다.**
   */
  xl: "px-6 py-3.5 text-base",
} as const;

const SHAPE = {
  rounded: "rounded-xl",
  pill: "rounded-full",
} as const;

export function buttonClass({
  variant = "primary",
  size = "md",
  shape = "rounded",
  fullWidth = false,
}: {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  fullWidth?: boolean;
} = {}): string {
  // 채움 변형은 굵게 — `beak`도 채움이고 그 화면의 1급이다(2026-09-09).
  const weight =
    variant === "primary" || variant === "danger" || variant === "beak" || variant === "google"
      ? "font-semibold"
      : "";
  // 밤 위의 보조 버튼은 어둡게 하는 hover가 배경에 녹는다 — 자기 hover를 변형이 갖는다.
  // `google`도 자기 hover를 갖는다 — 밝기 필터는 자식까지 물들여 G 마크의 원색을 바꾼다.
  const hover =
    variant === "outline-night" || variant === "google" ? "" : "hover:brightness-95";
  return [
    "inline-flex items-center justify-center gap-1.5 disabled:opacity-50",
    /*
     * **누르면 눌린다.** 2026-09-09까지 `transition-colors`만 선언하고 정작 바뀌는 색이
     * 없었다 — 1차·위험 버튼에 hover가 아예 없어서 **누를 수 있는 것인지 화면이 말해 주지
     * 않았다**(랜딩 CTA에서 드러났다).
     *
     * **어둡게 해서 알린다.** 색을 옅게(`/90`) 하는 방법을 쓰지 않는다 — 알파를 낮추면 채움이
     * 배경과 섞여 **배경마다 다른 색**이 되고, 그 위 글자 대비를 자리마다 다시 재야 한다.
     * `brightness-95`는 배경과 무관하게 채움 자체를 5% 어둡게 하므로 계산이 한 번이다.
     * 다크(-224)에서는 어둡게 하는 것이 배경(`void`) 쪽으로 가는 방향이지만 여유가 커서
     * 통과한다 — `on-accent` 글자 대비 파랑 9.27 → 8.41, 진홍 7.72 → 6.99, 부리 9.80 → 8.87.
     * (라이트 때는 옅게 하면 `neon-pink` 위 흰 글자가 4.51:1까지 떨어져 AA 경계에 걸렸고,
     * 어둡게 하면 5.18 → 5.63으로 올랐다 — 그때 이 방향을 정했다.) 필터는 색을 새로 만드는
     * 것이 아니므로 토큰 규칙(`AGENTS.md §1`)에도 걸리지 않는다.
     *
     * **누름은 크기로 알린다.** 2% 축소는 손가락이 닿은 자리에서만 일어나므로 동작 줄이기에서는
     * 끈다 — 화면 전체가 움직이는 연출은 아니지만, 이 서비스는 그 설정을 존중한다.
     */
    "transition active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100",
    hover,
    SHAPE[shape],
    SIZE[size],
    VARIANT[variant],
    weight,
    fullWidth ? "w-full" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function Button({
  variant,
  size,
  shape,
  fullWidth,
  className = "",
  children,
  ...rest
}: {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  fullWidth?: boolean;
  className?: string;
  children: ReactNode;
  /** React 19에서는 함수 컴포넌트도 `ref`를 그냥 prop으로 받는다 — `forwardRef`가 필요 없다. */
  ref?: React.Ref<HTMLButtonElement>;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`${buttonClass({ variant, size, shape, fullWidth })} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
