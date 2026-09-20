import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { RAIL, RAIL_FOOTER_ROW, RAIL_FOOTER_SLOT, RAIL_METRICS, RAIL_ROW } from "../sidenav";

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

/*
 * ★ 접힌 레일의 안쪽 폭 (2026-09-15 오너 보고 — 레일 하단에 흰 가로 막대가 섰다).
 *
 * <p>항목 목록 상자는 `overflow-y-auto`이고, 한 축이 `visible`이 아니면 다른 축도 `auto`로
 * 계산된다(CSS Overflow §3). 그래서 안쪽 내용이 <b>1px만 넘쳐도</b> 가로 스크롤바가 선다.
 *
 * <p>접힌 레일 64px에서 가로 여백 24px을 빼면 정확히 아이콘 칸 40px이다 — <b>여유가 0</b>이라,
 * 레일에 `border-r`을 더하는 것만으로(`box-sizing: border-box`가 안쪽을 1px 깎는다) 칸이
 * 넘쳤다. 경계선을 `box-shadow`로 바꿔 자리를 차지하지 않게 고쳤고, 이 테스트가 그 관계를
 * 숫자로 지킨다.
 */
describe("접힌 레일의 안쪽 폭", () => {
  it("★ 아이콘 칸이 안쪽 폭을 넘지 않는다 — 넘으면 가로 스크롤바가 선다", () => {
    const inner = RAIL_METRICS.closedWidth - RAIL_METRICS.inlinePadding;
    expect(RAIL_METRICS.iconSlot).toBeLessThanOrEqual(inner);
  });

  /**
   * 숫자가 클래스와 어긋나면 위 단언이 거짓을 지킨다. `w-16`·`px-3`·`w-10`이 각각 64·24·40이라는
   * 것이 Tailwind의 기본 사다리(4px 단위)이고, 그 짝을 여기서 맞댄다.
   */
  it("숫자가 클래스와 같은 값을 가리킨다", () => {
    expect(RAIL.closed.width).toBe(`w-${RAIL_METRICS.closedWidth / 4}`);
    expect(RAIL_METRICS.iconSlot / 4).toBe(10);
    // `px-3`은 좌우 각각 12px이므로 합이 24다.
    expect(RAIL_METRICS.inlinePadding).toBe(12 * 2);
  });
});

/*
 * 레일 한 줄의 치수 (2026-09-15 오너 요청 — *"메뉴가 개별적으로 떠 있는 느낌"*).
 */
describe("레일 줄의 높이", () => {
  /**
   * ★ **44px은 손가락 타깃의 권장 하한이다.** 40px에서는 아이콘과 이름이 작아 보이고 누를
   * 자리도 좁았다. 이 값을 다시 내리면 두 문제가 함께 돌아온다.
   */
  it("★ 내비 줄이 44px 이상이다 — 클릭 영역의 하한", () => {
    expect(RAIL_ROW).toContain("h-11");
  });

  /**
   * 계정 칸은 마지막 메뉴가 아니라 footer다(2026-09-15 오너 요청). 구분선만으로는 두 영역이
   * 같은 리듬으로 읽히므로 <b>높이가 달라야</b> 눈이 먼저 갈라 본다.
   */
  it("계정 칸이 내비 줄보다 높다 — footer는 메뉴와 다른 리듬이다", () => {
    expect(RAIL_FOOTER_ROW).toContain("h-12");
    expect(RAIL_ROW).not.toContain("h-12");
  });

  /**
   * ★★ **접힌 하단 칸과 펼친 하단 줄의 높이가 같아야 한다** (2026-09-17 오너 보고 —
   * *"토글할 때 푸터에서 사용자 이름이 들어오며 푸터 높이가 달라지며 레이아웃이 깨진다"*).
   *
   * <p>레일은 세로 flex라 하단이 자라면 <b>구분선과 그 위의 모든 것이 그만큼 밀린다.</b>
   * 게다가 폭은 200ms에 걸쳐 움직이는데 높이는 그 자리에서 바뀌므로, 미끄러지는 레일 위에서
   * 한 칸만 툭 뛴다. 접힌 쪽에 높이가 없던 동안 그 차이가 8px이었다.
   *
   * <p>한쪽만 고치는 것을 막는 것이 이 단언의 일이다 — 값을 세는 것이 아니라 <b>짝</b>을 본다.
   */
  it("★★ 하단은 접힘과 펼침의 높이가 같다 — 다르면 토글할 때 레일이 밀린다", () => {
    const height = (classes: string) => classes.split(" ").find((c) => /^h-\d+$/.test(c));

    expect(height(RAIL_FOOTER_SLOT)).toBe(height(RAIL_FOOTER_ROW));
    expect(height(RAIL_FOOTER_SLOT)).toBeDefined();
  });

  /** 접힌 하단의 동그라미도 왼쪽에서 32px에 서야 한다 — 칸의 폭이 아이콘 칸과 같은 값이다. */
  it("하단 칸의 폭이 아이콘 칸과 같다", () => {
    expect(RAIL_FOOTER_SLOT).toContain(`w-${RAIL_METRICS.iconSlot / 4}`);
  });

  /**
   * ★ **아이콘 칸은 키우지 않는다.** 접힌 레일의 안쪽 폭이 정확히 아이콘 칸과 같아 여유가
   * 0이므로(위 describe), 칸을 한 단이라도 키우면 가로 스크롤바가 선다. 줄 안의 간격은
   * `overflow-hidden`이 잘라 주지만 칸은 `shrink-0`이라 잘리지 않는다.
   */
  it("★ 줄이 자기 안에서 자른다 — 넘침이 항목 목록으로 올라가지 않는다", () => {
    expect(RAIL_ROW).toContain("overflow-hidden");
  });
});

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
