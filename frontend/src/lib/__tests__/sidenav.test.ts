import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { RAIL } from "../sidenav";

/**
 * 레일 폭을 손으로 적은 자리를 찾아낸다 (2026-09-14 오너 보고 ③).
 *
 * <p><b>같은 결함이 두 번 났다.</b> 레일이 접히고 펼쳐지게 되면서 폭이 64px 하나에서 둘이
 * 되었는데, `RAIL`을 만들어 두고도 셸 세 곳만 고쳤다. 뷰포트에 `fixed`로 서서 레일을 비켜서던
 * 나머지 셋(뉴스 화면의 국가 목록 · 지구본 조작 판 · 거래 컷인)은 64px을 계속 들고 있었고,
 * <b>패널을 연 채로 레일을 펼치면 국가 목록이 레일 밑으로 들어가 보이지 않았다.</b>
 *
 * <p>이 테스트가 지키는 것은 값이 아니라 <b>값이 한 곳에서만 온다</b>는 것이다. 화면을 렌더해서
 * 잡을 수 없는 종류다 — 아직 만들지 않은 컴포넌트가 `sm:left-16`을 적는 순간을 잡아야 한다.
 *
 * <p>주석은 지우고 본다. 이 숫자를 설명하는 문장은 여러 파일에 있고, 그것까지 막으면 왜 그
 * 값인지를 적을 자리가 사라진다.
 */

const SRC = join(process.cwd(), "src");

/** 레일 폭에서 나온 가로 오프셋. `RAIL`이 쓰는 완성 클래스와 같은 모양이다. */
const RAIL_OFFSET = /\bsm:(?:left|pl)-(?:16|20|56|60)\b/;

/** 값의 주인. 여기서만 적는다. */
const OWNER = join("src", "lib", "sidenav.ts");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // `https://`가 잘리지 않도록 앞에 공백이나 줄머리가 있을 때만 줄 주석으로 본다.
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry !== "__tests__") sourceFiles(path, found);
      continue;
    }
    if (/\.tsx?$/.test(entry)) found.push(path);
  }
  return found;
}

describe("레일 폭은 한 곳에서만 온다", () => {
  it("★★ `sm:left-16` 같은 오프셋을 `lib/sidenav.ts` 밖에서 적지 않는다", () => {
    const offenders = sourceFiles(SRC)
      .map((path) => ({ path: relative(process.cwd(), path), source: readFileSync(path, "utf8") }))
      .filter(({ path }) => path !== OWNER && path !== OWNER.split(sep).join("/"))
      .filter(({ source }) => RAIL_OFFSET.test(stripComments(source)))
      .map(({ path }) => path);

    expect(offenders).toEqual([]);
  });

  it("셋이 한 줄에 있다 — 폭을 바꾸는 사람이 비우는 자리와 지구본 경계를 함께 본다", () => {
    // 값 자체를 단언하는 것이 아니라 **짝이 맞는지**를 본다. 폭만 바꾸고 나머지를 두면
    // 콘텐츠가 레일 밑으로 들어가거나 지구본이 화면 중앙에서 밀린다.
    for (const rail of [RAIL.closed, RAIL.open]) {
      const width = rail.width.replace("w-", "");
      expect(rail.pad).toBe(`sm:pl-${width}`);
      expect(rail.inset).toBe(`sm:left-${width}`);
      // 콘텐츠의 왼쪽 끝은 레일 폭에 본문 여백 16px(`px-4`)을 더한 자리다.
      expect(rail.contentLeft).toBe(`sm:left-${Number(width) + 4}`);
    }
  });
});
