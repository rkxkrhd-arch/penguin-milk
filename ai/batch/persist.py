"""ai-batch 산출물 적재 (T032, FR-012·014, data-model.md §1·§2).

Parquet(`topics`) 쓰기/읽기 + PostgreSQL 쓰기. PG 원자 upsert는 common.pg를 재사용하고,
common.pg가 갖지 않은 자식 테이블(topic_article·topic_company·topic_keyword·
keyword_alias)은 여기서 직접 SQL로 다룬다(공용 유틸에 추가하지 않음 — common/ 동결).

topic_article·topic_keyword는 topic_id 기준 delete-then-insert로 멱등화한다 —
topic.id는 upsert 키(cluster_id, industry)로 재실행에도 불변이라 안전하다(R13).
"""

import json

import pyarrow as pa
import pyarrow.parquet as pq

from common import pg
from common.jamo import decompose
from common.partition_io import ensure_partition, is_complete, partition_path, resolve_fs

# --- Parquet: topics (contracts/parquet-layout.md) ---

def write_topics_parquet(root: str, country: str, date: str, topics: list[dict]) -> bool:
    """군집·키워드·매핑 결과. 이미 완료된 파티션이면 스킵(False)하고 그대로 둔다."""

    def produce(filesystem, tmp_path):
        table = pa.table(
            {
                "cluster_id": [t["cluster_id"] for t in topics],
                "article_keys": [t["article_keys"] for t in topics],
                "rep_keywords": [json.dumps(t["rep_keywords"], ensure_ascii=False) for t in topics],
                "industry_labels": [
                    json.dumps(t["industry_labels"], ensure_ascii=False) for t in topics
                ],
                "noise_count": [t["noise_count"] for t in topics],
                "params_hash": [t["params_hash"] for t in topics],
            }
        )
        with filesystem.open_output_stream(f"{tmp_path}/part-0.parquet") as f:
            pq.write_table(table, f)

    return ensure_partition(root, "topics", country, date, produce)


def read_topics_parquet(root: str, country: str, date: str) -> list[dict]:
    """완료된 파티션이 없으면 빈 목록. 뉴스가 없는 날(공휴일)은 정상 상태다 — 예외를
    올리면 새벽 cron이 거기서 끊긴다(2026-09-06 백필에서 `report.run`이 실제로 죽었다).
    `_SUCCESS` 없는 미완료 파티션도 없는 것으로 본다(FR-027)."""
    if not is_complete(root, "topics", country, date):
        return []
    filesystem, base = resolve_fs(root)
    path = partition_path(base, "topics", country, date)
    table = pq.read_table(path, filesystem=filesystem)
    rows = table.to_pylist()
    for row in rows:
        row["rep_keywords"] = json.loads(row["rep_keywords"])
        row["industry_labels"] = json.loads(row["industry_labels"])
    return rows


def read_raw_news_parquet(root: str, country: str, date: str) -> dict[str, dict]:
    """`article_key → {title, summary, source, source_country, published_at, tone}`.

    없는 파티션은 빈 사전 — `read_topics_parquet`과 같은 이유다."""
    if not is_complete(root, "raw/news", country, date):
        return {}
    filesystem, base = resolve_fs(root)
    path = partition_path(base, "raw/news", country, date)
    table = pq.read_table(path, filesystem=filesystem)
    return {row["article_key"]: row for row in table.to_pylist()}


# --- PostgreSQL ---

def persist_topic(
    cur,
    *,
    cluster_id: str,
    country_code: str,
    occurred_on,
    industry_labels: list[dict],
    articles: list[dict],
    rep_keywords: list[tuple[str, float, str]],  # (term, weight, lang)
    companies: set[tuple[str, str]],
) -> list[int]:
    """토픽 하나(다중 업종이면 행 여러 개) + 자식 테이블 적재. 반환: topic.id 목록."""
    topic_ids = []
    label_rows = industry_labels or [
        {"industry": None, "direction": None, "impact": None, "confidence": None}
    ]
    for label in label_rows:
        topic_id = pg.upsert_topic(
            cur,
            {
                "cluster_id": cluster_id,
                "country_code": country_code,
                "occurred_on": occurred_on,
                "industry": label["industry"],
                "direction": label["direction"],
                "impact": label["impact"],
                "confidence": label["confidence"],
                "title": None,
                "summary": None,
                "prompt_version": None,
                "generated_at": None,
            },
        )
        topic_ids.append(topic_id)

        cur.execute("DELETE FROM topic_article WHERE topic_id = %s", (topic_id,))
        cur.executemany(
            "INSERT INTO topic_article (topic_id, article_key, title, source, "
            "source_country, published_at, tone, url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) "
            "ON CONFLICT (topic_id, article_key) DO NOTHING",
            [
                (
                    topic_id, a["article_key"], a["title"], a["source"],
                    a.get("source_country"), a["published_at"], a.get("tone"), a["article_key"],
                )
                for a in articles
            ],
        )

        if label["industry"] is not None and label["impact"] == "direct":
            cur.execute("DELETE FROM topic_company WHERE topic_id = %s", (topic_id,))
            cur.executemany(
                "INSERT INTO topic_company (topic_id, company_id, occurred_on) "
                "SELECT %s, company.id, %s FROM company "
                "WHERE company.market = %s AND company.code = %s",
                [(topic_id, occurred_on, market, code) for market, code in companies],
            )

        keyword_ids = []
        for term, _weight, lang in rep_keywords:
            kw_id = pg.upsert_keyword(
                cur,
                {
                    "term": term, "lang": lang,
                    "term_jamo": decompose(term) if lang == "ko" else None,
                    "first_seen_on": occurred_on, "doc_freq": 0,
                },
            )
            keyword_ids.append(kw_id)
        cur.execute("DELETE FROM topic_keyword WHERE topic_id = %s", (topic_id,))
        cur.executemany(
            "INSERT INTO topic_keyword (topic_id, keyword_id, weight) VALUES (%s, %s, %s) "
            "ON CONFLICT (topic_id, keyword_id) DO UPDATE SET weight = EXCLUDED.weight",
            [(topic_id, kid, w) for kid, (_, w, _) in zip(keyword_ids, rep_keywords, strict=True)],
        )

    return topic_ids


def delete_orphan_topics(cur, country_code: str, occurred_on, cluster_ids: list[str]) -> int:
    """이번 실행의 집합에 없는 cluster_id의 topic 행 삭제 (S15P21E103-130).

    같은 파티션(국가×날짜) 재실행에서 군집 구성이 바뀌면 이전 실행의 cluster_id 행이
    upsert만으로는 남아 유령 토픽이 된다. 파티션 적재 트랜잭션 안에서 upsert 완료 후
    호출한다 — 자식(topic_article·topic_keyword·topic_company)은 FK ON DELETE CASCADE.
    같은 입력·시드 재실행은 집합이 동일해 삭제 0건(SC-008 멱등 유지). 반환: 삭제 건수.
    """
    cur.execute(
        "DELETE FROM topic WHERE country_code = %s AND occurred_on = %s "
        "AND cluster_id != ALL(%s)",
        (country_code, occurred_on, list(cluster_ids)),
    )
    return cur.rowcount


def persist_aliases(cur, aliases: dict[tuple[str, str], str]) -> None:
    """`keyword_alias` — 파티션 전체에서 한 번(토픽마다 아님). FR-011: 원문 표기 → 대상 키워드.

    대상 키워드가 아직 없으면(그 배치에서 대표 키워드로 채택되지 않음) 조용히 건너뛴다 —
    누락 허용이지 오류가 아니다.
    """
    for (surface, _lang), canonical in aliases.items():
        cur.execute("SELECT id FROM keyword WHERE term = %s AND lang = 'ko'", (canonical,))
        row = cur.fetchone()
        if row is None:
            continue
        cur.execute(
            "INSERT INTO keyword_alias (alias, keyword_id) VALUES (%s, %s) "
            "ON CONFLICT (alias) DO NOTHING",
            (surface.lower(), row[0]),
        )


def persist_keyword_daily(cur, obs_date, doc_counts: dict[tuple[str, str], int]) -> None:
    """`keyword_daily` — 기사 단위 문서 수(FR-012, 대표 키워드 채택 여부 무관)."""
    for (term, lang), count in doc_counts.items():
        cur.execute("SELECT id FROM keyword WHERE term = %s AND lang = %s", (term, lang))
        row = cur.fetchone()
        if row is None:
            continue
        pg.upsert_keyword_daily(
            cur, {"keyword_id": row[0], "obs_date": obs_date, "doc_count": count,
                  "spike_ratio": None}
        )


def compute_keyword_related(
    topic_keywords: list[list[tuple[int, float]]], min_topics: int = 5, top_n: int = 20
) -> list[dict]:
    """공출현 — 같은 토픽에 함께 대표 키워드로 달린 쌍의 정규화 점수(FR-012).

    범용어 페널티: 점수 = 공출현 횟수 / sqrt(freq_a * freq_b) (코사인류 정규화).
    topic_keywords: 토픽별 [(keyword_id, weight), ...]. 토픽 5건 미만 등장 키워드는 제외.
    """
    from collections import Counter

    freq: Counter = Counter()
    cooc: Counter = Counter()
    for kws in topic_keywords:
        ids = sorted({kid for kid, _ in kws})
        for kid in ids:
            freq[kid] += 1
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                cooc[(ids[i], ids[j])] += 1

    eligible = {k for k, c in freq.items() if c >= min_topics}
    scored: dict[int, list[tuple[int, float]]] = {}
    for (a, b), count in cooc.items():
        if a not in eligible or b not in eligible:
            continue
        score = count / (freq[a] * freq[b]) ** 0.5
        scored.setdefault(a, []).append((b, score))
        scored.setdefault(b, []).append((a, score))

    rows = []
    for kid, related in scored.items():
        related.sort(key=lambda kv: (-kv[1], kv[0]))
        for rank, (rel_id, score) in enumerate(related[:top_n], start=1):
            rows.append(
                {"keyword_id": kid, "related_keyword_id": rel_id, "score": score, "rank": rank}
            )
    return rows
