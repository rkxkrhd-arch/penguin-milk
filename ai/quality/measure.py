"""T060 커버리지 2차 산출 — PostgreSQL topic 계열 테이블에서 기간 지표를 표 하나로.

    python -m quality.measure --from 2026-06-01 --to 2026-08-31 [--warehouse ...]

T048은 하루치를 Kafka·Spark·PG 없이 기사 단위로 재봤다. 여기서는 백필이 PG에 적재한
토픽(topic·topic_article·topic_keyword·keyword)을 군집 단위로 읽어 **같은 지표**를
`quality.metrics`의 기존 함수로 계산한다 — 계산식은 한 벌만 둔다(ai-batch가 배치마다
내는 값과 여기 값이 어긋나면 어느 쪽이 맞는지 알 수 없다).

PG에 없는 것 두 가지는 출처를 달리 한다.
- 노이즈 비율: PG는 군집에 든 기사만 갖고 버려진 기사 수는 Parquet `topics`의
  `noise_count`에만 있다. `--warehouse` 아래 파티션이 있으면 거기서 읽고, 없으면 "—".
- `min_cluster_size` 스윕(T068): 임베딩을 저장하지 않으므로 저장된 토픽으로 재군집이
  불가하다. 표 주석에 T054 스윕 수치를 인용한다.

출력은 tasks.md T060 검토 자료에 그대로 붙이는 마크다운 표다.
"""

import argparse
import sys
from collections import defaultdict
from datetime import date

from common import config
from quality import metrics

# T054 스윕(2026-09-01 us 518건, e5-small) — 저장 토픽으로 재계산 불가라 인용한다(T068).
T054_NOISE_SWEEP = {2: 0.386, 3: 0.514, 4: 0.616, 5: 0.666}

LOAD_SQL = """
SELECT t.cluster_id, t.country_code, t.occurred_on, t.industry, t.direction, t.impact,
       t.confidence, t.title,
       COALESCE((SELECT array_agg(k.term ORDER BY tk.weight DESC)
                 FROM topic_keyword tk JOIN keyword k ON k.id = tk.keyword_id
                 WHERE tk.topic_id = t.id), '{}') AS terms,
       (SELECT count(*) FROM topic_article ta WHERE ta.topic_id = t.id) AS article_count
FROM topic t
WHERE t.occurred_on BETWEEN %s AND %s
ORDER BY t.occurred_on, t.country_code, t.cluster_id
"""


def group_rows(rows: list[tuple]) -> list[dict]:
    """topic 행(다중 업종이면 cluster_id당 여러 행) → `quality.metrics`가 받는 토픽 dict.

    라벨 4필드가 NULL인 행은 라벨 없는 군집이다(001 CHECK) — industry_labels를 비운다.
    """
    grouped: dict[tuple, dict] = {}
    for cluster_id, country, occurred_on, industry, direction, impact, conf, title, terms, n in (
        rows
    ):
        topic = grouped.setdefault(
            (cluster_id, country, occurred_on),
            {
                "cluster_id": cluster_id,
                "country": country,
                "occurred_on": occurred_on,
                "title": None,
                "rep_keywords": [(term, 0.0) for term in terms],
                "industry_labels": [],
                "article_count": n,
            },
        )
        topic["title"] = topic["title"] or title
        if industry is not None:
            topic["industry_labels"].append(
                {"industry": industry, "direction": direction, "impact": impact,
                 "confidence": conf}
            )
    return list(grouped.values())


def load_topics(cur, from_date: date, to_date: date) -> list[dict]:
    cur.execute(LOAD_SQL, (from_date, to_date))
    return group_rows(cur.fetchall())


def noise_from_parquet(
    warehouse: str, from_date: date, to_date: date, countries: list[str]
) -> tuple[int, int] | None:
    """(버려진 기사, 군집에 든 기사) 합 — 완료된 `topics` 파티션만. 하나도 없으면 None."""
    from backfill.run import partitions
    from batch.persist import read_topics_parquet
    from common.partition_io import is_complete

    if not warehouse:
        return None
    noise = clustered = 0
    found = False
    for country, day in partitions(from_date, to_date, countries):
        if not is_complete(warehouse, "topics", country, day):
            continue
        found = True
        rows = read_topics_parquet(warehouse, country, day)
        # noise_count는 파티션 값이 모든 행에 실린 것 — 한 번만 센다(qa.py 주석 참조)
        noise += rows[0]["noise_count"] if rows else 0
        clustered += sum(len(r["article_keys"]) for r in rows)
    return (noise, clustered) if found else None


def _pct(value: float | None) -> str:
    return "—" if value is None else f"{value:.1%}"


def render_table(
    topics: list[dict], from_date: date, to_date: date, noise: tuple[int, int] | None
) -> str:
    from backfill.run import estimate_llm_credits

    titled = sum(1 for t in topics if t["title"])
    articles = sum(t["article_count"] for t in topics)
    cov = metrics.industry_coverage(topics)
    by_country = defaultdict(list)
    for t in topics:
        by_country[t["country"]].append(t)

    rows = [
        ("기간", f"{from_date} ~ {to_date}", ""),
        ("토픽(군집)", f"{len(topics):,}", f"기사 {articles:,}건 (topic_article)"),
    ]
    if noise is None:
        rows.append(("노이즈 비율", "—", "`--warehouse`에 완료된 topics 파티션 없음"))
    else:
        n, c = noise
        rows.append(("노이즈 비율", _pct(n / (n + c) if n + c else None),
                     f"버림 {n:,} / 입력 {n + c:,} (Parquet noise_count)"))
    sweep_note = "T054 스윕 인용 — 임베딩 미저장으로 재계산 불가"
    rows += [(f"노이즈 비율 @min_cluster_size={k}", _pct(v), sweep_note)
             for k, v in T054_NOISE_SWEEP.items()]
    rows += [
        ("업종명 잔존율", _pct(metrics.industry_term_retention(topics)),
         "라벨 토픽 중 대표 키워드에 업종명"),
        ("제목-키워드 겹침률", _pct(metrics.title_keyword_overlap(topics)), "정식 제목 토픽만"),
        ("근거 ID 통과율", _pct(titled / len(topics) if topics else None),
         f"정식 제목 {titled:,}건 — LLM 미호출·실패도 미통과로 센다"),
        ("커버리지 전체", _cov(cov), "군집 단위, direct 우선"),
    ]
    for country in metrics.COUNTRIES:
        group = by_country.get(country, [])
        rows.append((f"커버리지 {country}", _cov(metrics.industry_coverage(group)),
                     f"토픽 {len(group):,}"))
    rows += [
        ("국가×업종 셀 채움률", _pct(metrics.country_industry_cell_ratio(topics)), "30셀"),
        ("LLM 비용(추정)", f"{estimate_llm_credits(titled):,} 크레딧",
         f"정식 제목 {titled:,}건 × 모델 단가(backfill.run) — 실사용은 pipeline_llm_credits"),
    ]
    lines = ["| 지표 | 값 | 비고 |", "| --- | ---: | --- |"]
    lines += [f"| {k} | {v} | {note} |" for k, v, note in rows]
    return "\n".join(lines)


def _cov(cov: dict[str, float]) -> str:
    return f"direct {cov['direct']:.1%} · indirect {cov['indirect']:.1%} · none {cov['none']:.1%}"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--dsn", default=config.PG_DSN, help="기본 PG_DSN 환경 변수")
    ap.add_argument("--warehouse", default=config.WAREHOUSE_ROOT,
                    help="노이즈 비율용 topics Parquet 루트")
    args = ap.parse_args()

    from common import pg

    from_date, to_date = date.fromisoformat(args.from_date), date.fromisoformat(args.to_date)
    with pg.connect(args.dsn) as conn, conn.cursor() as cur:
        topics = load_topics(cur, from_date, to_date)
    noise = noise_from_parquet(args.warehouse, from_date, to_date, metrics.COUNTRIES)
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)이 '—'를 못 쓴다
    print(render_table(topics, from_date, to_date, noise))


if __name__ == "__main__":
    main()
