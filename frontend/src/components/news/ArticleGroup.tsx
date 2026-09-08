import type { TopicReport } from "@/api/news";
import { countryFlag, countryLabel } from "@/lib/country";
import { roundedPct } from "@/lib/format";
import { signTone } from "@/lib/tone";
import { NewsArticleCard } from "./NewsArticleCard";

type Group = TopicReport["articleGroups"][number];

/**
 * 발행국별 기사 묶음 + 톤 평균 (T056 · FR-014).
 *
 * ⚠️ **그룹핑과 평균은 데이터이지 서술이 아니다.** "국내는 낙관적이다" 같은 문장을 여기서
 * 만들지 않는다 — 그건 언어 모델이 할 일이고 서빙 경로에 그런 호출은 없다(헌법 IV · SC-005).
 * 사용자가 숫자를 보고 스스로 읽는다.
 *
 * 발행국을 모르는 그룹(`country: null`)도 **그대로 보여준다.** 숨기면 근거 기사 수가
 * 맞지 않고, 다른 나라에 끼워 넣으면 없는 사실을 만든다.
 */
export function ArticleGroup({ group }: { group: Group }) {
  const code = group.country;
  const known = code !== null && code !== undefined;

  return (
    <section className="flex flex-col gap-2">
      <header className="flex items-center gap-2">
        <span aria-hidden>{known ? countryFlag(code) : "🏳"}</span>
        <h3 className="text-sm font-bold text-ink">
          {/* 모르는 것은 모른다고 쓴다. `기타`로 뭉개면 어느 나라 매체인지 아는 것처럼 읽힌다. */}
          {known ? countryLabel(code) : "발행국 미상"}
        </h3>
        <span className="num text-xs text-ink-faint">{group.articles.length}건</span>
        {/*
          톤 평균이 `null`이면 그 요소만 생략한다 — 그룹의 모든 기사에 톤이 없다는 뜻이고,
          0으로 채우면 "중립적으로 보도했다"는 판단이 된다.
        */}
        {group.toneAvg !== null && group.toneAvg !== undefined && (
          <span
            /*
              톤 평균은 퍼센트가 아니라 -1~1 점수라 `formatSignedPct`를 쓰지 않는다.
              색만 규칙을 따른다 — **보이는 자릿수로 반올림한 뒤** 판정해야
              `-0.004`가 `-0.00`으로 쓰인 채 분홍이 되는 일이 없다(`lib/tone`).
            */
            className={`num ml-auto text-xs ${signTone(roundedPct(group.toneAvg, 2))}`}
          >
            톤 평균 {group.toneAvg >= 0 ? "+" : ""}
            {group.toneAvg.toFixed(2)}
          </span>
        )}
      </header>

      <ul className="flex flex-col gap-1.5">
        {group.articles.map((article) => (
          <NewsArticleCard key={article.url} article={article} />
        ))}
      </ul>
    </section>
  );
}
