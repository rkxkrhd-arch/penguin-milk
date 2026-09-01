/** 종목 상세 — 002가 채운다. 지금은 라우트 자리만. */
export default async function StockDetailPage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  const { companyId } = await params;
  return <h1 className="font-display text-2xl font-bold">종목 상세 #{companyId}</h1>;
}
