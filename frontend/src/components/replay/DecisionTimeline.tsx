import type { ReplayTimelineWeek } from "@/api/replay";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionCard } from "@/components/ui/Surface";
import { price, won } from "@/features/trade/format";

/** FR-047이 만들어 내는 새 학습 재료 — 열람과 매매의 차집합. 문구는 스펙 그대로다. */
export const SAW_BUT_DID_NOT_TRADE = "이 주에는 토픽을 보고도 매매하지 않았습니다";

/**
 * 주차별 판단 이력 (009 FR-047 · S83).
 *
 * <p>몇 주차에 무엇을 보고 무엇을 사고팔았는지가 눈에 보여야 한다. 열람은 `replay_week_view`,
 * 매매는 `orders.replay_week`에서 오고, **둘의 차집합**(`sawButDidNotTrade`)은 서버가 판정해 싣는다 —
 * 화면이 두 배열을 견줘 다시 계산하지 않는다. 서버가 "봤다"고 세는 기준(같은 토픽은 한 번)을
 * 화면이 모르기 때문이다.
 *
 * <p>순서는 서버가 준 대로다(주차 오름차순). 되돌리는 조작은 여기에도 없다 — 이력은 읽기만 한다.
 */
export function DecisionTimeline({ timeline }: { timeline: readonly ReplayTimelineWeek[] }) {
  return (
    <SectionCard title="주차별 판단 이력">
      {timeline.length === 0 ? (
        <EmptyState message="진행한 주차가 없습니다" />
      ) : (
        <ol className="flex flex-col gap-4">
          {timeline.map((week) => (
            <li key={week.weekNo} className="border-b border-line-faint/30 pb-4 last:border-0 last:pb-0">
              <h3 className="num text-sm font-semibold text-ink">
                {week.weekNo}주차 <span className="font-normal text-ink-faint">· {week.weekEndOn}</span>
              </h3>

              {week.viewedTopics.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs text-ink-faint">열어 본 토픽</p>
                  <ul className="mt-1 flex flex-col gap-0.5 text-sm text-ink-dim">
                    {week.viewedTopics.map((topic) => (
                      <li key={topic.id} className="flex items-baseline gap-2">
                        <span className="num text-xs text-ink-faint">{topic.occurredOn}</span>
                        {/* 제목이 없는 토픽(뒤에 지워졌거나 아직 안 채워진 것)은 번호로 남긴다 — 빈 줄을 두지 않는다 */}
                        <span>{topic.title ?? `토픽 #${topic.id}`}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {week.orders.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs text-ink-faint">매매</p>
                  <ul className="mt-1 flex flex-col gap-0.5 text-sm">
                    {week.orders.map((order) => (
                      <li key={order.orderId} className="flex flex-wrap items-baseline gap-2">
                        <Badge tone={order.side === "buy" ? "up" : "down"}>
                          {order.side === "buy" ? "매수" : "매도"}
                        </Badge>
                        <span className="text-ink">{order.company.name}</span>
                        <span className="num text-ink-dim">
                          {order.qty}주 × {price(order.priceLocal, order.company.currency)}
                        </span>
                        <span className="num ml-auto text-ink-dim">{won(order.amountKrw)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {week.sawButDidNotTrade && (
                <p className="mt-2 text-sm text-ink-dim">{SAW_BUT_DID_NOT_TRADE}</p>
              )}

              {week.viewedTopics.length === 0 && week.orders.length === 0 && (
                <p className="mt-2 text-sm text-ink-faint">열어 본 토픽도 매매도 없습니다</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
