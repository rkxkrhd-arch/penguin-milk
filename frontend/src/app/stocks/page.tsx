"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/api/client";
import type { components, paths } from "@/api/schema";

/** 계약이 바뀌면 여기서 바로 깨지도록 paths로 참조한다(gen:api 재생성 → 타입 에러). */
type Screener = paths["/api/companies"]["get"]["responses"]["200"]["content"]["application/json"];
type CompanyCard = components["schemas"]["CompanyCard"];

/**
 * 주식 페이지 — `-9` 완료 조건용 최소 화면(T035).
 * 목 종목 48개가 표로 보이면 골격이 끝난 것이다. 002가 스크리너로 교체한다.
 */
export default function StocksPage() {
  const [rows, setRows] = useState<CompanyCard[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<Screener>("/api/companies")
      .then((data) => alive && setRows(data.items))
      .catch((e: ApiError) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <section>
      <h1 className="font-display text-2xl font-bold">주식 거래소</h1>

      {error && (
        <p className="mt-4 text-sm text-neon-pink">
          {error.message} {error.requestId && <span className="text-ink-faint">({error.requestId})</span>}
        </p>
      )}

      {!rows && !error && <p className="mt-4 text-sm text-ink-dim">불러오는 중…</p>}

      {rows && (
        <>
          <p className="mt-2 font-mono text-xs text-ink-faint">{rows.length}종목</p>
          <table className="mt-4 w-full text-left">
            <thead>
              <tr className="text-xs text-ink-faint">
                <th className="py-2 font-normal">종목</th>
                <th className="py-2 font-normal">시장</th>
                <th className="py-2 text-right font-normal">현재가</th>
                <th className="py-2 text-right font-normal">등락률</th>
              </tr>
            </thead>
            <tbody className="font-mono text-sm">
              {rows.map((row) => (
                <tr key={row.company.id} className="border-t border-glass-border">
                  <td className="py-2 font-sans">
                    {row.company.code} <span className="text-ink-dim">{row.company.name}</span>
                  </td>
                  <td className="py-2 text-ink-dim">{row.company.market}</td>
                  <td className="py-2 text-right">{row.price}</td>
                  <td className={`py-2 text-right ${row.changePct >= 0 ? "text-neon-emerald" : "text-neon-pink"}`}>
                    {row.changePct >= 0 ? "+" : ""}
                    {row.changePct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
