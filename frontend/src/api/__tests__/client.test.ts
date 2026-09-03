import { describe, expect, it } from "vitest";
import { nicknameRedirectTarget } from "../client";

/**
 * 403 NICKNAME_REQUIRED를 받았을 때 어디로 보낼지 — 배포에서 무한 리다이렉트를 낸 자리다.
 *
 * <p>닉네임 화면에서 다시 닉네임 화면으로 보내면 지금 URL이 returnTo로 한 겹 더 감싸이고,
 * 그 화면이 같은 403을 또 받아 무한히 돈다. 퍼센트 인코딩이 겹쳐 URL 길이가 매번 두 배가 된다.
 */
describe("nicknameRedirectTarget (FR-003)", () => {
  it("다른 화면에서는 닉네임 화면으로 보내고 돌아올 자리를 담는다", () => {
    expect(nicknameRedirectTarget("/stocks/3", "")).toBe(
      "/onboarding/nickname?returnTo=%2Fstocks%2F3",
    );
  });

  it("쿼리스트링도 함께 담는다", () => {
    const target = nicknameRedirectTarget("/stocks", "?sector=semis&page=2");
    const returnTo = new URL(target!, "http://x").searchParams.get("returnTo");
    expect(returnTo).toBe("/stocks?sector=semis&page=2");
  });

  it("닉네임 화면에서는 보내지 않는다 — 이미 목적지다", () => {
    expect(nicknameRedirectTarget("/onboarding/nickname", "")).toBeNull();
  });

  it("닉네임 화면이면 returnTo가 이미 붙어 있어도 보내지 않는다 — 여기가 겹치기 시작하는 자리다", () => {
    expect(nicknameRedirectTarget("/onboarding/nickname", "?returnTo=%2Fstocks")).toBeNull();
  });

  /** 한 번 더 감싸지 않는다는 것을 길이로 확인한다 — 겹치면 매 바퀴 두 배로 자란다. */
  it("두 번 불러도 URL이 자라지 않는다", () => {
    const first = nicknameRedirectTarget("/stocks", "")!;
    const url = new URL(first, "http://x");
    const second = nicknameRedirectTarget(url.pathname, url.search);

    expect(second).toBeNull();
  });
});
