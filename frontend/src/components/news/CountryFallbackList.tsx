"use client";

import type { CountryCode } from "@/api/news";
import { ViewOnlyBadge } from "./ViewOnlyBadge";

const FLAG: Record<string, string> = {
  kr: "🇰🇷",
  us: "🇺🇸",
  cn: "🇨🇳",
  jp: "🇯🇵",
  de: "🇩🇪",
};

/**
 * 지구본 아래 국가 목록 (T031 · FR-007 · research.md R-10).
 *
 * **조건 없이 항상 렌더한다.** 캔버스가 실패했을 때만 띄우면 키보드·스크린리더 사용자는
 * 영영 나라를 고를 수 없다 — 캔버스는 정상 동작 중이고 실패한 적이 없기 때문이다.
 * 지구본은 "돌려 보는 즐거움"이고, 이 목록이 **기능의 정본**이다.
 *
 * 진짜 `<button>`을 쓴다. `div` + `onClick`은 Tab으로 닿지 않고 Enter로 눌리지 않는다.
 */
export function CountryFallbackList({
  countries,
  selected,
  onSelect,
}: {
  countries: { code: CountryCode; name: string; viewOnly: boolean; topicCount: number | null }[];
  selected: CountryCode | null;
  onSelect: (code: CountryCode) => void;
}) {
  return (
    <ul className="flex flex-wrap items-center justify-center gap-2">
      {countries.map((country) => {
        const active = selected === country.code;
        return (
          <li key={country.code}>
            <button
              type="button"
              onClick={() => onSelect(country.code)}
              // 선택 상태를 색이 아니라 의미로도 알린다 — 배경색만으로는 읽어 주지 못한다.
              aria-pressed={active}
              className={
                "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors " +
                (active
                  ? "border-neon-blue bg-neon-blue text-white"
                  : "border-glass-border text-ink-dim hover:bg-void-2 hover:text-ink")
              }
            >
              {/* 국기 + 국가명을 항상 병기한다 — 색만으로 구분하지 않는다(AGENTS.md §6). */}
              <span aria-hidden>{FLAG[country.code] ?? "🏳"}</span>
              <span>{country.name}</span>
              <span className={"num " + (active ? "text-white/80" : "text-ink-faint")}>
                {country.topicCount === null ? "—" : country.topicCount}
              </span>
              {country.viewOnly && !active && <ViewOnlyBadge />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
