import type { AsOfBadgeData } from "@/api/replay";
import { Badge } from "@/components/ui/Badge";

/**
 * `3주차 · 2020-03-13 기준` (009 FR-040 · S62 · SC-002).
 *
 * <p><b>값은 응답이 싣고 오고 화면은 계산하지 않는다.</b> 주차 번호와 종료일을 세션 응답에서
 * 다시 조합하면 두 곳이 갈릴 수 있고, 그때 배지가 가리키는 날짜와 화면 데이터의 최신 날짜가
 * 어긋난 사례가 곧 SC-002 위반이다. 서버가 같은 커서에서 배지와 데이터를 함께 만든다.
 *
 * <p>날짜는 스펙이 정한 형태(`YYYY-MM-DD`) 그대로다 — 이 배지는 사용자에게 기준 시점을 알리는
 * 동시에 개발자가 누출을 눈으로 잡는 장치라(FR-040), 서버가 준 글자를 바꾸지 않는다.
 *
 * <p>`sr-only` 설명이 값 <b>앞에</b> 온다(S86 · AGENTS.md §6) — `aria-label`로 덮으면 값이 사라진다.
 */
export function AsOfBadge({ asOf }: { asOf: AsOfBadgeData }) {
  return (
    <Badge tone="soft" shape="rounded" size="md" className="num">
      <span className="sr-only">이 화면의 기준 시점 </span>
      {asOf.weekNo}주차 · {asOf.weekEndOn} 기준
    </Badge>
  );
}
