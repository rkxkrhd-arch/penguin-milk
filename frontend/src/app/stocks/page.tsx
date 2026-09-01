"use client";

import Link from "next/link";
import { AreaState } from "@/components/stock/AreaState";
import { Skeleton } from "@/components/stock/Skeleton";
import { useScreener } from "@/lib/stocks";

/**
 * S6 스크리너 라우트 (T010 — 껍데기·상태 처리까지).
 *
 * **본문 표는 `-9` 골격의 잔존물이다.** `-9` 완료 조건이 *"`/stocks`에 목 종목 48개"*라
 * 지우면 그 조건이 깨진다. 업종·시장·정렬 탭(T044)과 카드 그리드(T045·T046)가 오면
 * 표째로 교체된다 — 그때 스켈레톤도 카드 모양으로 함께 바꾼다.
 *
 * 이번에 바뀐 것은 데이터 계층이다:
 *  - `useEffect` + `useState` 직접 조회 → `useScreener()`(TanStack Query) — AGENTS.md §0
 *  - 오류를 본문에 직접 쓰던 문구 → `AreaState`(001 `RetryCard`) — FR-028·029
 *
 * ⚠️ **빈 상태를 두지 않았다.** `spec/screens.md §7`이 정한 빈 상태는 토픽 0건·관련 뉴스
 * 0건·재무 없음뿐이고 **스크리너 결과 0건 문구는 없다.** 없는 문구를 여기서 만들면
 * 헌법 I 위반이다. 지금은 `0종목`이 그대로 보이는 것으로 정직하고, 필요하면 T046에서
 * 스펙 정정을 먼저 요청한다.
 */
export default function StocksPage() {
  const { data, isPending, error, refetch } = useScreener();

  return (
    <section>
      <h1 className="font-display text-2xl font-bold">주식 거래소</h1>

      {/* 업종·시장·정렬 탭 자리 — T044. 요약 줄(`업종 · N종목 · 업종 평균 ±x.x%`)은 T046. */}

      <AreaState
        isPending={isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => refetch()}
        skeleton={<ScreenerSkeleton />}
      >
        <p className="num mt-2 text-xs text-ink-faint">{data?.count ?? 0}종목</p>
        <table className="mt-4 w-full text-left">
          <thead>
            <tr className="text-xs text-ink-faint">
              <th className="py-2 font-normal">종목</th>
              <th className="py-2 font-normal">시장</th>
              <th className="py-2 text-right font-normal">현재가</th>
              <th className="py-2 text-right font-normal">등락률</th>
            </tr>
          </thead>
          <tbody className="num text-sm">
            {data?.items.map((row) => (
              <tr key={row.company.id} className="border-t border-glass-border">
                <td className="py-2">
                  <Link href={`/stocks/${row.company.id}`} className="hover:text-neon-blue">
                    {row.company.code} <span className="text-ink-dim">{row.company.name}</span>
                  </Link>
                </td>
                <td className="py-2 text-ink-dim">{row.company.market}</td>
                <td className="py-2 text-right">{row.price}</td>
                <td
                  className={`py-2 text-right ${
                    row.changePct >= 0 ? "text-neon-emerald" : "text-neon-pink"
                  }`}
                >
                  {row.changePct >= 0 ? "+" : ""}
                  {row.changePct}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AreaState>
    </section>
  );
}

/**
 * 지금 본문이 표라서 스켈레톤도 표 모양이다. T046이 카드 그리드로 갈 때 함께 바꾼다.
 *
 * `sr-only` 텍스트가 있어야 실제로 읽힌다 — 라이브 리전은 **바뀐 노드의 내용**을 읽고
 * `aria-label`은 리전의 이름일 뿐이다. 자식이 전부 `aria-hidden`인 `role="status"`는
 * 읽을 텍스트가 없어 아무것도 안 읽힌다(AGENTS.md §6).
 */
function ScreenerSkeleton() {
  return (
    <div role="status" className="mt-6 space-y-3">
      <span className="sr-only">불러오는 중</span>
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}
