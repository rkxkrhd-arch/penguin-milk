"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AUTH_REQUIRED_EVENT } from "@/api/client";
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

  const here = search ? `${pathname}?${search}` : pathname;

  useEffect(() => {
    const open = (event: Event) => {
      // 보호 라우트에서 튕겨 온 경우 그 라우트를 실어 보낸다(RequireAuth). 없으면 지금 화면이다.
      const detail = (event as CustomEvent<{ returnTo?: string }>).detail;
      setReturnTo(detail?.returnTo ?? here);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, open);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, open);
  }, [here]);

  const close = useCallback(() => setReturnTo(null), []);

  if (returnTo === null) return null;

  return (
    <DialogShell title="로그인이 필요해요" onDismiss={close}>
      <p className="text-sm text-ink-dim">
        시드 1,000만원으로 모의 투자를 시작하고, 랭킹과 라이벌을 볼 수 있어요.
      </p>

      {/* Link가 아니라 a다 — 구글로 나가는 하드 내비게이션이라 클라이언트 라우팅이 아니다. */}
      <a
        href={authorizeUrl(returnTo)}
        className="rounded-xl bg-neon-blue px-4 py-2.5 text-center font-semibold text-white"
      >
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
