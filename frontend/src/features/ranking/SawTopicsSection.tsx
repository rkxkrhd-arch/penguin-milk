import { ExternalLink } from "lucide-react";
import type { Portfolio } from "@/api/ranking";
import { EmptyState } from "@/components/ui/EmptyState";
import { topicTitle } from "@/components/stock/TopicRow";
import { formatMonthDay } from "@/lib/format";
import { topicHref } from "@/lib/routes";

/** 비어 있을 때 — 목록 자리라 `—`를 쓰지 않는다(FR-027). */
export const NO_SAW_TOPICS = "아직 기록이 없습니다";

/**
 * 주문 전에 연 뉴스 (FR-027).
 *
 * <p><b>타인 열람에도 보이는 것이 이 구획의 목적이다.</b> 확인율 퍼센트는 "몇 개를 봤나"까지만
 * 말하고 그 수가 무엇에서 나왔는지는 말하지 않는다. 이 목록이 있어야 `저 사람은 사기 전에
 * 이런 것을 읽는다`가 읽힌다 — 수익률만으로 줄을 세우면 몰빵과 도박이 이긴다는 주장
 * (`spec/plan.md §8-2`)이 여기서 근거를 갖는다.
 *
 * <p>⚠️ <b>주문을 달지 않는다.</b> 체결 시각·종목·수량이 함께 붙으면 개별 체결 이력이 되어
 * FR-015와 헌법 VII를 깬다. 그래서 이 구획은 <b>"이 매수는 이 기사 때문"을 답하지 않는다</b> —
 * 그 짝은 본인 주문 목록의 펼침(FR-024)에만 있다. 여기에 종목이나 금액을 덧붙이고 싶어지면
 * 그 선을 넘는 것이다.
 *
 * <p>날짜는 <b>토픽의 날짜</b>이지 주문 시각이 아니다. 그 기사가 언제 것인지만 말한다.
 *
 * <p><b>자기 카드를 갖지 않는다.</b> 화면이 카드 한 장이 되면서(2026-09-08) 이 구획도 그 안의
 * 한 부분이고, 경계는 부모가 구분선으로 긋는다(005 FR-027 — 카드 안에 카드를 두지 않는다).
 * {@code HoldingsSection}과 같은 이유이고 같은 모양이다.
 */
export function SawTopicsSection({ topics }: { topics: Portfolio["sawTopics"] }) {
  return (
    <section className="w-full">
      <h2 className="mb-3 text-sm font-semibold text-ink-dim">주문 전에 연 뉴스</h2>
      {topics.length === 0 ? (
        <EmptyState message={NO_SAW_TOPICS} />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {topics.map((topic) => (
            <li key={topic.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <a
                href={topicHref(topic.id)}
                className="min-w-0 text-ink hover:text-neon-blue hover:underline"
              >
                {topicTitle(topic)}
                <ExternalLink aria-hidden className="ml-1 inline size-3 shrink-0 align-[-1px]" />
              </a>
              <span className="num text-xs text-ink-faint">{formatMonthDay(topic.date)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
