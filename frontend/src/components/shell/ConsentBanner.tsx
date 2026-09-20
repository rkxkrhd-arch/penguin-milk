"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { setAnalyticsConsent, useAnalyticsConsent } from "@/lib/analytics";

/** 사용자에게 보이는 문구는 상수다(`AGENTS.md` §3). 테스트도 이 값을 본다. */
export const CONSENT_MESSAGE =
  "어떤 화면을 얼마나 보는지 구글 애널리틱스로 남깁니다. 서비스를 고치는 데만 씁니다.";
export const CONSENT_HINT = "동의하지 않아도 모든 기능을 그대로 쓸 수 있습니다.";
export const CONSENT_ACCEPT = "동의합니다";
export const CONSENT_DECLINE = "남기지 않습니다";

const NO_SUBSCRIBE = () => () => {};

/**
 * 방문 기록 수집 동의 (2026-09-10).
 *
 * <p><b>답을 받기 전에는 아무것도 수집하지 않는다.</b> 그래서 이 배너가 뜨는 동안 GA
 * 태그는 문서에 없다({@link Analytics}). 사전 동의가 국내 기준이기도 하고, "일단 켜 두고
 * 거부하면 끈다"는 구조는 거부한 사람의 첫 방문이 이미 집계된 뒤라는 뜻이다.
 *
 * <p><b>거부를 같은 크기로 둔다.</b> 한쪽만 눈에 띄게 만들면 받아 낸 동의의 근거가 약해진다.
 * 두 버튼 모두 `size="sm"`이고 한 번 누르면 끝난다.
 *
 * <p><b>다이얼로그가 아니다.</b> `DialogShell`을 쓰면 딤과 `aria-modal`이 따라오는데, 첫
 * 방문이 대개 랜딩(S12)이라 그 화면을 덮게 된다. 답을 기다리는 동안 화면을 막을 이유가 없어
 * 딤 없이 아래에 붙는 띠로 두고, 포털만 `#dialog-root`(z-40)를 빌린다 — z-30 층에는 탭 바·
 * 주문 바·브리핑 시트가 이미 서 있어 자리가 겹친다(`AGENTS.md` §7).
 *
 * <p>덮는 상자는 포인터를 가로채지 않고 띠만 되살린다(§7) — 양옆 투명한 자리가 본문 링크를
 * 막으면 배너를 안 닫은 사람은 화면을 못 쓴다.
 *
 * <p>⚠️ <b>철회할 자리가 아직 없다.</b> 동의를 거둘 방법은 `setAnalyticsConsent("denied")`를
 * 부르는 것뿐이고 그것을 누를 화면이 없다. 개인정보 처리방침 화면이 생기면 거기에 붙인다.
 */
export function ConsentBanner() {
  const consent = useAnalyticsConsent();

  // 서버에는 #dialog-root가 없고 클라이언트에는 있다 — `DialogShell`과 같은 이유로
  // `useSyncExternalStore`를 쓴다. 포털 루트는 layout.tsx가 항상 그리므로 구독은 없다.
  const root = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => document.getElementById("dialog-root"),
    () => null,
  );

  // 이미 고른 사람에게는 다시 묻지 않는다. 거부도 고른 것이다.
  if (consent !== null || !root) return null;

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center p-3 sm:p-4">
      <section
        aria-label="방문 기록 수집 동의"
        className="glass pointer-events-auto flex w-full max-w-[560px] flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:gap-4"
      >
        <div className="min-w-0 grow">
          <p className="text-sm text-ink">{CONSENT_MESSAGE}</p>
          <p className="mt-1 text-xs text-ink-faint">{CONSENT_HINT}</p>
        </div>

        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={() => setAnalyticsConsent("denied")}>
            {CONSENT_DECLINE}
          </Button>
          <Button variant="primary" size="sm" onClick={() => setAnalyticsConsent("granted")}>
            {CONSENT_ACCEPT}
          </Button>
        </div>
      </section>
    </div>,
    root,
  );
}
