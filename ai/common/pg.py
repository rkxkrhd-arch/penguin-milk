"""PostgreSQL 쓰기 유틸 (T016, data-model.md §2 규약).

001 schema.sql이 물리 스키마의 진실이다. 여기의 upsert 키는 그 스키마의 실제 제약과
1:1이다 — topic은 `UNIQUE NULLS NOT DISTINCT (cluster_id, industry)`.

핵심 규약:
- topic: 정식 제목(title IS NOT NULL)이 있으면 제목·요약·prompt_version·generated_at 불변
  (FR-018 · SC-012). 라벨 4필드는 스키마 CHECK가 전부-NULL/전부-NOT NULL을 강제.
- keyword: (term, lang) upsert, doc_freq 누적, first_seen_on은 이른 날짜 유지.
- keyword_related: 배치마다 전량 교체 (FR-012 — 누적 아님).
- keyword_daily: (keyword_id, obs_date) upsert — 재실행 시 같은 값 덮어쓰기(멱등).
"""

import psycopg

UPSERT_TOPIC = """
INSERT INTO topic (cluster_id, country_code, occurred_on, industry, direction, impact,
                   confidence, title, summary, prompt_version, generated_at)
VALUES (%(cluster_id)s, %(country_code)s, %(occurred_on)s, %(industry)s, %(direction)s,
        %(impact)s, %(confidence)s, %(title)s, %(summary)s, %(prompt_version)s, %(generated_at)s)
ON CONFLICT (cluster_id, industry) DO UPDATE SET
    direction  = EXCLUDED.direction,
    impact     = EXCLUDED.impact,
    confidence = EXCLUDED.confidence,
    -- FR-018: 정식 제목이 있으면 생성물 4필드는 건드리지 않는다 (폴백→정식 교체는 1회만)
    title          = CASE WHEN topic.title IS NULL THEN EXCLUDED.title ELSE topic.title END,
    summary        = CASE WHEN topic.title IS NULL THEN EXCLUDED.summary ELSE topic.summary END,
    prompt_version = CASE WHEN topic.title IS NULL THEN EXCLUDED.prompt_version
                          ELSE topic.prompt_version END,
    generated_at   = CASE WHEN topic.title IS NULL THEN EXCLUDED.generated_at
                          ELSE topic.generated_at END
RETURNING id
"""

UPSERT_KEYWORD = """
INSERT INTO keyword (term, lang, term_jamo, first_seen_on, doc_freq)
VALUES (%(term)s, %(lang)s, %(term_jamo)s, %(first_seen_on)s, %(doc_freq)s)
ON CONFLICT (term, lang) DO UPDATE SET
    doc_freq      = keyword.doc_freq + EXCLUDED.doc_freq,
    first_seen_on = LEAST(keyword.first_seen_on, EXCLUDED.first_seen_on),
    term_jamo     = COALESCE(keyword.term_jamo, EXCLUDED.term_jamo)
RETURNING id
"""

UPSERT_KEYWORD_DAILY = """
INSERT INTO keyword_daily (keyword_id, obs_date, doc_count, spike_ratio)
VALUES (%(keyword_id)s, %(obs_date)s, %(doc_count)s, %(spike_ratio)s)
ON CONFLICT (keyword_id, obs_date) DO UPDATE SET
    doc_count = EXCLUDED.doc_count, spike_ratio = EXCLUDED.spike_ratio
"""


def connect(dsn: str) -> psycopg.Connection:
    return psycopg.connect(dsn)


def upsert_topic(cur: psycopg.Cursor, row: dict) -> int:
    """토픽 한 행 upsert. 반환 = topic.id. 다중 업종은 행마다 호출(같은 cluster_id)."""
    cur.execute(UPSERT_TOPIC, row)
    return cur.fetchone()[0]


def upsert_keyword(cur: psycopg.Cursor, row: dict) -> int:
    cur.execute(UPSERT_KEYWORD, row)
    return cur.fetchone()[0]


def upsert_keyword_daily(cur: psycopg.Cursor, row: dict) -> None:
    cur.execute(UPSERT_KEYWORD_DAILY, row)


def replace_keyword_related(cur: psycopg.Cursor, rows: list[dict]) -> None:
    """공출현 전량 교체 (FR-012). rows: keyword_id·related_keyword_id·score·rank."""
    cur.execute("DELETE FROM keyword_related")
    cur.executemany(
        "INSERT INTO keyword_related (keyword_id, related_keyword_id, score, rank) "
        "VALUES (%(keyword_id)s, %(related_keyword_id)s, %(score)s, %(rank)s)",
        rows,
    )
