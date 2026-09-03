import Link from "next/link";
import type { components } from "@/api/schema";
import { formatKrw, formatSignedPct } from "@/lib/format";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

type Position = components["schemas"]["Position"];

/**
 * 보유 종목 요약 카드 (001 FR-011 · US2).
 *
 * <p><b>상위 세 건만 보인다.</b> 진입 화면의 카드는 지구본 옆에 서는 보조 표면이라 세로로
 * 길어지면 안 된다. 나머지는 지갑 화면에서 본다 — 그래서 마지막 줄이 그리로 가는 링크다.
 *
 * <p><b>수량을 함께 적는다.</b> 이 화면은 남의 포트폴리오(S9)가 아니라 내 지갑이므로 수량을
 * 감출 이유가 없다. 004 FR-015가 수량을 빼는 것은 타인 열람에 한한 규칙이다(헌법 VII).
 *
 * <p>정렬은 서버가 준 순서를 쓰지 않고 <b>평가액 내림차순</b>으로 다시 세운다 — "많이 들고 있는
 * 것부터"가 이 카드가 답하는 질문이다. 원본 배열을 뒤집지 않도록 복사한 뒤 정렬한다.
 */
const SHOWN = 3;

export function HoldingsMiniCard({ positions }: { positions: Position[] }) {
  const top = [...positions].sort((a, b) => b.valueKrw - a.valueKrw).slice(0, SHOWN);
  const rest = positions.length - top.length;

  return (
    <InsightCard>
      <InsightCardHeader title="보유 종목" hint={`${positions.length}종목`} />

      <ul className="flex flex-col gap-2">
        {top.map((position) => (
          <li key={position.company.id}>
            <Link
              href={`/stocks/${position.company.id}`}
              className="flex items-baseline gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-void-2"
            >
              <span className="min-w-0 flex-1 truncate text-xs text-ink">
                {position.company.name}
              </span>
              <span className="num shrink-0 text-xs text-ink-faint">{position.qty}주</span>
              <span className="num shrink-0 text-xs text-ink">{formatKrw(position.valueKrw)}</span>
              {/* 손익은 색과 부호 둘 다로 알린다 — 색만으로 의미를 전달하지 않는다(AGENTS.md §6). */}
              <span
                className={
                  "num w-14 shrink-0 text-right text-xs " +
                  (position.pnlKrw === 0
                    ? "text-ink-dim"
                    : position.pnlKrw < 0
                      ? "text-neon-pink"
                      : "text-neon-emerald")
                }
              >
                {formatSignedPct(position.pnlPct)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {rest > 0 && (
        <Link href="/wallet" className="px-1 text-xs text-ink-dim transition-colors hover:text-ink">
          {rest}종목 더 보기
        </Link>
      )}
    </InsightCard>
  );
}
