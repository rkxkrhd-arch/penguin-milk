"use client";

import Script from "next/script";
import {
  ANALYTICS_ENABLED,
  GA_MEASUREMENT_ID,
  consentAllowsAnalytics,
  useAnalyticsConsent,
} from "@/lib/analytics";

/**
 * GA4 태그 (gtag.js). **동의한 뒤에만 붙는다** — `ConsentBanner`가 그 답을 받는다.
 *
 * <p>거부했거나 아직 안 골랐으면 이 컴포넌트가 아무것도 렌더하지 않으므로 구글로 나가는
 * 요청이 0건이다. 동의 모드의 `denied` 기본값만 걸고 태그를 띄우는 방식을 택하지 않은
 * 이유는 `lib/analytics`의 머리주석에 있다.
 *
 * <p>`afterInteractive`로 받는다. 하이드레이션 뒤에 붙으므로 첫 페인트를 밀지 않는다 —
 * 계측 스크립트는 `beforeInteractive`에 둘 것이 아니다.
 *
 * <p>⚠️ <b>화면 전환은 이 코드가 세지 않는다.</b> GA4 향상된 측정의 "브라우저 기록 이벤트
 * 기반 페이지 변경"이 `history.pushState`를 듣고 대신 센다. App Router의 클라이언트
 * 내비게이션이 그 API를 쓰기 때문에 그대로 잡힌다. 여기서 `page_view`를 직접 쏘면 한 번의
 * 전환이 두 번 세어진다. GA 속성에서 그 항목을 끄면 첫 진입만 남으므로, 끄려면 여기에
 * 수동 전송을 함께 넣어야 한다 — 둘 중 하나만 켜 둔다.
 */
export function Analytics() {
  const consent = useAnalyticsConsent();
  if (!ANALYTICS_ENABLED || !consentAllowsAnalytics(consent)) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      {/* 인라인 스크립트에는 `id`가 있어야 한다 — 없으면 next/script가 렌더하지 않는다. */}
      <Script id="ga-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {
  'analytics_storage': 'granted',
  'ad_storage': 'denied',
  'ad_user_data': 'denied',
  'ad_personalization': 'denied'
});
gtag('js', new Date());
gtag('config', '${GA_MEASUREMENT_ID}');`}
      </Script>
    </>
  );
}
