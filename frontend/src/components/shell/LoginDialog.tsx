"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AUTH_REQUIRED_EVENT, type AuthRequiredDetail } from "@/api/client";
import { buttonClass } from "@/components/ui/Button";
import { nicknameHref } from "@/lib/loginHref";
import { DialogShell } from "./DialogShell";

/**
 * 구글 인가 시작 경로. `returnTo`는 백엔드 `ReturnToCaptureFilter`가 세션에 적어 두고
 * 로그인이 끝나면 그 자리로 돌려보낸다(FR-007 "로그인 후 원래 위치로").
 */
const authorizeUrl = (returnTo: string) =>
  `/oauth2/authorization/google?returnTo=${encodeURIComponent(returnTo)}`;

/**
 * 로그인 유도 다이얼로그 (T066, FR-007 · AU-06).
 *
 * <p><b>이 컴포넌트가 없는 동안 `auth:required`는 아무도 듣지 않았다.</b> 003 `OrderPanel`,
 * 004 `/ranking`·`/portfolio`가 각각 그 이벤트를 쏘고 있었는데 구독자가 없어서, 비로그인
 * 사용자가 매수를 눌러도 화면에 아무 일도 일어나지 않았다. FR-007이 요구하는 "필요할 때"의
 * 그 순간이 전부 조용히 사라지고 있었다.
 *
 * <p><b>전역에 하나만 둔다.</b> `layout.tsx`가 마운트하고 이벤트로만 열린다 — 화면마다 자기
 * 다이얼로그를 두면 문구가 갈라지고(AGENTS.md §10) 열려 있는 다이얼로그가 둘이 될 수 있다.
 *
 * <p><b>닫을 수 있다.</b> "로그인 없이 체험"이 이 스토리의 절반이다(AU-06) — 닫으면 보고 있던
 * 화면이 그대로 남는다. 배경을 유지하는 것도 같은 이유다(z-40 포털, 배경 화면은 지워지지 않는다).
 *
 * <p><b>⚠️ 닫힌 채로 있어야 닫은 것이다.</b> 이벤트를 받을 때마다 무조건 열면 <b>사용자가 닫아도
 * 배경 요청이 곧바로 되살린다</b>. `refetchInterval`이 걸린 쿼리가 401을 받으면 주기마다
 * `auth:required`가 나가기 때문이다 — `useFx()`는 60초, `useOrderPreview()`는 5초다. 실제로
 * 비로그인 사용자에게 1분마다 이 다이얼로그가 다시 떴다(2026-09-14). 그래서 <b>응답에서 온
 * 이벤트(`reason: "response"`)는 한 번 닫은 뒤로는 무시한다.</b>
 *
 * <p>대신 <b>사용자가 요구한 것(`reason: "action"`)은 언제나 연다</b> — 보호 라우트로 들어갔거나
 * ({@link RequireAuth}) 로그인이 필요한 버튼을 눌렀을 때({@link ../../lib/useRequireLogin})다.
 * 닫음을 기억하는 것과 "한 번 닫으면 영구히 잠긴다"는 다르다. 그 둘을 가르는 것이 `reason`이고,
 * 그래서 <b>`reason`이 없는 이벤트는 `action`으로 본다</b> — 모르는 발신자를 조용히 삼키면
 * 사용자가 누른 것이 사라진다.
 */
export function LoginDialog() {
  return (
    // useSearchParams는 Suspense 경계를 요구한다. 이 컴포넌트는 layout에서 마운트되므로
    // 경계가 없으면 앱 전체가 클라이언트 렌더로 내려간다(AGENTS.md §8).
    <Suspense fallback={null}>
      <LoginDialogInner />
    </Suspense>
  );
}

function LoginDialogInner() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [returnTo, setReturnTo] = useState<string | null>(null);
  /*
   * **구글 인증은 끝났고 닉네임만 남은 사람**인가 (S15P21E103-237).
   *
   * 그 사람에게 `구글로 로그인`을 내밀면 인증을 다시 돌고 제자리로 온다. 막는 판정은
   * `useRequireLogin`이 그대로 하고, 여기서는 남은 단계에 맞는 말을 고른다.
   */
  const [needsNickname, setNeedsNickname] = useState(false);

  /*
   * 사용자가 닫은 적이 있나. **상태가 아니라 ref인 이유**는 이 값이 화면에 나타나지 않기
   * 때문이다 — 읽는 곳이 아래 리스너 하나뿐이라 바뀌어도 다시 그릴 것이 없다. 상태로 두면
   * 닫을 때마다 리스너가 붙었다 떨어진다.
   *
   * 새로고침하면 초기값으로 돌아간다. 그것이 맞다 — 닫음은 이 방문에 대한 답이지 설정이 아니다.
   */
  const dismissed = useRef(false);

  const here = search ? `${pathname}?${search}` : pathname;

  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<AuthRequiredDetail | undefined>).detail;

      // 배경 요청이 받은 401이다. 닫아 둔 사람에게 다시 들이밀지 않는다(위 주석).
      if (detail?.reason === "response" && dismissed.current) return;

      // 사용자가 다시 요구했다 — 닫음을 푼다. 그래야 이번에 닫은 것이 다음 판단의 기준이 된다.
      dismissed.current = false;

      // 보호 라우트에서 튕겨 온 경우 그 라우트를 실어 보낸다(RequireAuth). 없으면 지금 화면이다.
      setReturnTo(detail?.returnTo ?? here);
      setNeedsNickname(detail?.needsNickname === true);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, open);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, open);
  }, [here]);

  const close = useCallback(() => {
    dismissed.current = true;
    setReturnTo(null);
  }, []);

  if (returnTo === null) return null;

  /*
   * 닉네임만 남은 사람에게는 **남은 단계**를 내민다. 계정은 이미 있으므로 인증을 다시 돌릴
   * 이유가 없고, 확정하는 순간 지갑과 시드가 생긴다(001 FR-024). 여기는 앱 안의 화면이라
   * `Link`로 간다 — 구글로 나가는 위쪽과 달리 하드 내비게이션이 아니다.
   */
  if (needsNickname) {
    return (
      <DialogShell title="닉네임을 정해 주세요" onDismiss={close}>
        <p className="text-sm text-ink-dim">
          닉네임을 정하면 시드 1,000만원이 든 지갑이 만들어지고, 그때부터 매매와 랭킹을 쓸 수
          있어요.
        </p>

        <Link href={nicknameHref(returnTo)} onClick={close} className={buttonClass()}>
          닉네임 정하러 가기
        </Link>

        <button
          type="button"
          onClick={close}
          className="text-center text-sm text-ink-faint hover:text-ink-dim"
        >
          둘러보기 계속
        </button>
      </DialogShell>
    );
  }

  return (
    <DialogShell title="로그인이 필요해요" onDismiss={close}>
      <p className="text-sm text-ink-dim">
        시드 1,000만원으로 모의 투자를 시작하고, 랭킹과 라이벌을 볼 수 있어요.
      </p>

      {/* Link가 아니라 a다 — 구글로 나가는 하드 내비게이션이라 클라이언트 라우팅이 아니다. */}
      <a href={authorizeUrl(returnTo)} className={buttonClass()}>
        구글로 로그인
      </a>

      <button
        type="button"
        onClick={close}
        className="text-center text-sm text-ink-faint hover:text-ink-dim"
      >
        둘러보기 계속
      </button>
    </DialogShell>
  );
}
