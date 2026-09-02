/**
 * 코드 → 라벨·클래스 조회. **`??`만으로는 안 된다.**
 *
 * `MAP[key] ?? fallback`은 흔한 모양인데 조용히 틀린다 — 객체 리터럴은 `Object.prototype`을
 * 상속하므로 `MAP["constructor"]`·`MAP["toString"]`·`MAP["valueOf"]`가 **함수**를 돌려주고,
 * 함수는 nullish가 아니라 `??`가 발동하지 않는다.
 *
 * 결과가 두 가지로 나뉜다.
 *
 * | 쓰임 | 무슨 일이 나나 |
 * | --- | --- |
 * | 라벨 | React가 함수 자식을 조용히 버려 **빈 칩**이 남는다 |
 * | 클래스 | `className="function Object() { … }"` — 색이 통째로 안 붙는다 |
 *
 * 실제로 `lib/industry.ts`가 이 형태로 나갔다가 코드리뷰에서 잡혔고(2026-09-02), 다음 날
 * 002 US2에서 국가색·방향색·영향 라벨 다섯 군데가 **같은 형태로 다시** 나왔다.
 * 매번 `Object.hasOwn`을 기억하는 대신 조회를 여기 하나로 모은다.
 *
 * 키가 계약 enum이라 실전에서 닿기 어렵다는 것은 이유가 되지 않는다 — 닿았을 때 **예외도
 * 로그도 없이 화면만 틀리는** 종류라서다.
 */
export function lookup<T>(map: Record<string, T>, key: string, fallback: T): T {
  return Object.hasOwn(map, key) ? map[key] : fallback;
}
