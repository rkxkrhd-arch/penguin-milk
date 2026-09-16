import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COUNTRY_ORDER } from "@/api/news";
import { TOKENS } from "../palette";

/**
 * 팔레트가 읽어 오는 토큰 목록 (`lib/globe/palette.ts`의 `TOKENS`).
 *
 * <p>★ **이 목록이 렌더와 CSS를 잇는 유일한 다리다.** `readPalette()`는 여기 적힌 이름만
 * `getComputedStyle`로 읽어 표를 만들고, `render.ts`는 그 표에서 색을 꺼낸다. 이름이 빠지면
 * 표에 값이 없어 `undefined`가 나가고, 그것을 받은 `channels`가 `token.trim()`에서 터진다.
 *
 * <p><b>2026-09-15에 실제로 그렇게 나갔다.</b> 지구본이 나라를 식별색으로 칠하도록 되돌리면서
 * `render.ts`는 `--color-country-*`를 읽게 했는데 이 목록에 다섯을 되살리지 못했다. 화면을
 * 열자마자 런타임 오류가 났고, **테스트는 하나도 깨지지 않았다** — `light.test.ts`는 CSS
 * 파일을 직접 파싱하므로 이 목록을 지나지 않기 때문이다. 그 구멍을 이 파일이 메운다.
 */

const CSS = readFileSync(resolve(__dirname, "../../../app/globals.css"), "utf8");

describe("TOKENS — 렌더와 CSS를 잇는 목록", () => {
  /**
   * ★ 적힌 이름이 CSS에 실제로 있어야 한다. 오타 하나면 그 색만 조용히 빈 값이 되고,
   * 화면에서는 "왜 이 층만 안 보이지"로 나타난다.
   */
  it("★ 목록의 모든 토큰이 `globals.css`에 정의되어 있다", () => {
    for (const token of TOKENS) {
      expect(CSS).toContain(`${token}:`);
    }
  });

  /**
   * ★ **국가 식별색은 키를 조립해서 읽는다**(`--color-country-` + 나라 코드). 정적으로 찾을 수
   * 없는 참조라 `TOKENS`에 손으로 적어 두는 것이 유일한 연결이고, 나라가 늘면 함께 늘려야 한다.
   * 이 단언이 그 짝을 계약(`COUNTRY_ORDER`)과 맞댄다.
   */
  it("★ 열람 5개국의 식별색이 모두 목록에 있다 — 조립된 키는 여기 없으면 빈 값이 된다", () => {
    for (const code of COUNTRY_ORDER) {
      expect(TOKENS).toContain(`--color-country-${code}`);
    }
  });

  /** 같은 이름이 두 번 있으면 읽기는 되지만 목록을 고칠 때 한쪽만 고치게 된다. */
  it("중복이 없다", () => {
    expect(new Set(TOKENS).size).toBe(TOKENS.length);
  });
});
