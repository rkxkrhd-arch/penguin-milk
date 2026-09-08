"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { SearchScreen } from "@/features/search/SearchScreen";
import { industryOrNull } from "@/lib/industry";
import { companyIdOrNull } from "@/lib/search";

/**
 * S4 키워드 검색 라우트 — 006 US1·US2.
 *
 * <p>`?q=`로 열리면 그 키워드로 검색된 상태로 시작한다(FR-014). 005 토픽 카드·레포트의 키워드
 * 칩과 002 종목 상세의 칩이 이 링크를 만든다 — <b>링크를 거는 쪽은 그 스펙의 파일</b>이라
 * 여기서는 받기만 한다(T035).
 *
 * <p>`?companyId=`는 002 종목 상세에서 진입한 <b>종목 스코프</b>(FR-014)다. US2에서 받기
 * 시작했다 — 해제 버튼이 생겼기 때문이다. 그전에는 받아도 풀 방법이 없어 사용자가 갇혔다.
 *
 * <p>`?industry=`는 002 관련 뉴스 카드의 <b>`더 보기`</b>가 싣는 업종 필터다
 * (`lib/routes.ts`의 `industryNewsHref`). 필터 바에 이미 있는 값이라 <b>진입값으로만</b>
 * 받으면 되고, 해제는 그 줄의 `전체` 칩이 맡는다.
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
  const q = params.get("q") ?? "";
  const companyId = params.get("companyId");
  const industry = params.get("industry");

  /*
    `key`가 진입값이다. App Router는 **같은 라우트에서 쿼리만 바뀌면 컴포넌트를 유지**하므로
    `useState(initialQuery)`·`useState(initialCompanyId)`는 처음 한 번만 실행된다. 그러면
    `/search?q=반도체&companyId=7`을 보다가 005 토픽 카드의 `?q=금리` 링크를 눌렀을 때
    **검색어도 종목 스코프도 그대로** 남는다 — 전체 뉴스를 보러 갔는데 이전 종목 뉴스만 보이고,
    사용자에게는 링크가 고장 난 것으로 보인다.

    링크로 들어오는 것은 새 화면이므로 상태를 물려받을 이유가 없다. `key`가 바뀌면 React가
    다시 마운트해 진입값이 초기값으로 다시 쓰인다 — prop이 바뀔 때 상태를 버리는 정석이다.
    화면 안에서 필터를 바꾸는 것은 URL을 건드리지 않으니 이 키도 바뀌지 않는다.
  */
  return (
    <SearchScreen
      key={`${q}|${companyId ?? ""}|${industry ?? ""}`}
      initialQuery={q}
      initialCompanyId={companyIdOrNull(companyId)}
      initialIndustry={industryOrNull(industry)}
    />
  );
}
