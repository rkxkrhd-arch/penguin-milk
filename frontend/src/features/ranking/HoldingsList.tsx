"use client";

import type { Holding } from "@/api/ranking";
import { Badge } from "@/components/ui/Badge";
import { DataRow } from "@/components/ui/Row";
import { SectionCard } from "@/components/ui/Surface";
import { formatKrw, formatPct, formatSignedPct } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { pctTone } from "@/lib/tone";

/**
 * S9 보유 종목 — 비중·수익률·평가액 (FR-014·015).
 *
 * <p><b>수량 열이 없는 것이 이 목록의 요점이다.</b> 003 지갑(S10 `WalletCard`)은 같은 모양에
 * `{qty}주`와 현재가가 더 있는데, 그건 본인 지갑이라 정당하다. 남의 포트폴리오에서 수량과
 * 평가액이 함께 보이면 평단이 역산된다(헌법 VII). 서버가 애초에 안 보내고, 그래서 여기에
 * 그릴 것도 없다 — 응답 타입에 필드가 없으므로 실수로 그릴 수도 없다.
 *
 * <p>행 구성과 손익 색 규칙은 {@code WalletCard}의 `PositionRow`에 맞췄다. 같은 사람의 같은
 * 보유가 두 화면에서 다른 모양이면 어느 쪽이 맞는지 사용자가 판단해야 한다.
 *
 * <p><b>현금을 마지막 행으로 둔다.</b> 현금 비중은 서버가 따로 주는 값이지만(총자산 기준 나눗셈)
 * 화면에서는 종목과 나란히 있어야 "이 사람은 절반을 현금으로 들고 있다"가 한눈에 읽힌다.
 * 보유가 하나도 없으면 이 행만 남는다 — 빈 목록 문구를 따로 두지 않은 이유다.
 */
export function HoldingsList({
  holdings,
  cashRatioPct,
}: {
  holdings: Holding[];
  /** 계약이 주는 것은 비중뿐이다 — 남의 현금 **금액**은 보여 주지 않는다(FR-015) */
  cashRatioPct: number;
}) {
  return (
    <SectionCard title="보유 종목">
      <ul>
        {holdings.map((holding) => (
          <HoldingRow key={holding.company.id} holding={holding} />
        ))}

        <DataRow divider="top">
          <span className="font-semibold text-ink">현금</span>
          <span className="num ml-auto text-sm text-ink-faint">비중 {formatPct(cashRatioPct)}</span>
        </DataRow>
      </ul>
    </SectionCard>
  );
}

function HoldingRow({ holding }: { holding: Holding }) {
  return (
    <DataRow>
      <span className="font-semibold text-ink">{holding.company.name}</span>
      <Badge tone="outline" shape="rounded">
        {industryLabel(holding.company.industry)}
      </Badge>
      <span className="num text-sm text-ink-dim">비중 {formatPct(holding.weightPct)}</span>
      <span className="num ml-auto text-sm text-ink">{formatKrw(holding.valueKrw)}</span>
      <span className={`num w-20 text-right text-sm ${pctTone(holding.returnPct)}`}>
        {formatSignedPct(holding.returnPct)}
      </span>
    </DataRow>
  );
}
