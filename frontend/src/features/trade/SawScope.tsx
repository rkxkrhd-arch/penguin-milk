"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Saw } from "@/lib/saw";
import { useSawWatch } from "@/lib/useSawWatch";

/** 판정이 없는 자리의 기본값. 종목 상세 밖에서 주문 패널을 쓰면 이것이 간다. */
const NOTHING: Saw = { news: false, chart: false, volume: false, fin: false };

/** 같은 이유의 기본값. 고정 참조라 렌더마다 새 배열이 내려가지 않는다. */
const NO_TOPICS: readonly number[] = Object.freeze([]);

const SawContext = createContext<Saw>(NOTHING);

/**
 * 연 토픽 id — {@code Saw} 옆에 따로 흐른다.
 *
 * <p><b>{@code Saw} 안에 넣지 않았다.</b> 그 타입이 불리언 넷이라는 전제를 {@code SAW_ITEMS}
 * 순회와 {@code SawChecklist}, 그리고 판정 테스트가 쓰고 있다. 종류가 다른 값을 끼우면 그
 * 전제가 조용히 깨진다 — 계약의 {@code sawNewsTopicIds}가 형제 필드인 것과 같은 이유다.
 */
const SawTopicsContext = createContext<readonly number[]>(NO_TOPICS);

/**
 * 영역을 만지는 것으로 판정할 수 없는 항목을 켜는 통로. {@code null}이면 이 화면에 판정이
 * 없다는 뜻이고, 부르는 쪽은 조용히 넘어간다 — 지표 카드가 종목 상세 밖에 서도 죽지 않는다.
 */
const SawReportContext = createContext<((item: keyof Saw) => void) | null>(null);

/**
 * 확인 4항목의 클라이언트 경계 (003 FR-007 · S15P21E103-177).
 *
 * <p><b>왜 컨텍스트인가.</b> 판정하는 곳(차트·거래량·뉴스·지표)과 쓰는 곳(주문 패널)이
 * 화면의 반대편에 있고, 그 사이를 잇는 {@code StockDetailShell}은 <b>서버 컴포넌트다</b> —
 * 배치만 하는 껍데기는 서버로 남긴다({@code AGENTS.md §8}). 서버 컴포넌트는 훅을 부를 수
 * 없으므로 값을 만들어 내려보낼 수가 없다.
 *
 * <p><b>왜 패널마다 훅을 부르지 않는가.</b> 데스크톱 패널과 모바일 바는 둘 다 마운트된 채
 * 폭으로만 숨는다. 각자 부르면 같은 이벤트를 듣는 리스너가 둘이 되고, 판정도 두 벌이 된다.
 * 한 화면에 확인 상태는 하나여야 한다.
 */
export function SawScope({ companyId, children }: { companyId: number; children: ReactNode }) {
  const { saw, newsTopicIds, report } = useSawWatch(companyId);
  return (
    <SawReportContext.Provider value={report}>
      <SawContext.Provider value={saw}>
        <SawTopicsContext.Provider value={newsTopicIds}>{children}</SawTopicsContext.Provider>
      </SawContext.Provider>
    </SawReportContext.Provider>
  );
}

/**
 * 이 화면에서 지금까지 본 것.
 *
 * <p>{@link SawScope} 밖에서는 아무것도 보지 않은 값이 온다 — 던지지 않는다. 주문 패널이
 * 종목 상세 밖(검색 결과 미리보기 같은 자리)에 서게 되어도 화면이 죽으면 안 되고, 그 자리에
 * 판정할 요소가 없는 것은 사실이기도 하다.
 */
export function useSawValue(): Saw {
  return useContext(SawContext);
}

/**
 * 이 화면에서 눌러서 연 토픽의 id — 주문 요청의 {@code sawNewsTopicIds}가 된다(003 FR-007).
 *
 * <p>{@link SawScope} 밖에서는 빈 목록이다. {@link useSawValue}와 같은 이유로 던지지 않는다.
 */
export function useSawNewsTopicIds(): readonly number[] {
  return useContext(SawTopicsContext);
}

/**
 * 확인한 것을 알리는 통로 — 영역을 만지는 것으로 판정할 수 없는 항목이 쓴다.
 *
 * <p><b>{@link SawScope} 밖에서는 {@code null}이다.</b> 부르는 쪽이 {@code report?.("fin")}
 * 처럼 넘어가면 된다. 판정이 없는 자리에서 던지면 지표 카드를 다른 화면에 옮겨 놓는 순간
 * 그 화면이 죽는다.
 */
export function useSawReport(): ((item: keyof Saw) => void) | null {
  return useContext(SawReportContext);
}
