"use client";

import Link from "next/link";
import { industryLabel } from "@/lib/industry";
import type { KeywordChip, SearchItem, SearchResult } from "@/lib/search";

/** 방향 배지 색 — `혼조`는 중립이다(spec Edge Case). 이익/손실 색을 쓰지 않는다. */
function directionTone(direction: string): string {
  if (direction === "up") return "bg-neon-emerald/15 text-neon-emerald";
  if (direction === "down") return "bg-neon-pink/15 text-neon-pink";
  return "bg-line-faint/30 text-ink-dim";
}

function directionLabel(direction: string): string {
  if (direction === "up") return "호재";
  if (direction === "down") return "악재";
  return "혼조";
}

/**
 * 키워드 칩 한 줄.
 *
 * <p><b>줄에 이름이 필요하다.</b> US2가 업종 필터를 붙이면서 화면에 `반도체`라는 이름의 버튼이
 * <b>둘</b>이 됐다 — 하나는 그 키워드로 재검색(FR-004), 하나는 업종으로 좁히기(FR-005).
 * 보는 사람은 위치로 구별하지만 스크린리더 사용자에게는 같은 이름의 버튼 둘이 다른 일을 하는
 * 것으로만 들린다. `role="group"`에 이름을 주면 `매칭 / 반도체`로 읽힌다.
 *
 * @param group 스크린리더가 읽는 줄 이름. 보이는 라벨에서 콜론을 뺀 것
 */
function Chips({ label, group, chips, onPick }: {
  label: string;
  group: string;
  chips: readonly KeywordChip[];
  onPick: (term: string) => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div role="group" aria-label={group} className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-ink-dim">{label}</span>
      {chips.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={() => onPick(chip.term)}
          className="rounded-full border border-line-faint px-2 py-0.5 text-ink-dim hover:text-ink"
        >
          {chip.term}
        </button>
      ))}
    </div>
  );
}

/**
 * 검색 결과 목록 — 006 FR-003·FR-004·FR-006·FR-015·FR-016.
 *
 * <p>행 클릭 → 토픽 레포트(005). 005는 아직 미구현이라 라우트만 건다 — 도착 화면은 005 몫이고,
 * 여기서 대신 만들면 그 스펙과 갈린다.
 *
 * <p>`함께 언급된` 칩은 <b>제안</b>이다(FR-015). 결과에 섞이지 않고, 눌러야 그 키워드로 재검색된다.
 * 서버가 3개 미만이면 빈 배열을 주므로 화면은 그냥 줄을 숨긴다 — 억지로 채우지 않는다.
 */
export function SearchResults({ result, onPick, hasMore, isLoadingMore, onLoadMore }: {
  result: SearchResult;
  onPick: (term: string) => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Chips label="매칭:" group="매칭 키워드" chips={result.matchedKeywords} onPick={onPick} />
      <Chips
        label="함께 언급된:"
        group="함께 언급된 키워드"
        chips={result.relatedKeywords}
        onPick={onPick}
      />

      {result.company && <CompanyShortcut company={result.company} />}

      <p className="text-sm text-ink-dim">
        <span className="num font-bold text-ink">{result.total}</span>건
      </p>

      <ul className="flex flex-col divide-y divide-line-faint">
        {result.items.map((item) => (
          <ResultRow key={item.id} item={item} />
        ))}
      </ul>

      {/*
        20건 단위 페이지네이션(FR-010). 서버가 `hasMore`를 주는데 쓸 방법이 없으면 21번째부터는
        사용자가 닿을 길이 없다 — 인기 키워드는 3개월 누적이면 수십 건이 넘는다.
      */}
      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={isLoadingMore}
          className="self-center rounded-full border border-line-faint px-4 py-2 text-xs text-ink-dim hover:text-ink disabled:opacity-40"
        >
          {isLoadingMore ? "불러오는 중…" : "더 보기"}
        </button>
      )}
    </div>
  );
}

/** 종목 바로가기 1행(FR-016). 원화 가격은 서버가 환율 게이트를 거쳐 만든 값이다. */
function CompanyShortcut({ company }: { company: NonNullable<SearchResult["company"]> }) {
  return (
    <Link
      href={`/stocks/${company.company.id}`}
      className="glass flex items-center justify-between rounded-2xl px-4 py-3"
      data-testid="company-shortcut"
    >
      <span className="flex items-center gap-2">
        <span className="font-bold">{company.company.name}</span>
        <span className="text-xs text-ink-dim">{company.company.market}</span>
      </span>
      <span className="num flex items-center gap-2 text-sm">
        {/* 환율 성공값이 한 번도 없으면 priceKrw가 null이다(001 FR-019) — 그때는 원가만 보인다 */}
        {company.priceKrw !== null && <span>₩{company.priceKrw.toLocaleString()}</span>}
        <span className={company.changePct < 0 ? "text-neon-pink" : "text-neon-emerald"}>
          {company.changePct > 0 ? "+" : ""}
          {company.changePct}%
        </span>
      </span>
    </Link>
  );
}

function ResultRow({ item }: { item: SearchItem }) {
  return (
    <li>
      <Link href={`/topics/${item.id}`} className="flex flex-col gap-1.5 py-3" data-testid="result-row">
        <span className="flex flex-wrap items-center gap-2 text-xs text-ink-dim">
          <span className="num">{item.date}</span>
          <span className="rounded-full border border-line-faint px-1.5 py-0.5">
            {item.country.name}
          </span>
          {/* 내부 enum(semiconductor)이 아니라 사람이 읽는 말로 — 공용 변환을 쓴다 */}
          <span>{industryLabel(item.industry)}</span>
          <span className={`rounded-full px-1.5 py-0.5 ${directionTone(item.direction)}`}>
            {directionLabel(item.direction)}
          </span>
        </span>

        <span className="text-sm font-bold">{item.title}</span>

        {/* FR-011(SHOULD) — 1차는 서버가 항상 null을 준다. 값이 오면 그때 한 줄 더 붙는다 */}
        {item.articleHighlight && (
          <span className="text-xs text-ink-dim">{item.articleHighlight}</span>
        )}

        <span className="flex flex-wrap gap-1 text-xs text-ink-dim">
          {item.keywords.map((chip) => (
            <span key={chip.id} className="rounded-full bg-line-faint/30 px-1.5 py-0.5">
              {chip.term}
            </span>
          ))}
        </span>
      </Link>
    </li>
  );
}
