import { describe, expect, it } from "vitest";
import {
  EVENT_NICKNAME_PATTERN,
  NICKNAME_MAX_LENGTH,
  NICKNAME_PATTERN,
} from "../nickname";

/**
 * 닉네임 규칙 두 벌 (2026-09-08 오너 결정).
 *
 * <p>둘은 하는 일이 다르다. {@link NICKNAME_PATTERN}은 <b>쓸 수 있는가</b>를 정하고
 * 서버·DB CHECK가 같은 값으로 다시 본다. {@link EVENT_NICKNAME_PATTERN}은 <b>경품 이벤트
 * 대상인가</b>만 보고 아무것도 막지 않는다. 한쪽 경계를 고치면서 다른 쪽을 같이 좁히는 것이
 * 이 파일이 막으려는 사고다 — 이벤트 형식이 저장 규칙을 통과하지 못하면 참가자는 그 닉네임을
 * 아예 쓸 수 없다.
 */
describe("NICKNAME_PATTERN — 쓸 수 있는가", () => {
  it("밑줄을 받는다 — 이벤트 형식이 여기서 막히면 참여 자체가 불가능하다", () => {
    expect(NICKNAME_PATTERN.test("부울경_4반_우재현")).toBe(true);
  });

  it.each(["펭귄", "한글abc12", "penguin_1", "1".repeat(NICKNAME_MAX_LENGTH)])(
    "%s 은 쓸 수 있다",
    (nickname) => expect(NICKNAME_PATTERN.test(nickname)).toBe(true),
  );

  it.each(["a", "펭 귄", "펭귄!", "pengu-in", "1".repeat(NICKNAME_MAX_LENGTH + 1)])(
    "%s 은 쓸 수 없다",
    (nickname) => expect(NICKNAME_PATTERN.test(nickname)).toBe(false),
  );

  /** 상한을 12로 되돌리면 성이 두 글자인 참가자가 이벤트에서 빠진다 — 그 값이 정확히 12자다. */
  it("가장 긴 이벤트 형식이 상한 안에 든다", () => {
    const longest = "부울경_18반_남궁민수";

    expect(longest.length).toBeLessThanOrEqual(NICKNAME_MAX_LENGTH);
    expect(NICKNAME_PATTERN.test(longest)).toBe(true);
  });
});

describe("EVENT_NICKNAME_PATTERN — 경품 이벤트 대상인가", () => {
  it.each([
    "부울경_4반_우재현",
    "서울_18반_김철수",
    "대전_1반_이영",
    "구미_20반_남궁민수",
  ])("%s 은 이벤트 형식이다", (nickname) => {
    expect(EVENT_NICKNAME_PATTERN.test(nickname)).toBe(true);
    // 이벤트 형식은 반드시 저장 규칙 안에 있어야 한다. 둘이 갈리면 경고가 아니라 벽이 된다.
    expect(NICKNAME_PATTERN.test(nickname)).toBe(true);
  });

  it.each([
    ["펭귄일", "형식을 아예 따르지 않았다"],
    ["부울경4반우재현", "구분자가 없다"],
    ["부울경_4_우재현", "반이 빠졌다"],
    ["서울_반_김철수", "반 번호가 없다"],
    ["서울_18반_KIM", "이름이 한글이 아니다"],
  ])("%s 은 이벤트 형식이 아니다 — %s", (nickname) => {
    expect(EVENT_NICKNAME_PATTERN.test(nickname)).toBe(false);
    // 그래도 닉네임으로는 쓸 수 있다 — 경고일 뿐 막지 않는다.
    expect(NICKNAME_PATTERN.test(nickname)).toBe(true);
  });
});
