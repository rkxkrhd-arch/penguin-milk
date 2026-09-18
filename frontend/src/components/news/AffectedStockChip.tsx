import type { TopicReport } from "@/api/news";
import { Badge } from "@/components/ui/Badge";
import { ChipLink } from "@/components/ui/Chip";
import { formatSignedPct } from "@/lib/format";
import { companyHref, replayCompanyHref, type ReplayLinkContext } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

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
export function AffectedStockChip({
  item,
  replay = null,
}: {
  item: Impacted;
  /**
   * 세션 안에서 열렸으면 그 주차 화면의 시세 목록으로 간다(009 FR-052).
   *
   * <p>현 시점 종목 화면으로 나가면 `3주차 · 2020-06-20 기준` 배지를 보다가 2026년 시세를
   * 보게 된다. 그 화면에 기준 시점을 실어 보내지 않은 이유는 `replayCompanyHref`에 있다.
   */
  replay?: ReplayLinkContext | null;
}) {
  const change = item.changePct;
  const company = item.company;

  return (
    <ChipLink
      href={replay ? replayCompanyHref(replay, company.id) : companyHref(company.id)}
      size="md"
      idle="filled"
      className="gap-1.5"
    >
      {item.representative && (
        // 배지 하나로 끝낸다. 툴팁이나 각주에 숨기면 아무도 안 읽는다.
        <Badge tone="nested">업종 대표</Badge>
      )}
      <span className="text-ink">{company.name}</span>
      {/*
        `changePct`가 `null`이면 그 요소만 생략한다 — 0%로 그리면
        "오늘 안 움직였다"가 되는데 사실은 자료가 없는 것이다.
      */}
      {change !== null && change !== undefined && (
        <span className={`num ${pctTone(change)}`}>{formatSignedPct(change)}</span>
      )}
    </ChipLink>
  );
}
