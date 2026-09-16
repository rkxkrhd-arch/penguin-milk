import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { DataRow } from "@/components/ui/Row";
import { formatKrw, formatPct, formatSignedPct, formatUsd } from "@/lib/format";
import { industryLabel } from "@/lib/industry";
import { industryTintClass } from "@/lib/industryColor";
import { companyHref } from "@/lib/routes";
import { pctTone } from "@/lib/tone";

/**
 * 보유 종목 구획 — **S9 포트폴리오와 S10 지갑이 같은 것을 쓴다**.
 *
 * <p>두 화면이 각자 목록을 그리고 있었다. `HoldingsList`의 주석이 *"행 구성과 손익 색 규칙은
 * `WalletCard`의 `PositionRow`에 맞췄다"*고 적어 두었는데, <b>맞춰 둔 것을 유지하는 장치가
 * 없어서</b> 실제로 갈렸다 — 지갑에는 비중 열이 없었고, 포트폴리오에는 현금 행이 더 있었고,
 * 손익 퍼센트의 색 판정마저 달랐다(아래 참고). 화면 둘이 다르다는 신고가 두 번 들어온 뒤
 * 2026-09-08에 구획째 여기로 올렸다.
 *
 * <p><b>차이는 데이터가 정하는 것만 남긴다.</b> `qty`와 `priceUsd`는 지갑에서만 채워진다 —
 * 남의 포트폴리오에서 수량과 평가액이 함께 보이면 평단이 역산되고(헌법 VII · 004 FR-015),
 * 계약이 애초에 그 필드를 주지 않는다. 이 타입에서 둘이 선택 필드인 것이 그 사실의 자리다.
 *
 * <p><b>현금 행은 여기 없다.</b> 현금 비중은 위 자산 구성 막대와 그 범례가 갖는다 —
 * 한 화면에 같은 수를 두 번 쓰지 않는다. 그래서 보유가 0건이면 빈 상태 문구가 나온다.
 *
 * <p><b>자기 카드를 갖지 않는다.</b> 화면이 카드 한 장이 되면서(2026-09-08) 이 구획은 그 안의
 * 한 부분이고, 경계는 부모가 구분선으로 긋는다(005 FR-027 — 카드 안에 카드를 두지 않는다).
 *
 * <p><b>비중이 큰 것부터 세운다.</b> 서버가 준 순서는 보유 id 순이라 화면에서 아무 뜻이 없고,
 * 바로 위 자산 구성이 큰 조각부터 세우므로 순서가 어긋나면 같은 자산을 두 순서로 읽게 된다.
 */
export type HoldingRow = {
  companyId: number;
  name: string;
  /** 계약 `Industry` 코드. 라벨은 여기서 만든다 — 화면이 업종 이름을 다시 타이핑하지 않는다 */
  industry: string;
  weightPct: number;
  valueKrw: number;
  /** 보이는 퍼센트. 색도 **이 값으로** 판정한다 */
  returnPct: number;
  /** 지갑만 — 본인 지갑이라 수량을 감출 이유가 없다 */
  qty?: number;
  /** 지갑의 미국 종목만 — 현재가를 달러로 병기한다 */
  priceUsd?: number;
};

export function HoldingsSection({ rows }: { rows: readonly HoldingRow[] }) {
  // `sort`는 제자리 정렬이라 쿼리 캐시의 배열을 뒤집지 않도록 복사한 뒤 정렬한다.
  const sorted = [...rows].sort((a, b) => b.weightPct - a.weightPct);

  return (
    <section className="w-full">
      <h2 className="mb-3 text-sm font-semibold text-ink-dim">보유 종목</h2>
      {sorted.length === 0 ? (
        <EmptyState message="아직 보유한 종목이 없습니다." />
      ) : (
        <ul>
          {sorted.map((row) => (
            <Row key={row.companyId} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * <b>줄 전체가 그 종목의 상세(S5)로 간다.</b> 업종 배지를 눌렀을 때 아무 일도 일어나지 않는
 * 것이 신고의 출처인데, 배지에만 링크를 걸면 이름과 금액이 죽은 자리가 된다 — 눌리는 곳과
 * 안 눌리는 곳이 한 줄 안에 섞이면 사용자는 그 경계를 볼 수 없다.
 *
 * <p><b>퍼센트의 색은 `pctTone`이 정한다 — 보이는 값으로 판정한다</b>(`AGENTS.md §1`).
 * 지갑은 여기서 원화 손익(`pnlKrw`)의 부호로 색을 정하고 있었는데, 그러면 `-0.004%`가
 * <b>`-0.00%`로 쓰인 채 분홍</b>이 된다 — 규칙이 금지하는 바로 그 모양이다.
 *
 * <p>달러 현재가에 `DualCurrency`(§5)를 쓰지 않는다. 그 컴포넌트는 <b>같은 금액</b>을 두 통화로
 * 적는 자리(주문 패널 예상 금액)의 것이고, 이 행의 `$412.30`은 평가액이 아니라 <b>현재가</b>다.
 * 두 숫자가 같은 것의 두 표기인 양 붙으면 사용자는 `₩1,608,588 = $412.30`으로 읽는다.
 */
function Row({ row }: { row: HoldingRow }) {
  return (
    <DataRow href={companyHref(row.companyId)}>
      <span className="font-semibold text-ink">{row.name}</span>
      {/* 업종 포인트 컬러 tint (2026-09-16 · `lib/industryColor.ts`) — 업종을 가리키는 배지는 한 벌이다. */}
      <Badge tone="none" shape="rounded" className={industryTintClass(row.industry)}>
        {industryLabel(row.industry)}
      </Badge>
      <span className="num text-sm text-ink-dim">비중 {formatPct(row.weightPct)}</span>
      {row.qty !== undefined && <span className="num text-sm text-ink-dim">{row.qty}주</span>}
      <span className="num ml-auto text-sm text-ink">{formatKrw(row.valueKrw)}</span>
      <span className={`num w-20 text-right text-sm ${pctTone(row.returnPct)}`}>
        {formatSignedPct(row.returnPct)}
      </span>
      {row.priceUsd !== undefined && (
        <span className="num w-full text-right text-xs text-ink-faint">
          현재가 {formatUsd(row.priceUsd)}
        </span>
      )}
    </DataRow>
  );
}
