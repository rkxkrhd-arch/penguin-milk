"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import type { MyOrder } from "@/api/ranking";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { DataRow } from "@/components/ui/Row";
import { SawChecklist } from "@/components/ui/SawChecklist";
import { SectionCard } from "@/components/ui/Surface";
import { topicTitle } from "@/components/stock/TopicRow";
import { formatMonthDay, formatSignedPct } from "@/lib/format";
import { topicHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

/**
 * 펼침 안의 문구 — **한곳에서만 적는다.** 테스트가 이 상수를 그대로 단언하므로 문구가 바뀌면
 * 스펙과 코드 중 하나만 고쳐지는 일이 없다(`RelatedNewsList`의 `NO_RELATED_NEWS`와 같은 방식).
 */
export const EVIDENCE_COPY = {
  open: "무엇을 보고 샀나",
  close: "접기",
  /** 003 FR-007 이전 주문 — 기록할 방법이 없었다. 빈 목록과 다른 사실이다. */
  beforeRecording: "기록 이전 주문입니다",
  /** 넷 다 꺼진 주문. 비어 있음 자체가 이 화면이 하려는 말이라 문장으로 적는다. */
  sawNothing: "아무것도 확인하지 않고 주문했습니다",
  newsHeading: "연 뉴스",
  /** `뉴스 ✓`인데 연 토픽이 없다 — 목록을 스크롤만 한 경우다(003 Assumptions). */
  newsScrolledOnly: "목록을 훑었습니다 · 기사는 열지 않았습니다",
  newsNone: "뉴스를 보지 않았습니다",
  chartSeen: "차트를 확인했습니다",
  chartNone: "차트를 보지 않았습니다",
  volumeSeen: "거래량을 확인했습니다",
  volumeNone: "거래량을 보지 않았습니다",
  finSeen: "지표를 확인했습니다",
  finNone: "지표를 열어 보지 않았습니다",
} as const;

/**
 * 내 주문 목록 (FR-020·024, `spec/screens.md` 성적표).
 *
 * <p><b>확인 체크리스트가 주문마다 붙는 것이 이 목록의 요점이다.</b> "무엇을 보고 샀나"가
 * 주문 옆에 남아 있어야 성적표의 확인율이 추상적인 수가 아니라 자기 기록으로 읽힌다.
 *
 * <p><b>체크리스트는 ✓✗까지만 말한다.</b> 그 아래를 펼치면 연 뉴스의 제목과 링크가 나온다
 * (FR-024) — 확인율이 "몇 개"라면 펼침은 "무엇"이다.
 *
 * <p><b>채점 대기를 0%로 쓰지 않는다.</b> 아직 T+1 종가가 없다는 것과 성과가 0이라는 것은
 * 다르고, 사용자가 그 둘을 구분할 수 있어야 한다.
 */
export function MyOrdersList({
  orders,
  hasMore,
  onMore,
  isLoadingMore = false,
}: {
  orders: MyOrder[];
  hasMore: boolean;
  onMore: () => void;
  isLoadingMore?: boolean;
}) {
  return (
    <SectionCard title="내 주문">
      {orders.length === 0 ? (
        <EmptyState message="아직 주문이 없어요" />
      ) : (
        <ul>
          {orders.map((order) => (
            <OrderRow key={order.orderId} order={order} />
          ))}
        </ul>
      )}

      {hasMore && (
        <Button
          variant="outline"
          fullWidth
          onClick={onMore}
          disabled={isLoadingMore}
          className="mt-3"
        >
          더 보기
        </Button>
      )}
    </SectionCard>
  );
}

function OrderRow({ order }: { order: MyOrder }) {
  const sell = order.side === "sell";
  /*
   * **기본은 접힘이다.** 목록은 `더 보기`로 스무 줄씩 자라는데 전부 펼쳐 두면 주문 사이를
   * 눈으로 훑을 수가 없다. 펼침은 한 건을 들여다보려고 여는 것이다.
   */
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <DataRow>
      <span className="num text-xs text-ink-faint">{shortDate(order.executedAt)}</span>
      <span className="font-semibold text-ink">{order.company.name}</span>
      <span className={`text-sm ${sell ? "text-neon-blue" : "text-neon-pink"}`}>
        {sell ? "매도" : "매수"}
      </span>
      <span className="num text-sm text-ink-dim">
        {order.qty}주 @ {order.priceLocal.toLocaleString()}
      </span>

      <span className="ml-auto num text-sm">
        {order.t1.status === "scored" && order.t1.returnPct !== null ? (
          <span className={pctTone(order.t1.returnPct)}>{formatSignedPct(order.t1.returnPct)}</span>
        ) : (
          <span className="text-ink-dim">채점 대기</span>
        )}
      </span>

      <SawChecklist saw={order.saw} className="w-full" />

      {/*
        여는 장치는 **체크리스트 옆의 버튼 하나**다. 줄 전체를 누르게 하면 `DataRow`의 링크
        변형과 같은 모양이 되어, 어떤 줄은 종목으로 가고 어떤 줄은 펼쳐지는 것을 눈으로 가릴 수
        없다. `aria-expanded`·`aria-controls`가 그 관계를 보조기기에 말한다.
      */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex items-center gap-1 rounded-lg text-xs text-ink-dim transition-colors hover:text-ink"
      >
        {open ? (
          <ChevronUp aria-hidden className="size-3" />
        ) : (
          <ChevronDown aria-hidden className="size-3" />
        )}
        {open ? EVIDENCE_COPY.close : EVIDENCE_COPY.open}
      </button>

      {open && (
        <div
          id={panelId}
          className="w-full border-l border-line-faint/40 pl-3 text-xs text-ink-dim"
        >
          <Evidence order={order} />
        </div>
      )}
    </DataRow>
  );
}

/**
 * 그 주문에서 무엇을 봤나 (FR-024).
 *
 * <p><b>안 본 항목도 줄을 남긴다.</b> 빠진 자리는 세어 봐야 알지만 문장은 그대로 읽힌다 —
 * "거래량을 보지 않았습니다"가 이 화면이 하려는 말의 절반이다.
 */
function Evidence({ order }: { order: MyOrder }) {
  const topics = order.sawNewsTopics;

  /*
   * **`null`과 빈 배열은 다르다.** `null`은 003 FR-007 이전에 체결되어 기록할 방법이 없던
   * 주문이고, 빈 배열은 목록을 훑기만 한 주문이다. 앞의 것에 네 줄을 그리면 "보지 않았다"를
   * 단언하게 되는데, 사실은 **모른다**.
   */
  if (topics === null || topics === undefined) {
    return <p>{EVIDENCE_COPY.beforeRecording}</p>;
  }

  const { news, chart, volume, fin } = order.saw;
  if (!news && !chart && !volume && !fin) {
    return <p>{EVIDENCE_COPY.sawNothing}</p>;
  }

  return (
    <dl className="flex flex-col gap-2">
      <div>
        <dt className="text-ink-faint">{EVIDENCE_COPY.newsHeading}</dt>
        <dd>
          {topics.length > 0 ? (
            <ul className="mt-0.5 flex flex-col gap-0.5">
              {topics.map((topic) => (
                <li key={topic.id}>
                  {/*
                    토픽 레포트로 간다 — 사용자가 연 것이 그 화면이다. 매체 이름을 적지 않는
                    것도 같은 이유다: 토픽은 기사 여럿을 묶은 것이라 매체를 적으면 그 기사
                    하나를 읽은 것이 된다(FR-024).
                  */}
                  <a
                    href={topicHref(topic.id)}
                    className="inline-flex items-baseline gap-1 text-ink hover:underline"
                  >
                    {topicTitle(topic)}
                    <ExternalLink aria-hidden className="size-3 shrink-0 self-center" />
                  </a>
                  <span className="num ml-1.5 text-ink-faint">{formatMonthDay(topic.date)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{news ? EVIDENCE_COPY.newsScrolledOnly : EVIDENCE_COPY.newsNone}</p>
          )}
        </dd>
      </div>

      {/*
        나머지 셋은 **남길 정체가 없다.** 차트에는 누를 항목이, 거래량에는 열어 볼 값이 없다.
        그래서 확인 여부를 문장으로만 적는다 — 이번 범위는 뉴스 하나다(003 FR-007).
      */}
      <Line label="차트" seen={chart} yes={EVIDENCE_COPY.chartSeen} no={EVIDENCE_COPY.chartNone} />
      <Line
        label="거래량"
        seen={volume}
        yes={EVIDENCE_COPY.volumeSeen}
        no={EVIDENCE_COPY.volumeNone}
      />
      <Line label="재무" seen={fin} yes={EVIDENCE_COPY.finSeen} no={EVIDENCE_COPY.finNone} />
    </dl>
  );
}

function Line({
  label,
  seen,
  yes,
  no,
}: {
  label: string;
  seen: boolean;
  yes: string;
  no: string;
}) {
  return (
    <div>
      <dt className="text-ink-faint">{label}</dt>
      <dd className={seen ? "text-ink" : ""}>{seen ? yes : no}</dd>
    </div>
  );
}

/** `2026-09-02T…` → `9/2`. 목록 안에서 연도는 잡음이다. */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
