import Link from "next/link";
import type { TopicReport } from "@/api/news";

type Impacted = TopicReport["companies"][number];

/**
 * 영향 종목 칩 (T057 · FR-016 · SC-006).
 *
 * ⚠️ **`representative`가 이 컴포넌트의 존재 이유다.** 직접 영향 종목과 업종 대표 종목은
 * 완전히 다른 말인데 화면에서는 둘 다 칩 하나로 보인다 —
 *
 * - `representative: false` → *"이 뉴스가 이 종목을 직접 가리켰다"*
 * - `representative: true` → *"직접 가리킨 종목이 없어서 같은 업종 종목을 보여준다"*
 *
 * 후자를 전자로 오해하면 사용자는 없는 근거로 매수한다. 그래서 **눈에 보이는 표시**를 단다.
 */
export function AffectedStockChip({ item }: { item: Impacted }) {
  const change = item.changePct;
  const company = item.company;

  return (
    <Link
      href={`/stocks/${company.id}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-glass-border bg-void-2 px-2.5 py-1 text-xs transition-colors hover:border-neon-blue"
    >
      {item.representative && (
        // 배지 하나로 끝낸다. 툴팁이나 각주에 숨기면 아무도 안 읽는다.
        <span className="rounded-full bg-void px-1.5 py-0.5 text-[10px] leading-none text-ink-faint">
          업종 대표
        </span>
      )}
      <span className="text-ink">{company.name}</span>
      {/*
        `changePct`가 `null`이면 그 요소만 생략한다 — 0%로 그리면
        "오늘 안 움직였다"가 되는데 사실은 자료가 없는 것이다.
      */}
      {change !== null && change !== undefined && (
        <span className={"num " + (change < 0 ? "text-neon-pink" : "text-neon-emerald")}>
          {change >= 0 ? "+" : ""}
          {change.toFixed(2)}%
        </span>
      )}
    </Link>
  );
}
