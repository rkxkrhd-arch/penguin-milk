import type { TopicReport } from "@/api/news";
import { formatHhmm } from "@/lib/format";

type Article = TopicReport["articleGroups"][number]["articles"][number];

/**
 * 근거 기사 카드 (T055 · FR-013).
 *
 * ⚠️ **본문을 펼치는 UI를 만들지 않는다 — 데이터가 없다.** `topic_article`에 본문 컬럼이
 * 아예 없고(SC-004), 그게 저작권 경계다. 사용자는 원문 매체로 간다.
 *
 * 원문은 **외부 새 탭**이다. `rel="noopener noreferrer"`가 없으면 열린 페이지가
 * `window.opener`로 우리 탭을 조작할 수 있다.
 */
export function NewsArticleCard({ article }: { article: Article }) {
  return (
    <li className="flex flex-col gap-1 rounded-xl bg-void-2 px-3 py-2.5">
      <a
        href={article.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm leading-snug font-medium text-ink hover:text-neon-blue"
      >
        {article.title}
      </a>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-faint">
        <span>{article.source}</span>
        <span aria-hidden>·</span>
        <span className="num">{formatHhmm(article.publishedAt)}</span>
        {/*
          톤은 3급 참고값이다. `null`이면 그 요소만 생략한다 — 0으로 채우면
          "중립이다"라는 판단이 되는데 사실은 모르는 것이다.
        */}
        {article.tone !== null && article.tone !== undefined && (
          <>
            <span aria-hidden>·</span>
            <span className="num">톤 {article.tone.toFixed(2)}</span>
          </>
        )}
      </div>
    </li>
  );
}
