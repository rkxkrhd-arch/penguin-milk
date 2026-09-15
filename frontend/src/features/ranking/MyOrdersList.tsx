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
import { formatMetricValue, formatMonthDay, formatSignedPct } from "@/lib/format";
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
  metricsHeading: "체결 당시 지표",
  /**
   * V5 이전 주문 — 그때 값을 남길 방법이 없었다. `sawNewsTopics`의 `기록 이전 주문입니다`와
   * 갈라 적는다. 두 컬럼이 들어온 시점이 달라서, 토픽은 있는데 지표는 없는 주문 구간이 있다.
   */
  metricsBeforeRecording: "체결 당시 지표는 기록 이전입니다",
  /** 기록은 했는데 그 종목에 자료가 없었다. 0으로 채우지 않는다(헌법 II). */
  metricsNone: "그때 지표 자료가 없던 종목입니다",
  /** PER 음수 — 종목 상세와 같은 규약이다(002 FR-023). */
  metricLoss: "적자",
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
    /*
     * 아무것도 안 보고 산 주문에도 **체결 당시 지표는 붙인다.** 그 줄이 답하는 것이 다르기
     * 때문이다 — 위 문장은 `무엇을 봤나`이고 지표는 `그때 무엇이었나`다. 오히려 아무것도 안
     * 보고 산 주문에서 그 수가 가장 할 말이 많다.
     */
    return (
      <div className="flex flex-col gap-2">
        <p>{EVIDENCE_COPY.sawNothing}</p>
        <MetricsLine metrics={order.metrics} />
      </div>
    );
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

      {/*
        ⚠️ 위 넷과 **묻는 것이 다르다.** 넷은 `무엇을 봤나`이고 이 줄은 `그때 무엇이었나`다.
        그래서 `재무 ✗`인 주문에도 나온다 — 안 보고 샀다는 사실과 그때 PER이 얼마였나는
        서로 다른 사실이고, 둘을 함께 놓는 것이 이 펼침이 하려는 말이다.
      */}
      <MetricsLine metrics={order.metrics} />
    </dl>
  );
}

/**
 * 체결 당시 PER·PBR (003 FR-030 · 004 FR-029, V5).
 *
 * <p><b>업종 평균을 옆에 두지 않는다.</b> 과거 업종 평균은 뷰라 남아 있지 않고, 지금 평균을
 * 가져다 붙이면 <b>시점이 다른 두 수가 한 줄에 서게 된다</b> — `체결 당시 PER 8.0 · 업종 12.4`는
 * 8.0이 그때 것이고 12.4가 지금 것이라는 사실을 감춘다. 값만 적고 해석은 읽는 사람에게 맡긴다.
 *
 * <p>⚠️ <b>헌법 II와 부딪힌다</b>(S15P21E103-240). 원칙 II는 *"3급 숫자는 업종 평균 없이
 * 표시하지 않는다"*이고 PER·PBR이 그 3급에 열거되어 있다. 이 화면을 그대로 둘지, 업종 평균을
 * 함께 저장할지, 원칙 II에 예외를 둘지는 <b>아직 정해지지 않았다.</b> 머지 전에 결론이 필요하다.
 *
 * <p><b>세 상태를 다르게 적는다.</b> `metrics`가 없으면 V5 이전 주문이라 기록할 방법이 없었고,
 * 값이 {@code null}이면 그때 그 종목의 자료가 없었다. 셋을 한 문구로 뭉개면 모르는 것이
 * "없었다"로 단언된다.
 */
function MetricsLine({ metrics }: { metrics: MyOrder["metrics"] }) {
  if (metrics === null || metrics === undefined) {
    return (
      <div>
        <dt className="text-ink-faint">{EVIDENCE_COPY.metricsHeading}</dt>
        <dd className="text-ink-dim">{EVIDENCE_COPY.metricsBeforeRecording}</dd>
      </div>
    );
  }

  const { per, pbr } = metrics;
  if (per === null && pbr === null) {
    return (
      <div>
        <dt className="text-ink-faint">{EVIDENCE_COPY.metricsHeading}</dt>
        <dd className="text-ink-dim">{EVIDENCE_COPY.metricsNone}</dd>
      </div>
    );
  }

  return (
    <div>
      <dt className="text-ink-faint">{EVIDENCE_COPY.metricsHeading}</dt>
      <dd className="num text-ink">
        {/* 지표 하나가 결손이어도 나머지는 적는다 — 있는 것을 감출 이유가 없다. */}
        PER {per === null ? NO_METRIC : per < 0 ? EVIDENCE_COPY.metricLoss : formatMetricValue(per)}
        {" · "}
        PBR {pbr === null ? NO_METRIC : formatMetricValue(pbr)}
      </dd>
    </div>
  );
}

/** 결손 자리 — 종목 상세의 참고 지표와 같은 글자다(002 FR-023). */
const NO_METRIC = "—";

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
