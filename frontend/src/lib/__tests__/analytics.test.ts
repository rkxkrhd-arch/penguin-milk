import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ANALYTICS_ENABLED,
  analyticsConsentStore,
  consentAllowsAnalytics,
  resetAnalyticsConsentCache,
  setAnalyticsConsent,
} from "@/lib/analytics";

/**
 * 방문 기록 수집 동의.
 *
 * <p><b>여기서 지키는 것은 "묻기 전에는 수집하지 않는다"다.</b> 기본값이 조용히 동의로
 * 기울면 배너가 뜨기도 전에 gtag.js가 붙는다 — 화면에서는 보이지 않는 종류의 사고다.
 */
describe("동의 상태", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAnalyticsConsentCache();
  });
  afterEach(() => {
    window.localStorage.clear();
    resetAnalyticsConsentCache();
  });

  it("아직 안 골랐으면 동의가 아니다", () => {
    expect(analyticsConsentStore.getSnapshot()).toBeNull();
    expect(consentAllowsAnalytics(null)).toBe(false);
  });

  it("아는 값이 아니면 동의로 치지 않는다", () => {
    window.localStorage.setItem("consent:analytics", "yes");
    resetAnalyticsConsentCache();
    expect(analyticsConsentStore.getSnapshot()).toBeNull();
  });

  it("거부도 고른 것이다 — 다시 묻지 않지만 수집도 안 한다", () => {
    setAnalyticsConsent("denied");
    expect(analyticsConsentStore.getSnapshot()).toBe("denied");
    expect(consentAllowsAnalytics("denied")).toBe(false);
  });

  it("동의하면 저장되고 구독자가 안다", () => {
    let notified = 0;
    const unsubscribe = analyticsConsentStore.subscribe(() => {
      notified += 1;
    });
    setAnalyticsConsent("granted");
    unsubscribe();

    expect(notified).toBe(1);
    expect(window.localStorage.getItem("consent:analytics")).toBe("granted");
    expect(consentAllowsAnalytics("granted")).toBe(true);
  });

  it("개발·테스트 빌드에서는 동의와 무관하게 꺼져 있다", () => {
    // 확인용 스위치를 켠 채 스위트를 돌리면 아래 줄이 먼저 알려 준다 — 그게 아니면
    // `ANALYTICS_ENABLED`가 왜 참인지 찾느라 시간을 쓴다.
    expect(process.env.NEXT_PUBLIC_ANALYTICS).not.toBe("1");
    expect(ANALYTICS_ENABLED).toBe(false);
  });
});
