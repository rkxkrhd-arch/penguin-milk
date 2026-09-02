"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { SearchScreen } from "@/features/search/SearchScreen";

/**
 * S4 키워드 검색 라우트 — 006 US1.
 *
 * <p>`?q=`로 열리면 그 키워드로 검색된 상태로 시작한다(FR-014). 005 토픽 카드·레포트의 키워드
 * 칩과 002 종목 상세의 칩이 이 링크를 만든다 — <b>링크를 거는 쪽은 그 스펙의 파일</b>이라
 * 여기서는 받기만 한다(T035).
 *
 * <p>`?companyId=`(종목 스코프)는 US2에서 붙는다(`S15P21E103-125`) — 필터 UI가 있어야 해제할 수
 * 있는데 그게 US2이기 때문이다. 지금 받아도 풀 방법이 없어 사용자가 갇힌다.
 *
 * <p>`useSearchParams`가 Suspense 경계를 요구한다. 경계가 없으면 이 라우트 전체가 CSR로 내려간다.
 */
export default function SearchPage() {
  return (
    <Suspense fallback={null}>
      <SearchRoute />
    </Suspense>
  );
}

function SearchRoute() {
  const params = useSearchParams();
  return <SearchScreen initialQuery={params.get("q") ?? ""} />;
}
