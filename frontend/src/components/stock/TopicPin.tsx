"use client";

import Link from "next/link";
import type { components } from "@/api/schema";
import { formatMonthDay } from "@/lib/format";
import { lookup } from "@/lib/lookup";
import { topicHref } from "./topicLink";

type TopicRow = components["schemas"]["TopicRow"];
type Bar = components["schemas"]["Bar"];

/**
 * 차트 위 토픽 핀 — 국가색 + `pulse-ring` (T034 · 002 FR-014 · `screens.md §2-4`).
 *
 * ### 왜 SVG 안이 아니라 HTML 오버레이인가
 *
 * 차트는 `preserveAspectRatio="none"`으로 가로만 늘린다(research.md R-06). 그 안에 `circle`을
 * 넣으면 **원이 타원으로 찌그러진다** — 선은 `vectorEffect`가 막지만 도형에는 그런 장치가 없다.
 * 급증 막대 그림자를 포기한 것과 같은 이유다.
 *
 * 핀은 오히려 HTML이 더 맞다. R-01이 커스텀 SVG를 고른 근거가 *"캔버스는 DOM이 아니라 CSS
 * 애니메이션이 걸리지 않는다"*였는데, HTML은 그보다 더 DOM이다. `pulse-ring`도 `<a>` 클릭도
 * 그냥 된다.
 *
 * ### 위치는 인라인 `style`로 준다
 *
 * ⚠️ AGENTS.md §0이 인라인 `style`을 금지한다. 다만 그 표는 **스타일**(색·간격)을 두고 한 말이고,
 * **데이터가 정하는 기하**는 클래스로 쓸 수 없다 — Tailwind 임의값 `left-[${pct}%]`는 JIT가
 * 빌드 때 문자열을 못 보므로 클래스가 생성되지 않는다.
 *
 * 레포에 같은 성격의 선례가 있다 — `features/wallet/WalletCard.tsx`가 자산 비율 바에
 * `style={{ width: `${pct}%` }}`를 쓴다(003, 2026-09-02 머지). 같은 판단을 따랐다.
 * **AGENTS.md §0에 "데이터가 정하는 기하는 예외" 한 줄을 넣자고 요청한다**(002 문서에 기록).
 */

/**
 * 국가색은 **의미색과 다른 축이다**(§2-3). 호재라고 초록으로 칠하지 않는다.
 *
 * 클래스를 문자열로 조립하지 않는다(`bg-country-${code}`) — Tailwind가 빌드 때 못 보고
 * **핀이 색 없이 나온다.** 계약 `CountryCode` enum 5개를 그대로 적어 둔다.
 */
const COUNTRY_BG: Record<string, string> = {
  kr: "bg-country-kr",
  us: "bg-country-us",
  cn: "bg-country-cn",
  jp: "bg-country-jp",
  de: "bg-country-de",
};

/** 같은 봉에 모인 토픽들. 핀 하나가 이걸 대표한다. */
export type PinGroup = {
  /** 붙은 **봉**의 날짜. 위치 계산에만 쓴다 — 라벨은 토픽 자기 날짜를 쓴다(아래 참고). */
  barDate: string;
  /** 0~100 — 차트 폭 기준 백분율. */
  leftPct: number;
  topics: TopicRow[];
};

/**
 * 토픽을 **표시 봉에 맞춰** 묶는다 (FR-014).
 *
 * 토픽 날짜가 거래일이 아닐 수 있다 — 백엔드가 구간을 정할 때 *"시세가 없으면 달력으로
 * 폴백"*하기 때문이다(`CompanyTopicService`). 그래서 **그 날짜 이후 첫 거래일**에 붙인다:
 * 일요일 뉴스는 월요일 장에 반영되므로 앞이 아니라 뒤로 미는 것이 맞다. 마지막 봉보다 뒤면
 * 마지막 봉에 붙인다.
 *
 * **같은 날 여러 건이면 핀 하나 + 건수**다(FR-014). 겹쳐 그리면 3건이 1건처럼 보이고,
 * 클릭 대상이 맨 위 하나로 가려진다.
 *
 * 봉 **인덱스**로 묶는다 — 날짜로 묶고 나중에 `findIndex`로 인덱스를 되찾으면 이미 알고 있던
 * 값을 O(봉) 스캔으로 다시 구하는 셈이다.
 */
export function groupTopicsByBar(topics: readonly TopicRow[], bars: readonly Bar[]): PinGroup[] {
  if (bars.length === 0) return [];

  const byBarIndex = new Map<number, TopicRow[]>();

  for (const topic of topics) {
    // 봉은 날짜 오름차순이다(`PriceWindow.build`가 정렬해 내려준다).
    let index = bars.findIndex((b) => b.date >= topic.date);
    if (index === -1) index = bars.length - 1;

    const list = byBarIndex.get(index);
    if (list) list.push(topic);
    else byBarIndex.set(index, [topic]);
  }

  return [...byBarIndex.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, group]) => ({
      barDate: bars[index].date,
      // `xAt`과 같은 계산이다 — 봉 개수로 균등 분할한 뒤 백분율로 바꾼다.
      leftPct: bars.length <= 1 ? 50 : (index / (bars.length - 1)) * 100,
      topics: group,
    }));
}

/**
 * 핀 레인 — 차트 위에 겹쳐 놓는다. 부모가 `relative`여야 한다.
 *
 * `pointer-events-none`을 레인에 걸고 핀에만 `auto`를 준다(AGENTS.md §7) — 레인이 차트 전체를
 * 덮으므로 그러지 않으면 차트 영역의 클릭·텍스트 선택을 전부 막는다.
 *
 * **키프레임 `<style>`은 여기 한 번만 둔다.** 처음에는 핀 안에 있었는데, 그러면 토픽이 30건인
 * `1Y` 구간에서 같은 `<style>`이 30개 삽입되고 기간을 바꿀 때마다 전부 다시 파싱된다
 * (React 19는 `precedence` 없는 `<style>`을 hoist·dedupe하지 않는다).
 * 003 `CutInLayer`도 단일 래퍼 div에 한 번 넣는다 — 그 선례가 원래 이 모양이었다.
 */
export function TopicPinLane({ groups }: { groups: readonly PinGroup[] }) {
  if (groups.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-6">
      {/*
       * `pulse-ring` 키프레임은 `screens.md §2-8`이 이름까지 정해 둔 공용 애니메이션인데
       * **`globals.css`에 없다**(§2-8이 정한 9개 중 하나도 없다). 003이 `CutInLayer.tsx`에서
       * `penguin-cut-in`을 컴포넌트 안 `<style>`로 정의한 관례를 따랐다 — 공유 파일을 002가
       * 건드리지 않기 위해서다.
       *
       * 접두사 `penguin-`도 그 관례다. 키프레임 이름은 전역이라, 005 지구본 국가 마커가
       * 같은 이름으로 자기 것을 정의하면 **나중에 로드된 쪽이 이긴다.**
       * 두 번째 소비처가 생기면 `globals.css`로 올린다(002 문서에 기록 · 요청 ⑪).
       */}
      <style>{`
        @keyframes penguin-pulse-ring {
          0%   { transform: scale(1);   opacity: 0.55; }
          70%  { transform: scale(2.4); opacity: 0; }
          100% { transform: scale(2.4); opacity: 0; }
        }
        .penguin-pulse-ring { animation: penguin-pulse-ring 2s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .penguin-pulse-ring { animation: none; opacity: 0.55; }
        }
      `}</style>

      {groups.map((group) => (
        <TopicPin key={group.barDate} group={group} />
      ))}
    </div>
  );
}

function TopicPin({ group }: { group: PinGroup }) {
  const target = group.topics[0];
  const count = group.topics.length;

  return (
    <Link
      href={topicHref(target.id)}
      aria-label={pinLabel(group)}
      title={pinLabel(group)}
      /*
       * `left`만 인라인이다 — 나머지 스타일은 전부 클래스다.
       * `-translate-x-1/2`로 중심을 맞춘다: 그러지 않으면 핀이 날짜보다 오른쪽에 선다.
       */
      style={{ left: `${group.leftPct}%` }}
      className="pointer-events-auto absolute top-0 -translate-x-1/2"
    >
      <span className="relative flex size-3 items-center justify-center">
        {/* pulse-ring — §2-4는 핀에 `pulse-ring` @55%를 요구한다 */}
        <span className={`penguin-pulse-ring absolute inset-0 rounded-full ${pinColor(group)}`} />
        <span className={`relative size-2 rounded-full ${pinColor(group)}`} />
        {count > 1 && (
          <span className="num absolute -top-1 left-3 text-xs leading-none text-ink-dim">
            {count}
          </span>
        )}
      </span>
    </Link>
  );
}

/**
 * 여러 건이 섞였을 때 **한 국가를 주장하지 않는다.**
 *
 * §2-3이 국가색을 *"의미색과 별도 축"*인 **식별** 수단으로 정했다. 미국 토픽과 중국 토픽이
 * 같은 봉에 걸렸는데 `topics[0]`의 색을 쓰면 핀이 "이 날은 미국 뉴스"라고 거짓을 말한다.
 * 모르는 값·섞인 값에 식별색을 칠하지 않는 것이 §2-2의 정신과도 같다.
 *
 * ⚠️ `screens.md S5`는 *"같은 날 여러 건이면 핀 1개 + 건수"*까지만 정하고 **섞인 국가의 색을
 * 정하지 않았다.** 중립(`ink-dim`)으로 뒀고 정정 요청을 기록했다(`contracts/README.md §2-5`).
 */
function pinColor(group: PinGroup): string {
  const codes = new Set(group.topics.map((t) => t.country.code));
  if (codes.size > 1) return "bg-ink-dim";
  return lookup(COUNTRY_BG, group.topics[0].country.code, "bg-ink-dim");
}

/**
 * 라벨은 **토픽 자기 날짜**를 쓴다 — 붙은 봉 날짜가 아니다.
 *
 * 일요일(8/2) 토픽은 위치상 월요일(8/3) 봉에 붙는다. 라벨까지 봉 날짜로 쓰면 같은 토픽이
 * 핀에서는 `8/3`, 아래 관련 뉴스 행에서는 `8/2`로 나와 **한 화면에 두 날짜**가 생긴다.
 * 위치는 스냅이 맞고 날짜는 데이터가 맞다.
 *
 * 여러 건이면 건수를 말하고, 국가가 섞였으면 국가를 다 적는다 — 색이 중립이 되므로
 * 어느 나라들인지는 글자가 말해야 한다(AGENTS.md §6 — 색만으로 전달하지 않는다).
 */
function pinLabel(group: PinGroup): string {
  const [first] = group.topics;
  if (group.topics.length === 1) {
    return `${formatMonthDay(first.date)} ${first.country.name} · ${first.title}`;
  }

  const names = [...new Set(group.topics.map((t) => t.country.name))].join("·");
  const dates = [...new Set(group.topics.map((t) => formatMonthDay(t.date)))].join("·");
  return `${dates} ${names} 토픽 ${group.topics.length}건`;
}
