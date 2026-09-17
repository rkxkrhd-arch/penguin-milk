/**
 * 동작 줄이기 설정을 읽는 **단일 지점** (010 FR-007 · `AGENTS.md §10`).
 *
 * <p>2026-09-17에 `components/landing/motion.ts`에서 올려 왔다. 그 파일의 주석이 "두 번째
 * 소비처가 생기면 그때 올린다"고 적어 두었고, 배경 은하(`shell/GalaxyBackground`)가 랜딩 밖의
 * 소비처로 생기면서 그 조건이 찼다. 랜딩의 아홉 파일은 그대로 두기 위해 옛 자리가 이 함수를
 * 다시 내보낸다.
 *
 * <p>⚠️ **`lib/globe/engine.ts`에도 같은 판단이 사본으로 있다.** 그쪽은 모듈 안에서만 쓰는
 * 비공개 함수이고 이 파일을 불러도 되지만, 엔진은 React 바깥의 rAF 루프라 의존을 늘리지 않는
 * 편을 골랐다. 판단 자체가 갈릴 일은 없다 — 미디어 쿼리 문자열 하나다.
 *
 * <p>`window`를 만지므로 부르는 쪽은 `"use client"` 안이어야 한다. 서버 렌더에서는 거짓을
 * 돌려준다 — 연출이 켜진 상태가 기본이고, 클라이언트에서 실제 설정을 읽는다.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}
