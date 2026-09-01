import { notFound } from "next/navigation";
import { StockDetailShell } from "@/components/stock/StockDetailShell";

/**
 * 계약의 `CompanyId`는 양의 정수다. **`Number()`로 검사하면 부족하다** —
 * `1e3`·`0x10`·`012`·`+5`·`5.0`·` 5`가 모두 `Number.isInteger`를 통과해
 * 같은 종목을 가리키는 URL이 여섯 개가 되고, 각각 별개의 쿼리 캐시와 크롤 대상이 된다.
 * 표기 자체를 정규화된 10진수 하나로 제한한다.
 */
const CANONICAL_ID = /^[1-9][0-9]*$/;

/**
 * S5 종목 상세 라우트 (T010). 배치와 스켈레톤은 `StockDetailShell`이 갖는다.
 *
 * 여기서 하는 일은 경로 파라미터 검증 하나다 — 숫자가 아닌 값이 조회에 그대로 실리면
 * 백엔드에서 400·500이 나므로 라우트에서 404로 끊는다.
 */
export default async function StockDetailPage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  const { companyId } = await params;
  if (!CANONICAL_ID.test(companyId)) notFound();

  // 자릿수가 많으면 정규식은 통과하지만 Number가 정밀도를 잃는다 —
  // 그대로 조회하면 `/api/companies/100000000000000000000`가 나간다.
  const id = Number(companyId);
  if (id > Number.MAX_SAFE_INTEGER) notFound();

  return <StockDetailShell companyId={id} />;
}
