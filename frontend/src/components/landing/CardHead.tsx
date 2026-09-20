import { Badge } from "@/components/ui/Badge";
import { DEMO_BADGE } from "./copy";

/**
 * 랜딩 카드(`Surface`)의 제목 줄 — 제목 하나, 필요하면 옆에 `예시` 배지 (010 FR-009).
 *
 * <p>판단 칸의 카드 셋과 랭킹 칸의 카드가 같은 줄을 쓴다. 2026-09-10까지 `header`·`h3`·`Badge`
 * 조합이 세 곳에 따로 적혀 있었고 배지 없는 `h3`가 한 곳 더 있었다.
 *
 * <p><b>`demo`는 그 카드의 숫자가 지어낸 것일 때 켠다.</b> 배지는 헤더에 고정이다 — 카드 안
 * 어딘가에 두면 숫자를 먼저 읽고 표시를 나중에 본다. 확인 항목 카드처럼 값이 아니라 항목 이름만
 * 있는 카드는 켜지 않는다.
 *
 * <p>글자는 `ink`다 — 카드가 `glass` 표면을 가지므로 밤의 사다리가 아니다(`AGENTS.md` 랜딩 표).
 */
export function CardHead({ demo = false, children }: { demo?: boolean; children: string }) {
  return (
    <header className="flex items-baseline gap-2">
      <h3 className="text-base font-bold text-ink">{children}</h3>
      {demo && (
        <Badge tone="outline" size="sm">
          {DEMO_BADGE}
        </Badge>
      )}
    </header>
  );
}
