import type { NewsOverlaps } from "@/api/news";
import { formatMultiple, formatSignedPct } from "@/lib/format";
import { LinkRow } from "@/components/ui/Row";
import { companyHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";
import { InsightCard, InsightCardHeader } from "./InsightCardHeader";

type Overlap = NewsOverlaps["items"][number];

/**
 * 거래가 활발한 종목 — 뉴스와 거래량이 같이 튄 종목 (T075 · FR-024).
 *
 * **이 카드가 이 서비스의 명제를 진입 즉시 증명한다** — *"뉴스가 종목으로 이어진다"*.
 * 그전에는 종목 상세까지 들어가야 만났다.
 *
 * <p>⚠️ **화면에는 `겹침`이라는 말을 쓰지 않는다**(2026-09-08 오너 결정). 예전 제목이
 * `오늘의 겹침`이었는데, 한국어에서 실제로 쓰이지 않는 조어라 사용자가 무슨 뜻인지 알 수 없다
 * (용어집에도 정의가 없다). **`겹침`은 내부 용어로만 남는다** — 002 `OverlapCaption`,
 * 이 파일 이름, 계약의 `/api/news/overlaps`가 그것이고 전부 사용자에게 보이지 않는다.
 *
 * <p><b>제목은 거래량 쪽만 말하고, 뉴스 쪽은 바로 위 카드가 맡는다.</b> 판정은 뉴스와 거래량
 * 둘 다인데(FR-024) 제목이 반만 말하는 것이 의도다 — 제목까지 둘을 다 짊어지면 300px 열에서
 * 두 줄이 된다. 대신 위의 `관심도 높은 업종`과 짝이 되어 <b>`관심은 여기에 · 돈은 여기로`</b>를
 * 말하고, 이 카드 안에서도 행의 `토픽 N건`이 나머지 절반을 글자로 말한다.
 * <b>덜 말하는 것이지 틀리게 말하는 것이 아니다</b>: 여기 오르는 종목은 전부 실제로 거래가 활발하다.
 *
 * 판정은 002 겹침 캡션과 **같은 계산**이다(SC-010). 화면은 서버가 준 값을 그리기만 한다 —
 * 여기서 배수 기준을 다시 쓰면 같은 날 첫 화면과 종목 상세가 다른 종목을 지목한다.
 */
export function OverlapCard({ items }: { items: Overlap[] }) {
  return (
    <InsightCard>
      <InsightCardHeader title="거래가 활발한 종목" hint="오늘" />

      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.company.id}>
            <LinkRow href={companyHref(item.company.id)}>
              <span className="num shrink-0 text-xs text-ink">{item.company.code}</span>
              <span className={`num shrink-0 text-xs ${pctTone(item.changePct)}`}>
                {formatSignedPct(item.changePct)}
              </span>
              <span className="num ml-auto shrink-0 text-xs text-ink-dim">
                {/* 배수는 소수 1자리 **버림**이다 — `formatMultiple`이 그 이유를 갖는다. */}
                거래량 {formatMultiple(item.volumeRatio)} · 토픽 {item.topicCount}건
              </span>
            </LinkRow>
          </li>
        ))}
      </ul>
    </InsightCard>
  );
}
