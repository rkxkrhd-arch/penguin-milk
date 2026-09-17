/**
 * 동작 줄이기 설정 — **`lib/motion`으로 올라갔다**(2026-09-17).
 *
 * <p>이 파일의 이전 판이 "두 번째 소비처가 `lib/`에 생기면 그때 올린다"고 적어 두었는데,
 * 배경 은하(`shell/GalaxyBackground`)가 랜딩 밖의 소비처로 생기면서 그 조건이 찼다.
 * 판단은 `lib/motion`이 갖고, 이 자리는 랜딩의 다섯 파일이 쓰던 이름을 그대로 남긴다.
 *
 * <p>새로 쓰는 코드는 `lib/motion`에서 직접 가져온다.
 */
export { prefersReducedMotion } from "@/lib/motion";
